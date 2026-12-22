---
title: Multi-file plugins
description: Split a plugin over several files and ship it as one .cszip.
---

# Multi-file plugins

When a plugin gets too long for one file, split the class over several and zip them. Carbon loads the zip as one plugin.

```txt
carbon/plugins/
  Shop.cszip
    Shop.cs            the [Info] line, commands, hooks
    Shop.Data.cs       saving and loading
    Shop.Interface.cs  drawing the menu
```

Every file holds a part of the same class. Each part says `partial`, and only one has `[Info]`:

::: code-group

```cs [Shop.cs]
namespace Carbon.Plugins;

[Info("Shop", "You", "1.0.0")]
public partial class Shop : VanillaPlugin
{
	[ChatCommand("shop")]
	private void Open(BasePlayer player, string command, string[] args)
	{
		player.ChatMessage($"The shop has {_stock.Count} items.");
	}
}
```

```cs [Shop.Data.cs]
using System.Collections.Generic;

namespace Carbon.Plugins;

public partial class Shop
{
	private readonly Dictionary<string, int> _stock = new()
	{
		["scrap"] = 100,
		["wood"] = 5000
	};
}
```

:::

## Make the zip

A `.cszip` is a normal zip with another ending. Put the files at the top and leave everything that isn't a `.cs` file out, because Carbon compiles all of it.

<For os="windows">

```powershell
Compress-Archive -Path Shop\*.cs -DestinationPath Shop.zip -Force
Move-Item Shop.zip C:\server\carbon\plugins\Shop.cszip -Force
```

</For>
<For os="linux">

```bash
cd Shop
zip -r ~/server/carbon/plugins/Shop.cszip . -i '*.cs'
```

</For>

Replace the file and the plugin reloads, like any other. The plugin takes its name from `[Info]`, so the zip can have any name.

## Work on it without zipping

Put the files in a folder under `carbon/plugins/cszip_dev`. Save any of them and the whole plugin compiles again.

```txt
carbon/plugins/cszip_dev/
  Shop/
    Shop.cs
    Shop.Data.cs
    Interface/Menu.cs
```

This works on Carbon builds with `Debug` in the file name, which are the Edge build and the ones for Rust's beta branches. The stable build ignores the folder, so zip it for release. Take the plugin out of `cszip_dev` if you put the `.cszip` on the same server.

## When another plugin needs the code too

A `.cszip` is still one plugin. Code that several plugins share belongs in an [extension](/devs/extensions).
