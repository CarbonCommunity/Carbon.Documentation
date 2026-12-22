using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Carbon.Examples;

/// <summary>Mistakes that compile and then do nothing: Carbon and Harmony find methods by name while the plugin loads.</summary>
public class Checks
{
	/// <summary>Carbon calls these itself. The hook list has them as part of the Oxide hooks, or not at all.</summary>
	private static readonly HashSet<string> OnVanilla =
	[
		"Init", "Loaded", "OnLoaded", "OnServerInitialized", "Unload", "OnPluginLoaded", "OnPluginUnloaded", "OnPlayerChat", "OnPlayerOfflineChat", "OnPlayerCommand",
		"OnUserCommand", "OnConsoleCommand", "OnRconCommand", "OnEntitySaved", "OnWireClear", "CanUseUI", "OnDestroyUI"
	];

	private readonly Dictionary<string, List<(string[] Types, bool CarbonOnly)>> _hooks;

	public Checks(string hooks)
	{
		using var document = JsonDocument.Parse(File.ReadAllText(hooks));

		_hooks = document.RootElement.EnumerateArray()
			.GroupBy(x => x.GetProperty("name").GetString()!)
			.ToDictionary(x => x.Key, x => x.Select(hook => (
				hook.GetProperty("parameters").EnumerateArray().Select(parameter => parameter.GetProperty("type").GetString()!).ToArray(),
				hook.TryGetProperty("carbonOnly", out var only) && only.GetBoolean())).ToList());
	}

	public IEnumerable<(Location Location, string Message)> Find(CSharpCompilation compilation, Edition edition)
	{
		foreach (var tree in compilation.SyntaxTrees)
		{
			var model = compilation.GetSemanticModel(tree);

			foreach (var declaration in tree.GetRoot().DescendantNodes().OfType<ClassDeclarationSyntax>())
			{
				if (model.GetDeclaredSymbol(declaration) is not { } type)
				{
					continue;
				}

				if (Bases(type).Any(x => x.Name is "Plugin" or "BaseHookable"))
				{
					foreach (var method in declaration.Members.OfType<MethodDeclarationSyntax>())
					{
						foreach (var problem in CheckMethod(compilation, model.GetDeclaredSymbol(method)!, edition))
						{
							yield return (method.Identifier.GetLocation(), problem);
						}
					}
				}

				foreach (var problem in CheckPatch(type))
				{
					yield return (declaration.Identifier.GetLocation(), problem);
				}
			}
		}
	}

	private IEnumerable<string> CheckMethod(CSharpCompilation compilation, IMethodSymbol method, Edition edition)
	{
		var isPublic = method.DeclaredAccessibility == Accessibility.Public;

		if (method.GetAttributes().Any(x => x.AttributeClass!.Name is "ChatCommandAttribute" or "ConsoleCommandAttribute" or "CommandAttribute" or "ProtectedCommandAttribute" or "RConCommandAttribute")
			&& (isPublic || method.IsStatic))
		{
			yield return $"'{method.Name}' is a command, but Carbon skips public and static methods";
		}

		if (method.IsOverride || !_hooks.TryGetValue(method.Name, out var hooks))
		{
			yield break;
		}

		if (isPublic || method.IsStatic)
		{
			yield return $"'{method.Name}' is a hook, but Carbon skips public and static methods";
		}

		if (!hooks.Any(hook => method.Parameters.Length <= hook.Types.Length && method.Parameters.Zip(hook.Types).All(x => Fits(compilation, x.First.Type, x.Second))))
		{
			yield return $"'{method.Name}' has other parameters than the hook: {string.Join(" or ", hooks.Select(x => $"({string.Join(", ", x.Types)})"))}";
		}

		if (edition == Edition.Vanilla && !OnVanilla.Contains(method.Name) && !hooks.Any(x => x.CarbonOnly))
		{
			yield return $"'{method.Name}' is never called on Carbon Vanilla";
		}
	}

	/// <summary>Harmony looks the target up by name, and hands over arguments by the names of the parameters.</summary>
	private static IEnumerable<string> CheckPatch(INamedTypeSymbol type)
	{
		var attribute = type.GetAttributes().FirstOrDefault(x => x.AttributeClass!.Name == "HarmonyPatch");

		if (attribute == null || attribute.ConstructorArguments is not [{ Value: INamedTypeSymbol target }, { Value: string name }, .. var rest])
		{
			yield break;
		}

		if (type.GetAttributes().All(x => x.AttributeClass!.Name != "AutoPatchAttribute"))
		{
			yield return $"'{type.Name}' has no [AutoPatch], so nothing applies it";
		}

		var types = rest.FirstOrDefault(x => x.Kind == TypedConstantKind.Array) is { IsNull: false, Kind: TypedConstantKind.Array } array ? array.Values.Select(x => x.Value as ITypeSymbol).ToArray() : null;
		var methods = target.GetMembers(name).OfType<IMethodSymbol>()
			.Where(x => types is not { Length: > 0 } || x.Parameters.Length == types.Length && x.Parameters.Zip(types).All(y => SymbolEqualityComparer.Default.Equals(y.First.Type, y.Second)))
			.ToList();

		if (methods.Count != 1)
		{
			yield return $"{methods.Count} methods '{target.Name}.{name}' match this patch: {string.Join(", ", target.GetMembers(name))}";
			yield break;
		}

		foreach (var patch in type.GetMembers().OfType<IMethodSymbol>().Where(x => x.Name is "Prefix" or "Postfix" or "Finalizer"))
		{
			if (!patch.IsStatic)
			{
				yield return $"'{type.Name}.{patch.Name}' has to be static";
			}

			foreach (var parameter in patch.Parameters)
			{
				var fits = parameter.Name switch
				{
					"__instance" => Bases(target).Contains(parameter.Type, SymbolEqualityComparer.Default),
					"__result" => SymbolEqualityComparer.Default.Equals(methods[0].ReturnType, parameter.Type),
					"__state" or "__args" or "__originalMethod" or "__runOriginal" or "__exception" => true,
					_ when parameter.Name.StartsWith("___") => target.GetMembers(parameter.Name[3..]).Length > 0,
					_ => methods[0].Parameters.Any(x => x.Name == parameter.Name && Bases(x.Type).Contains(parameter.Type, SymbolEqualityComparer.Default))
				};

				if (!fits)
				{
					yield return $"'{parameter.Type.Name} {parameter.Name}' in '{type.Name}.{patch.Name}' isn't something Harmony can pass from {methods[0].ReturnType} {methods[0]}: {string.Join(", ", methods[0].Parameters.Select(x => $"{x.Type.Name} {x.Name}"))}";
				}
			}
		}
	}

	private static bool Fits(CSharpCompilation compilation, ITypeSymbol type, string hook)
	{
		if (type is IArrayTypeSymbol array)
		{
			return hook.EndsWith("[]") && Fits(compilation, array.ElementType, hook[..^2]);
		}

		if (hook.Contains('`'))
		{
			return type is INamedTypeSymbol { IsGenericType: true } generic && hook.StartsWith($"{generic.ContainingNamespace}.{generic.MetadataName}");
		}

		// The list has Oxide's RustPlugin where Carbon passes its own Plugin, which every plugin derives from.
		if (type.Name == "Plugin" && hook == "Oxide.Plugins.RustPlugin")
		{
			return true;
		}

		return compilation.GetTypeByMetadataName(hook) is not { } expected
			? type.Name == hook.Split('.', '+')[^1]
			: Bases(type).Contains(expected, SymbolEqualityComparer.Default) || Bases(expected).Contains(type, SymbolEqualityComparer.Default) || type.Name == expected.Name;
	}

	private static IEnumerable<ITypeSymbol> Bases(ITypeSymbol type)
	{
		for (ITypeSymbol? current = type; current != null; current = current.BaseType)
		{
			yield return current;
		}
	}
}
