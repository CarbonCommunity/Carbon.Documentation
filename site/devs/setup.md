---
title: Set up your machine
description: Run a Rust server with Carbon on your own computer and get an editor that knows Rust's and Carbon's classes.
---

# Set up your machine

You need a Rust server to run plugins on and an editor that knows Rust's classes. Both fit on one computer, and the server doesn't have to be reachable from outside.

<Steps>

### Install a server with Carbon

Follow [Install Carbon](/owners/install) and come back once `c.version` answers in the server console. Pick the edition your plugin is for.

### Start it with a small map

A small map starts faster and needs less memory. 1000 is the smallest size Rust accepts.

<For os="windows">

```powershell
.\RustDedicated.exe -batchmode +server.identity dev +server.worldsize 1000 +server.seed 1 +server.hostname "Dev"
```

</For>
<For os="linux">

```bash
./carbon.sh -batchmode +server.identity dev +server.worldsize 1000 +server.seed 1 +server.hostname "Dev"
```

</For>

### Join it and make yourself owner

In Rust, press <kbd>F1</kbd> and connect:

```console
client.connect localhost:28015
```

Then type this in the server's console, with your own [Steam ID](/steam) and name, and join again:

```console
ownerid 76561198000000000 "You"
server.writecfg
```

As owner you can run commands that need auth level 2, and `server.writecfg` keeps it after a restart.

### Turn on developer mode

```console
c.developermode true
```

Restart the server once. Carbon now writes its own copies of Rust's assemblies to `carbon/developer/patched_assemblies`. In those copies private members are public, the way your plugin sees them when Carbon compiles it. The editor uses them, so it doesn't mark working code as an error.

### Add a project file

You need the [.NET SDK](https://dotnet.microsoft.com/download), and [Visual Studio](https://visualstudio.microsoft.com/), [Rider](https://www.jetbrains.com/rider/) or VS Code with the C# Dev Kit. Save this as `Plugins.csproj` in `carbon/plugins`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <Import Project="../../Carbon.targets" />

  <PropertyGroup>
    <TargetFramework>net48</TargetFramework>
    <DefineConstants>$(DefineConstants);CARBON;RUST</DefineConstants>
  </PropertyGroup>

  <ItemGroup>
    <Compile Remove="backups/**" />
  </ItemGroup>
</Project>
```

`Carbon.targets` comes with every Carbon release and lies next to `RustDedicated`. It references Rust, Unity and Carbon for you.

### Open it and save something

Open `Plugins.csproj` in your editor and add a file `Hello.cs`:

<For edition="carbon minimal">

```cs
namespace Carbon.Plugins;

[Info("Hello", "You", "1.0.0")]
public class Hello : CarbonPlugin
{
	private void OnServerInitialized(bool initial)
	{
		Puts("It works");
	}
}
```

</For>
<For edition="vanilla">

```cs
namespace Carbon.Plugins;

[Info("Hello", "You", "1.0.0")]
public class Hello : VanillaPlugin
{
	private void OnServerInitialized(bool initial)
	{
		Puts("It works");
	}
}
```

</For>

Save, and look at the server console:

```console
Loaded plugin Hello v1.0.0 by You [201ms]
[Hello] It works
```

</Steps>

You never build the project yourself. Carbon compiles the `.cs` file when you save it, and the project is there for completion, "go to definition" and red underlines.

## Keep your plugins in another folder

Put the project anywhere and point the import at your server, for example `<Import Project="C:/rust/server/Carbon.targets" />`. To send the files over with each build, add this inside `<Project>`:

```xml
<Target Name="CopyToServer" AfterTargets="Build">
  <ItemGroup>
    <PluginFile Include="*.cs" />
  </ItemGroup>
  <Copy SourceFiles="@(PluginFile)" DestinationFolder="$(RustServerRootPath)carbon/plugins" SkipUnchangedFiles="true" />
</Target>
```

## When the editor and the server disagree

The server is right. These are the usual reasons:

| You see | Do this |
| --- | --- |
| `BasePlayer` and everything else is red | Check the path in `<Import>`, then reload the project |
| Only private Rust members are red | Turn on developer mode and restart the server, so the copies exist |
| Red after a Rust or Carbon update | Start the server once, then restart the editor |
| Thousands of warnings about versions (`MSB3277`) | Ignore them. They come from Rust's own files |
| Hundreds of errors about `System` | `TargetFramework` has to be `net48`, unless the server runs on [Ferrite](/devs/internals/ferrite) |

To step through a plugin with a debugger, see [Debug and profile](/devs/profiling).
