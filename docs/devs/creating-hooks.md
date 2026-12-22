---
title: Creating Hooks
description: How to patch Rust code from your own plugin with AutoPatch, and how to add a new hook to Carbon itself.
slug: creating-hooks
type: page
---

<script lang="ts" setup>
import { ref, onMounted } from 'vue'

const hookInput = ref('MyHook')
const hookInputResult = ref('...')

onMounted(async () => {
    await getHookId(hookInput.value)
})

async function getHookId(input: string) {
    hookInputResult.value = '...'
    const response = await fetch('https://api.carbonmod.gg/mdhash/?hook=' + input)
    let data = await response.text()
    hookInputResult.value = data
}

</script>

# Creating Hooks

A hook is a method Carbon calls on your plugin when something happens in the game. When the hook you need doesn't exist, you have two options:

- **Patch Rust from your plugin** with `[AutoPatch]`. Only your plugin is affected. This is what most developers need.
- **Add a hook to Carbon** so every plugin can use it. This means contributing to the Carbon repository.

Check the [hooks reference](/references/hooks/) first. The hook you need may already exist.

## Quick start: patch Rust from your plugin

Add a nested class with `[AutoPatch]` and a Harmony `[HarmonyPatch]` attribute. Carbon applies the patch when your plugin loads and removes it when your plugin unloads.

```csharp
using HarmonyLib;
using Oxide.Core.Plugins;

namespace Carbon.Plugins;

[Info("HeliBlind", "YourName", "1.0.0")]
public class HeliBlind : CarbonPlugin
{
    [AutoPatch]
    [HarmonyPatch(typeof(PatrolHelicopterAI), "PlayerVisible", new[] { typeof(BasePlayer) })]
    public class PlayerVisiblePatch
    {
        // Runs before PatrolHelicopterAI.PlayerVisible(BasePlayer ply)
        public static bool Prefix(BasePlayer ply, ref bool __result)
        {
            if (ply.IsSleeping())
            {
                __result = false; // the helicopter can't see sleeping players
                return false;     // skip the original method
            }

            return true; // run the original method
        }
    }
}
```

::: tip
This example is for learning. Carbon already has a [`CanPatrolHeliSeePlayer`](/references/hooks/) hook for this method, so in a real plugin you would use that hook instead.
:::

Harmony rules worth knowing:

- `Prefix` runs before the original method. Return `false` to skip the original.
- `Postfix` runs after the original method. It can read or change `__result`.
- `__instance` is the object the method was called on. `__result` is the return value.
- Parameters are matched by name, so `ply` must match the original method's parameter name.

## AutoPatch options

`[AutoPatch]` works the same as on Oxide. Carbon adds a few options.

| Option | Default | What it does |
| --- | --- | --- |
| `IsRequired` | `false` | If the patch fails, unload the plugin. |
| `Order` | `AfterPluginInit` | When to apply the patch. See the table below. |
| `PatchSuccessCallback` | none | Name of a `public` method on your plugin to call when the patch succeeds. |
| `PatchFailureCallback` | none | Name of a `public` method on your plugin to call when the patch fails. |
| `Silent` | `false` | Don't print "Automatically Harmony patched..." to the console. |

| `Order` value | When the patch is applied |
| --- | --- |
| `AfterPluginInit` | Right after `Init()`. |
| `AfterPluginLoad` | Right after `Loaded()`. |
| `AfterOnServerInitialized` | Right after `OnServerInitialized()`. |
| `Delayed` | Only when you call `ApplyDelayedPatches()`. Remove it with `UnapplyDelayedPatches()`. |

```csharp
using HarmonyLib;
using Oxide.Core.Plugins;

namespace Carbon.Plugins;

[Info("HeliBlind", "YourName", "1.0.0")]
public class HeliBlind : CarbonPlugin
{
    public void OnPatched() => Puts("Patch applied");

    public void OnPatchFailed() => PrintError("Patch failed, unloading");

    [AutoPatch(
        IsRequired = true,
        Order = AutoPatchAttribute.Orders.AfterOnServerInitialized,
        PatchSuccessCallback = nameof(OnPatched),
        PatchFailureCallback = nameof(OnPatchFailed))]
    [HarmonyPatch(typeof(PatrolHelicopterAI), "PlayerVisible", new[] { typeof(BasePlayer) })]
    public class PlayerVisiblePatch
    {
        public static bool Prefix(BasePlayer ply, ref bool __result)
        {
            if (!ply.IsSleeping()) return true;

            __result = false;
            return false;
        }
    }
}
```

## Turn a patch into a hook other plugins can use

Call `Interface.CallHook` from your patch. Any plugin can then add a method with that name, just like a built-in hook.

```csharp
using HarmonyLib;
using Oxide.Core;
using Oxide.Core.Plugins;

namespace Carbon.Plugins;

[Info("HeliHooks", "YourName", "1.0.0")]
public class HeliHooks : CarbonPlugin
{
    [AutoPatch]
    [HarmonyPatch(typeof(PatrolHelicopterAI), "PlayerVisible", new[] { typeof(BasePlayer) })]
    public class PlayerVisiblePatch
    {
        public static bool Prefix(PatrolHelicopterAI __instance, BasePlayer ply, ref bool __result)
        {
            // Plugins can return a bool from OnHeliCanSee to override visibility
            if (Interface.CallHook("OnHeliCanSee", __instance, ply) is bool result)
            {
                __result = result;
                return false;
            }

            return true;
        }
    }
}
```

Another plugin then listens like this:

```csharp
private object OnHeliCanSee(PatrolHelicopterAI heli, BasePlayer player)
{
    return player.IsAdmin ? false : null; // null means "no opinion"
}
```

## Manual Harmony patching

::: danger Not recommended
Manage your own Harmony instance only if `[AutoPatch]` can't do what you need. If you forget to unpatch, or unpatch with the wrong ID, you can break other plugins' patches.
:::

```csharp
using System.Reflection;
using HarmonyLib;

namespace Carbon.Plugins;

[Info("ManualPatch", "YourName", "1.0.0")]
public class ManualPatch : CarbonPlugin
{
    private const string HarmonyId = "com.yourname.manualpatch";
    private Harmony harmony;

    private void Init()
    {
        harmony = new Harmony(HarmonyId);
        harmony.PatchAll(Assembly.GetExecutingAssembly());
    }

    private void Unload()
    {
        harmony?.UnpatchAll(HarmonyId); // always pass your own ID
    }

    [HarmonyPatch(typeof(PatrolHelicopterAI), "PlayerVisible", new[] { typeof(BasePlayer) })]
    public class PlayerVisiblePatch
    {
        public static bool Prefix(BasePlayer ply, ref bool __result)
        {
            if (!ply.IsSleeping()) return true;

            __result = false;
            return false;
        }
    }
}
```

## How Carbon's hooks work

You don't need this to write plugins, but it helps when you contribute hooks or debug them.

- Carbon's hooks are Harmony patches shipped as three files in `carbon/managed/hooks`: `Carbon.Hooks.Base.dll`, `Carbon.Hooks.Community.dll` and `Carbon.Hooks.Oxide.dll`. When hook updates are on in the Carbon config (`SelfUpdating.HookUpdates`), Carbon downloads fresh copies of the Community and Oxide files from its CDN on startup.
- Most hooks are **dynamic**: Carbon only patches the game method when at least one plugin or module uses that hook, and removes the patch when none do. A server with fewer plugins runs fewer patches.
- Carbon calls hooks by a numeric ID, not by name. The ID is the first 4 bytes of the MD5 hash of the hook name, read as an unsigned integer. In code, get it with `HookStringPool.GetOrAdd("HookName")`.

Useful console commands:

| Command | What it does |
| --- | --- |
| `c.hooks` | Lists active hooks with their status, fire count, time and subscribers. `c.hooks loaded` lists every loaded hook; add `-p`, `-s` or `-d` to show only patches, static or dynamic hooks. |
| `c.hookinfo HookName` | Shows details for one hook: status, which plugins use it, time and memory. |
| `c.debughook HookName` | Logs every time the hook fires. This can slow the server down. |
| `c.firehook HookName` | Fires a hook manually, for testing. |

## Add a hook to Carbon

Community hooks live in the Carbon repository under `src/Carbon.Hooks/Carbon.Hooks.Community/src/<Category>/`, one file per hook. Each hook is a class that derives from `Patch` and carries two sets of attributes:

- `HookAttribute.*` tells Carbon **what to patch**.
- `MetadataAttribute.*` describes the hook for the [hooks reference](/references/hooks/).

Here is a real hook, `CanPatrolHeliSeePlayer`:

```csharp
using API.Hooks;

namespace Carbon.Hooks;

public partial class Category_Entity
{
    public partial class Entity_PatrolHelicopterAI
    {
        [HookAttribute.Patch("CanPatrolHeliSeePlayer", "CanPatrolHeliSeePlayer", typeof(PatrolHelicopterAI), "PlayerVisible", new System.Type[] { typeof(BasePlayer) })]

        [MetadataAttribute.Info("Can the Patrol Helicopter see the player.")]
        [MetadataAttribute.Parameter("heli", typeof(PatrolHelicopterAI))]
        [MetadataAttribute.Parameter("player", typeof(BasePlayer))]
        [MetadataAttribute.Return(typeof(bool))]

        public class CanPatrolHeliSeePlayer : Patch
        {
            public static bool Prefix(BasePlayer ply, ref PatrolHelicopterAI __instance, out bool __result)
            {
                // 2827558490 is the ID of "CanPatrolHeliSeePlayer"
                if (HookCaller.CallStaticHook(2827558490, __instance, ply) is bool boolean)
                {
                    __result = boolean;
                    return false; // a plugin returned a value: skip the original
                }

                __result = default;
                return true; // no plugin returned a value: run the original
            }
        }
    }
}
```

### Hook attributes

| Attribute | Required | What it does |
| --- | --- | --- |
| `[HookAttribute.Patch(name, fullName, type, method, args)]` | Yes | The hook name plugins use, a unique full name, and the Rust method to patch. `args` are the method's parameter types and pick the overload. Pass an empty array (or `null`) only for a method with no parameters. |
| `[HookAttribute.Options(HookFlags.X)]` | No | Changes how the hook behaves. See the flags below. |
| `[HookAttribute.Dependencies(new[] { "OtherHook" })]` | No | Installs other hooks this one relies on. |
| `[HookAttribute.Identifier("...")]` | No | A fixed ID for the patch. A random one is used if you leave it out. |

When one hook name is declared by more than one class (for example, to patch several methods), give each class the same `name` and a different `fullName`, for example `"OnPlayerLanguageChanged [BasePlayer]"` and `"OnPlayerLanguageChanged [IPlayer]"`.

| `HookFlags` | What it means |
| --- | --- |
| `None` | A normal dynamic hook, patched only while something uses it. |
| `Static` | Always patched, whether or not anything uses it. Used by Carbon internals. |
| `Patch` | A plain patch that isn't called as a hook. |
| `Hidden` | Hidden from hook listings. |
| `IgnoreChecksum` | Skip the check that the target method hasn't changed. |
| `MetadataOnly` | Documentation only. Carbon calls this hook from its own code, so nothing is patched. |

### Metadata attributes

| Attribute | Repeatable | What it does |
| --- | --- | --- |
| `[MetadataAttribute.Info("...")]` | Yes | One line of description per attribute. |
| `[MetadataAttribute.Parameter("name", typeof(T))]` | Yes | One per hook argument, in order. Set `ByRef = true` for `ref` arguments, or pass `true` as the third argument for optional ones. |
| `[MetadataAttribute.Return(typeof(T))]` | No | The type plugins can return. Leave it out for `void`. Set `Discarded = true` if return values are ignored. |
| `[MetadataAttribute.Category("...")]` | No | Groups the hook in the reference. |
| `[MetadataAttribute.OxideCompatible]` | No | Marks the hook as working the same as Oxide's. |

### Get a hook's ID

Call hooks with `HookCaller.CallStaticHook(id, args...)` instead of `Interface.CallHook("name", ...)`. Numeric IDs are much faster.

<div class="tip custom-block">

Type a hook name to get its ID: <code><input v-model="hookInput" class="w-28" placeholder="MyHook" @keyup.enter="getHookId(hookInput)"></input></code> (press Enter)<br>
Your call: <code>HookCaller.CallStaticHook({{ hookInputResult }}, /* args */);</code>

</div>

::: info Carbon 3.0
In 3.0 the hook attributes and `Patch` moved from the `API.Hooks` namespace to `Carbon.Hooks`, and `MetadataAttribute.OxideCompatible` was removed. Community hooks are built from source with each Carbon build. [Learn more](/devs/project/carbon-3-migration)
:::

## Related

- [Plugin Basics](/devs/plugin-basics)
- [Hooks reference](/references/hooks/)
- [Hook pipeline](/devs/project/hook-pipeline)
- [Contributing](/devs/project/contributing)
