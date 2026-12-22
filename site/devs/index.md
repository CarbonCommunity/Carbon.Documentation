---
title: Write plugins for Rust
description: A Carbon plugin is one C# file. Save it on the server and it runs.
---

# Write plugins for Rust

A plugin is one C# file. Save it in `carbon/plugins` and it runs. Save it again and the new version takes over, with players online.

<PluginStarter />

Drop the file into `carbon/plugins` on a server with Carbon. The console answers:

```console
Loaded plugin Greeter v1.0.0 by You [198ms]
```

Join the server and type `/greeter` in chat.

## If you have never written one

[Set up your machine](/devs/setup) gets you a server on your own computer and an editor that knows Rust's classes. [Write your first plugin](/devs/first-plugin) then starts from an empty file and explains each line as you add it. You need to know a little C#: what a class, a method and an `if` are.

## If you know what you are looking for

| You want to | Page |
| --- | --- |
| Copy something that works | [Recipes](/devs/recipes) |
| React to something in the game | [Hooks](/devs/hooks), and the [list of all hooks](/references/hooks/) |
| Change game code no hook covers | [Harmony patches](/devs/harmony) |
| Give players a command | [Commands](/devs/commands) |
| Draw on the screen | [CUI](/devs/cui) or the newer [LUI](/devs/lui) |
| Look up a class or method | [API](/api/) |
| Find out how Carbon works inside | [Architecture](/devs/internals/) |

## If you wrote Oxide plugins

<For edition="carbon minimal">

They run as they are. `RustPlugin` and `CovalencePlugin` exist, and so do `permission`, `timer`, `lang`, `webrequest` and the config and data files. In new plugins you can use `CarbonPlugin`, which is `RustPlugin` plus a cooldown helper, and put command rules in attributes such as `[Permission]` and `[Cooldown]`.

</For>
<For edition="vanilla">

Carbon Vanilla contains no Oxide code, so Oxide plugins don't load on it. [Carbon or Vanilla plugin?](/devs/editions) shows what replaces each Oxide helper.

</For>
