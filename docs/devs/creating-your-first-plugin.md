---
title: Creating Your First Plugin
description: Write, load and test a small Carbon plugin with a hook, a chat command and a console command.
---

<script setup lang="ts">
import { FilePenLineIcon, StarIcon, TerminalIcon } from 'lucide-vue-next'
</script>

# <FilePenLineIcon class="carbon-icon" /> Creating Your First Plugin

This page walks you through a small, working plugin. It is for developers who have a [local server](/devs/local-server-hosting) and, ideally, a [project set up](/devs/creating-your-project).

## Quick start

Create `carbon/plugins/HelloWorld.cs` on your server with this code:

```csharp
namespace Carbon.Plugins;

[Info("HelloWorld", "YourName", "1.0.0")]
[Description("Greets players and adds a /hello command.")]
public class HelloWorld : CarbonPlugin
{
    // Called once the server has fully started (or right away if it already has).
    private void OnServerInitialized()
    {
        Puts("HelloWorld is loaded!");
    }

    // Called when a player finishes connecting.
    private void OnPlayerConnected(BasePlayer player)
    {
        Puts($"{player.displayName} joined the server.");
    }

    // Typed in game chat as /hello
    [ChatCommand("hello")]
    private void HelloCommand(BasePlayer player, string command, string[] args)
    {
        SendReply(player, $"Hello, {player.displayName}!");
    }

    // Typed in the server console (or F1 console) as hello.server
    [ConsoleCommand("hello.server")]
    private void HelloConsoleCommand(ConsoleSystem.Arg arg)
    {
        arg.ReplyWith("Hello from the console!");
    }
}
```

Save the file. Carbon compiles and loads it within a moment. The server console shows `[HelloWorld] HelloWorld is loaded!`.

Join your server and type `/hello` in chat to test the command.

::: tip Generate the file for you
Run `c.createplugin "HelloWorld" "YourName" "Greets players."` in the server console. Carbon creates `carbon/plugins/HelloWorld.cs` with a ready-to-edit `CarbonPlugin`.
:::

## The rules a plugin must follow

Carbon only loads a class as a plugin when all of these are true:

| Rule | Example |
| --- | --- |
| The namespace is `Carbon.Plugins` or `Oxide.Plugins`. | `namespace Carbon.Plugins;` |
| The class has an `[Info]` attribute. | `[Info("HelloWorld", "YourName", "1.0.0")]` |
| The class name matches the file name. | `HelloWorld` in `HelloWorld.cs` |
| The class derives from a plugin base class. | `CarbonPlugin`, `RustPlugin` or `CovalencePlugin` |

`[Info]` takes the title, the author and the version. `[Description]` is optional and shows in plugin lists.

## How the parts work

**Hooks** are methods Carbon calls when something happens in the game. Name a method after the hook and give it the right parameters. Carbon finds it by name, so it can stay `private`. See the [hooks reference](/references/hooks/) for the full list.

**Chat commands** use `[ChatCommand("name")]`. The method gets the player, the command name and the arguments.

**Console commands** use `[ConsoleCommand("name")]`. The method gets a `ConsoleSystem.Arg`. Use `arg.Player()` to get the player who ran it, or `null` if it came from the server console.

**Logging** uses `Puts` for normal messages, `PrintWarning` for warnings and `PrintError` for errors. Each message starts with your plugin's title.

For more command options, such as permissions and auth levels, see [Commands](/devs/features/commands).

## <TerminalIcon class="carbon-icon" /> Load, reload and unload

Carbon watches `carbon/plugins`. When you save a file, Carbon recompiles and reloads that plugin. You can also control plugins from the server console:

| Command | What it does |
| --- | --- |
| `c.reload HelloWorld` | Reloads one plugin. Use `c.reload *` for all. |
| `c.load HelloWorld` | Loads a plugin that is not loaded. |
| `c.unload HelloWorld` | Unloads a plugin and ignores it until you load it again. |
| `c.plugins` | Lists all loaded plugins. |

If the plugin fails to compile, the error and line number appear in the server console.

## <StarIcon class="carbon-icon" /> CarbonPlugin or RustPlugin?

Both work on Carbon. Pick based on where the plugin will run.

| Base class | Namespace | Use it when |
| --- | --- | --- |
| `RustPlugin` | `Oxide.Plugins` | The plugin must also run on Oxide. |
| `CarbonPlugin` | `Carbon.Plugins` | The plugin is for Carbon only. |

`CarbonPlugin` extends `RustPlugin`, so it has the full Oxide API (`timer`, `permission`, `lang`, `webrequest`, `Config` and more). It adds Carbon extras, such as `CreateCUI()` for Carbon's CUI builder and `IsCommandCooledDown(...)` for command cooldowns.

Here is the same plugin written for Oxide compatibility:

```csharp
namespace Oxide.Plugins;

[Info("HelloWorld", "YourName", "1.0.0")]
[Description("Greets players and adds a /hello command.")]
public class HelloWorld : RustPlugin
{
    private void OnServerInitialized()
    {
        Puts("HelloWorld is loaded!");
    }

    [ChatCommand("hello")]
    private void HelloCommand(BasePlayer player, string command, string[] args)
    {
        SendReply(player, $"Hello, {player.displayName}!");
    }
}
```

To use Carbon-only code in an Oxide-compatible plugin, wrap it in `#if CARBON`. See [Conditionals](/devs/features/conditionals).

::: info Carbon 3.0
`CarbonPlugin` still derives from `RustPlugin` and works as before. 3.0 adds a "Carbon Vanilla" flavor with no Oxide code. There, plugins derive from `VanillaPlugin`, which has hooks, commands, logging and CUI, but no `timer`, `permission`, `lang`, `webrequest` or `Config`. [Learn more](/devs/project/carbon-3-migration)
:::

## Next steps

- [Plugin basics](/devs/plugin-basics): config files, data files, permissions and the plugin lifecycle.
- [Creating hooks](/devs/creating-hooks): react to more events and add your own hooks.
- [Cookbook](/devs/cookbook): small snippets for common tasks.
- [Beginner's guide](/tutorials/beginners-guide): a longer, step-by-step tutorial.
