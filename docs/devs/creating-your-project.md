---
title: Creating Your Project
description: Set up an IDE project that knows about Rust and Carbon, so you get autocomplete and build errors while you write plugins.
---

<script setup lang="ts">
import CarbonButton from '@/components/CarbonButton.vue'
import { CloudDownloadIcon, DatabaseIcon, FilePenIcon, FilePlusIcon, PackageIcon, PowerIcon } from 'lucide-vue-next'
</script>

# <DatabaseIcon class="carbon-icon" /> Creating Your Project

This page shows you how to make a C# project that references Rust and Carbon. Do this once, after you have a [local server](/devs/local-server-hosting) running.

Carbon compiles plugins itself, from the `.cs` files in `carbon/plugins`. The IDE project is only there to give you autocomplete, navigation and error checking.

## Quick start

1. Install [Visual Studio](https://visualstudio.microsoft.com/) with the ".NET desktop development" workload, or [JetBrains Rider](https://www.jetbrains.com/rider/).
2. In your server's `carbon/config.json`, set `"DeveloperMode": true`.
3. Restart the server once. Carbon now writes publicized Rust assemblies to `carbon/developer/patched_assemblies`.
4. Create a new folder for your project, for example `C:\RustDev\MyPlugins`.
5. In that folder, create `MyPlugins.csproj` with this content. Change the path to point at your server folder:

   ```xml
   <Project Sdk="Microsoft.NET.Sdk">
     <Import Project="C:\RustDev\server\Carbon.targets" />

     <PropertyGroup>
       <TargetFramework>net48</TargetFramework>
       <LangVersion>latest</LangVersion>
     </PropertyGroup>
   </Project>
   ```

6. Open the `.csproj` in your IDE and add a `.cs` file. Continue with [Creating your first plugin](/devs/creating-your-first-plugin).

## <FilePenIcon class="carbon-icon" /> Turn on developer mode

Developer mode makes Carbon save copies of the Rust assemblies it patches. These copies are "publicized": private members are made public, the same way Carbon sees them when it compiles your plugin. Your IDE needs them to match what Carbon allows.

You can turn it on in two ways:

- Set `"DeveloperMode": true` in `carbon/config.json`.
- Run `c.developermode true` in the server console. This saves the config for you.

Carbon writes the files at startup, so restart the server after you turn it on.

## <FilePlusIcon class="carbon-icon" /> What Carbon.targets does

Every Carbon release puts a `Carbon.targets` file in the server's root folder. When your project imports it, it:

- References every DLL in `RustDedicated_Data/Managed`.
- References the publicized copies in `carbon/developer/patched_assemblies`.
- References Carbon's DLLs from `carbon/managed`: `Carbon.dll`, `Carbon.Common.dll`, `Carbon.SDK.dll`, `Carbon.Startup.dll`, `Carbon.Profiler.dll`, `Carbon.Test.dll`, `Carbon.UniTask.dll` and `Carbon.Proxy.dll`.
- Adds Carbon's compiler polyfills analyzer, if present, so newer C# features work on .NET Framework 4.8.
- Turns off the default .NET standard library, so you compile against Rust's own `mscorlib`.
- Sets `RustServerRootPath` to the server folder, which you can use in your own build steps.

All references are set to not copy into your build output.

::: info Carbon 3.0
In 3.0, `Carbon.targets` also detects Ferrite (.NET 11) servers and switches to their folders, and references optional packages in `carbon/managed/packages`, such as `Carbon.Oxide`. [Learn more](/devs/project/carbon-3-migration)
:::

## Copy plugins to the server on build

Carbon only loads plugins from `carbon/plugins`. To copy your files there every time you build, add this to your `.csproj`, inside `<Project>`:

```xml
<Target Name="CopyPluginsToServer" AfterTargets="Build">
  <ItemGroup>
    <PluginFiles Include="*.cs" />
  </ItemGroup>
  <Copy SourceFiles="@(PluginFiles)" DestinationFolder="$(RustServerRootPath)carbon/plugins" SkipUnchangedFiles="true" />
</Target>
```

Carbon watches the `carbon/plugins` folder and reloads a plugin when its file changes.

::: tip One plugin per file
Carbon expects one plugin class per `.cs` file, and the class name must match the file name. Keep each plugin in its own file in the project root.
:::

## <PackageIcon class="carbon-icon" /> NuGet package (optional)

Carbon is also published on NuGet as [`Carbon.Community`](https://www.nuget.org/packages/Carbon.Community). It contains `Carbon.Common.dll`, `Carbon.SDK.dll`, `Carbon.Profiler.dll` and `Carbon.Test.dll` for .NET Framework 4.8.

The package does **not** include the Rust assemblies. For plugin work, `Carbon.targets` is the better choice. Use the package when you build a library or run CI without a Rust server.

```xml
<ItemGroup>
  <PackageReference Include="Carbon.Community" Version="*" />
</ItemGroup>
```

## <CloudDownloadIcon class="carbon-icon" /> Visual Studio template (optional)

There is a Visual Studio project template that sets up the project and a local server in one folder.

<CarbonButton href="https://cdn.carbonmod.gg/TemplateProject.zip" text="TemplateProject.zip" :icon="CloudDownloadIcon" external/>

1. Move `TemplateProject.zip` (do not extract it) to `%USERPROFILE%\Documents\Visual Studio 2022\Templates\ProjectTemplates\`.
2. In Visual Studio, choose **Create a new project**, search for `carbon`, and pick **Carbon Template**.
3. Set the name and location, tick **Place solution and project in the same directory**, and click **Create**.
4. In the new project, run `Rust/Download_Quickstart.bat`, then the `update_*.bat` script for the branch you want.
5. Edit and run `run.bat`.
6. Restart Visual Studio after the server has booted once.

## <PowerIcon class="carbon-icon" /> Troubleshooting

| Problem | Fix |
| --- | --- |
| Rust types like `BasePlayer` are red. | Check the `Import` path points to the real `Carbon.targets`, then reload the project. |
| Private Rust members show errors. | Turn on developer mode and restart the server, so `patched_assemblies` exists. |
| References are missing after a Rust or Carbon update. | Restart the server, then restart your IDE. |
| Build fails with many `System` errors. | Make sure `TargetFramework` is `net48`. |
| Files fail to load or install. | Move your server and project closer to the drive root. Windows has a 260-character path limit. |

## Related

- [Local server hosting](/devs/local-server-hosting)
- [Creating your first plugin](/devs/creating-your-first-plugin)
- [Plugin basics](/devs/plugin-basics)
- [Conditionals](/devs/features/conditionals)
