---
title: Image Database Module
description: The built-in module that downloads, stores and reuses images for in-game UIs.
---

# Image Database Module

The Image Database module downloads images from the web and stores them on your server. The admin panel and plugins use it to show images in their UIs without downloading them again each time. You rarely need to touch it.

## Overview

| | |
|---|---|
| Module ID | `ImageDatabase` |
| Enabled by default | Yes |
| Can be disabled | No (always on) |
| Config file | `carbon/modules/ImageDatabase/config.json` |
| Image index | `carbon/modules/ImageDatabase/data.db` |
| Permissions | None |
| Marks server as modded | No |

## How it works

1. A plugin asks for an image by URL and gives it a short name (a key), such as `logo`.
2. The module downloads the image and saves it in Rust's file storage.
3. Later, the plugin asks for `logo` and gets the stored image right away.

The list of keys and stored images is saved in `data.db` every time the server saves.

If Carbon detects that the server's identifier has changed, it clears the database and downloads the images again. It does the same if the `checkmark` image is missing.

## Configuration

```json
{
  "Enabled": true,
  "Config": {
    "TimeoutPerUrl": 2.0,
    "LoadDefaultImagesOnStartup": true
  },
  "Version": "..."
}
```

| Key | Default | What it does |
|---|---|---|
| `TimeoutPerUrl` | `2.0` | Seconds allowed per image before a download batch times out. |
| `LoadDefaultImagesOnStartup` | `true` | Download Carbon's default images (listed below) when the server starts. |

After editing the file by hand, run `c.reloadmodule ImageDatabase`.

## Commands

All commands need auth level 2.

| Command | What it does |
|---|---|
| `imagedb.loaddefaults` | Downloads all default images again, replacing the stored copies. |
| `imagedb.deleteimage <url>` | Deletes a stored image by its URL. |
| `imagedb.clearinvalid` | Removes stored files that are too large (about 4 MB or more) from Rust's file storage. |

::: tip Images look broken?
Run `imagedb.loaddefaults` to download the default images again.
:::

## Default images

Carbon downloads these images at startup. The admin panel uses them, and plugins can use them by key.

| Key | Image | URL |
|---|---|---|
| `carbonb` | ![carbonb](https://cdn.carbonmod.gg/carbonlogo_b.png){width=32px} | https://cdn.carbonmod.gg/carbonlogo_b.png |
| `carbonw` | ![carbonw](https://cdn.carbonmod.gg/carbonlogo_w.png){width=32px} | https://cdn.carbonmod.gg/carbonlogo_w.png |
| `carbonbs` | ![carbonbs](https://cdn.carbonmod.gg/carbonlogo_bs.png){width=32px} | https://cdn.carbonmod.gg/carbonlogo_bs.png |
| `carbonws` | ![carbonws](https://cdn.carbonmod.gg/carbonlogo_ws.png){width=32px} | https://cdn.carbonmod.gg/carbonlogo_ws.png |
| `cflogo` | ![cflogo](https://cdn.carbonmod.gg/content/codefling-logo.png){width=32px} | https://cdn.carbonmod.gg/content/codefling-logo.png |
| `checkmark` | ![checkmark](https://cdn.carbonmod.gg/content/checkmark.png){width=32px} | https://cdn.carbonmod.gg/content/checkmark.png |
| `umodlogo` | ![umodlogo](https://cdn.carbonmod.gg/content/umod-logo.png){width=32px} | https://cdn.carbonmod.gg/content/umod-logo.png |
| `clouddl` | ![clouddl](https://cdn.carbonmod.gg/content/cloud-dl.png){width=32px} | https://cdn.carbonmod.gg/content/cloud-dl.png |
| `trashcan` | ![trashcan](https://cdn.carbonmod.gg/content/trash-can.png){width=32px} | https://cdn.carbonmod.gg/content/trash-can.png |
| `shopping` | ![shopping](https://cdn.carbonmod.gg/content/shopping-cart.png){width=32px} | https://cdn.carbonmod.gg/content/shopping-cart.png |
| `installed` | ![installed](https://cdn.carbonmod.gg/content/installed.png){width=32px} | https://cdn.carbonmod.gg/content/installed.png |
| `reload` | ![reload](https://cdn.carbonmod.gg/content/reload.png){width=32px} | https://cdn.carbonmod.gg/content/reload.png |
| `update-pending` | ![update-pending](https://cdn.carbonmod.gg/content/update-pending.png){width=32px} | https://cdn.carbonmod.gg/content/update-pending.png |
| `magnifying-glass` | ![magnifying-glass](https://cdn.carbonmod.gg/content/magnifying-glass.png){width=32px} | https://cdn.carbonmod.gg/content/magnifying-glass.png |
| `filter` | ![filter](https://cdn.carbonmod.gg/content/filter.png){width=32px} | https://cdn.carbonmod.gg/content/filter.png |
| `star` | ![star](https://cdn.carbonmod.gg/content/star.png){width=32px} | https://cdn.carbonmod.gg/content/star.png |
| `glow` | ![glow](https://cdn.carbonmod.gg/content/glow.png){width=32px} | https://cdn.carbonmod.gg/content/glow.png |
| `gear` | ![gear](https://cdn.carbonmod.gg/content/gear.png){width=32px} | https://cdn.carbonmod.gg/content/gear.png |
| `sort` | ![sort](https://cdn.carbonmod.gg/content/sort.png){width=32px} | https://cdn.carbonmod.gg/content/sort.png |
| `close` | ![close](https://cdn.carbonmod.gg/content/close.png){width=32px} | https://cdn.carbonmod.gg/content/close.png |
| `fade` | ![fade](https://cdn.carbonmod.gg/content/fade.png){width=32px} | https://cdn.carbonmod.gg/content/fade.png |
| `graph` | ![graph](https://cdn.carbonmod.gg/content/graph.png){width=32px} | https://cdn.carbonmod.gg/content/graph.png |
| `maximize` | ![maximize](https://cdn.carbonmod.gg/content/maximize.png){width=32px} | https://cdn.carbonmod.gg/content/maximize.png |
| `minimize` | ![minimize](https://cdn.carbonmod.gg/content/minimize.png){width=32px} | https://cdn.carbonmod.gg/content/minimize.png |
| `folder` | ![folder](https://cdn.carbonmod.gg/content/folder.png){width=32px} | https://cdn.carbonmod.gg/content/folder.png |
| `file` | ![file](https://cdn.carbonmod.gg/content/file.png){width=32px} | https://cdn.carbonmod.gg/content/file.png |
| `translate` | ![translate](https://cdn.carbonmod.gg/content/translate.png){width=32px} | https://cdn.carbonmod.gg/content/translate.png |
| `cf_hero` | ![cf_hero](https://cdn.carbonmod.gg/content/cf_hero.png){width=32px} | https://cdn.carbonmod.gg/content/cf_hero.png |
| `umod_hero` | ![umod_hero](https://cdn.carbonmod.gg/content/umod_hero.png){width=32px} | https://cdn.carbonmod.gg/content/umod_hero.png |
| `installed_hero` | ![installed_hero](https://cdn.carbonmod.gg/content/installed_hero.png){width=32px} | https://cdn.carbonmod.gg/content/installed_hero.png |
| `hero_fade` | ![hero_fade](https://cdn.carbonmod.gg/content/hero_fade.png){width=32px} | https://cdn.carbonmod.gg/content/hero_fade.png |
| `fade_flip` | ![fade_flip](https://cdn.carbonmod.gg/content/fade_flip.png){width=32px} | https://cdn.carbonmod.gg/content/fade_flip.png |
| `empty_star` | ![empty_star](https://cdn.carbonmod.gg/content/empty_star.png){width=32px} | https://cdn.carbonmod.gg/content/empty_star.png |
| `half_star` | ![half_star](https://cdn.carbonmod.gg/content/half_star.png){width=32px} | https://cdn.carbonmod.gg/content/half_star.png |
| `full_star` | ![full_star](https://cdn.carbonmod.gg/content/full_star.png){width=32px} | https://cdn.carbonmod.gg/content/full_star.png |
| `top_left` | ![top_left](https://cdn.carbonmod.gg/content/top_left.png){width=32px} | https://cdn.carbonmod.gg/content/top_left.png |
| `default_profile` | ![default_profile](https://cdn.carbonmod.gg/content/default_profile.jpg){width=32px} | https://cdn.carbonmod.gg/content/default_profile.jpg |
| `bsod` | ![bsod](https://cdn.carbonmod.gg/content/bsod.png){width=32px} | https://cdn.carbonmod.gg/content/bsod.png |

::: info Carbon 3.0
`umodlogo` and `umod_hero` are only added when the Oxide compatibility package is loaded. Carbon Vanilla doesn't have them. [Learn more](/owners/carbon-3)
:::

## For developers

To store and show images from your plugin, see [Image Database Module (developers)](/devs/modules/image-db-module).

## Related

- [What are Carbon Modules?](/owners/modules/what-are-modules)
- [Admin Module](/owners/modules/admin-module)
