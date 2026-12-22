---
title: Image Database Module
description: Download, cache and reuse images in your plugin UI with Carbon's built-in Image Database module, including QR codes.
---

# Image Database Module

The Image Database module downloads images from URLs, stores them in Rust's file storage, and gives you an ID to use in UI. Stored images survive restarts, so the server doesn't download them again every boot. Use it whenever your plugin UI shows images from the web, or when you need a QR code.

## Quick start

```csharp
using Carbon.Base;
using Carbon.Modules;

namespace Carbon.Plugins;

[Info("ImageDemo", "you", "1.0.0")]
public class ImageDemo : CarbonPlugin
{
    private ImageDatabaseModule _images;

    private void OnServerInitialized()
    {
        _images = BaseModule.GetModule<ImageDatabaseModule>();
        _images.Queue("imagedemo.logo", "https://example.com/logo.png");
    }

    private string GetLogo()
    {
        // "0" means the image isn't downloaded yet
        return _images.GetImageString("imagedemo.logo");
    }
}
```

Use the returned string as the `Png` of a `CuiRawImageComponent`.

## Module facts

| | |
|---|---|
| Class | `ImageDatabaseModule` (namespace `Carbon.Modules`) |
| Module name | `ImageDatabase` |
| Always enabled | Yes. Owners can't turn it off. |
| Config | `carbon/modules/ImageDatabase/config.json` |
| Stored data | `carbon/modules/ImageDatabase/data.db` |
| Source | [ImageDatabaseModule.cs](https://github.com/CarbonCommunity/Carbon/blob/main/src/Carbon.Components/Carbon.Common/src/Carbon/Modules/ImageDatabaseModule/ImageDatabaseModule.cs) |

You can also reach the instance through the static field `ImageDatabaseModule.Singleton`.

## How keys and URLs work

Every stored image is saved under its URL. A **key** is a short name that points to a URL.

- `Queue("logo", url)` saves the mapping `logo → url`, then downloads `url`.
- `GetImage("logo")` looks up the URL for `logo`, then returns the stored ID.
- You can always use the full URL instead of a key.

Prefix your keys with your plugin name (`myplugin.logo`) so they don't clash with other plugins or Carbon's own keys.

Downloads run in the background. Right after `Queue`, `GetImage` may still return `0`. Use a callback (see below) or check `HasImage` before drawing UI.

## API

### Queue images

| Method | What it does |
|---|---|
| `Queue(string key, string url)` | Map a key to a URL and download it. |
| `Queue(string url)` | Download a URL. The URL is its own key. |
| `Queue(Dictionary<string, string> mappedUrls)` | Map and download many `key → url` pairs. |
| `Queue(Action<List<ImageQueueResult>> onComplete, Dictionary<string, string> mappedUrls)` | Same, then call `onComplete` with the results. |
| `QueueBatch(bool @override, IEnumerable<string> urls)` | Download a list of URLs without keys. |
| `QueueBatch(bool @override, Action<List<ImageQueueResult>> onComplete, IEnumerable<string> urls)` | Same, with a callback. |

Each `Queue` method also has an overload that starts with `bool @override`.

- `@override: false` (default): URLs already stored are skipped.
- `@override: true`: stored copies are deleted and downloaded again.

`ImageQueueResult` has `Url`, `Data` (the bytes), `CRC` (the stored ID) and `Success`. Images that were already stored come first in the list. Failed downloads are left out. Images over the size limit stay in the list with `Success = false`.

URLs in a batch download one at a time. The callback runs once every URL has finished.

::: warning
Images of 4,104,304 bytes (about 3.9 MB) or more are not stored.
:::

### Read images

| Method | Returns |
|---|---|
| `uint GetImage(string keyOrUrl)` | The stored ID, or `0` if missing. |
| `string GetImageString(string keyOrUrl)` | The ID as a string, ready for a `Png` field. |
| `bool HasImage(string keyOrUrl)` | `true` if the image exists in file storage. |
| `string GetKeyImage(string key)` | The URL a key points to, or `null`. |

### Add, map and remove

| Method | What it does |
|---|---|
| `AddImage(string keyOrUrl, byte[] imageData, FileStorage.Type type = FileStorage.Type.png)` | Store raw image bytes under a name. No download. |
| `AddMap(string key, string url)` | Point a key at a URL without downloading. |
| `RemoveMap(string key)` | Remove a key mapping. The image stays. |
| `bool DeleteImage(string url)` | Delete one stored image by URL (or the name used in `AddImage`). |
| `DeleteAllImages(string url)` | Delete every stored image whose URL starts with this text. |
| `SendImage(BasePlayer player, string name)` | Push an image to one player's client ahead of time. |

::: tip
`DeleteImage` looks up the exact stored name. For downloaded images, pass the URL, not the key.
:::

### QR codes

```csharp
public uint GetQRCode(string text, int pixels = 20, bool transparent = false, bool quietZones = true, bool whiteMode = false)
```

Creates a QR code PNG for `text`, stores it, and returns its ID. Text that starts with `http` is encoded as a URL. Results are cached by `text` and `pixels` only, so a second call with the same text and size returns the first image even if `transparent`, `quietZones` or `whiteMode` differ.

| Parameter | What it does |
|---|---|
| `pixels` | Pixels per QR module. Bigger means a larger image. |
| `transparent` | Transparent background instead of white. |
| `quietZones` | Keep the blank border around the code. |
| `whiteMode` | White code on a black background. |

## Config

`carbon/modules/ImageDatabase/config.json`:

| Key | Default | What it does |
|---|---|---|
| `TimeoutPerUrl` | `2` | Seconds per URL used for a download batch's timeout timer. |
| `LoadDefaultImagesOnStartup` | `true` | Queue Carbon's default images when the server starts. |

## Console commands

All need auth level 2.

| Command | What it does |
|---|---|
| `imagedb.loaddefaults` | Re-download all default images. |
| `imagedb.deleteimage <url>` | Delete one stored image. |
| `imagedb.clearinvalid` | Remove stored files that are over the size limit. |

## When images are cleared

The database is tied to the server's identifier. If it changes, Carbon logs a warning and clears all stored images. This can happen after a wipe. Queue your images every time your plugin loads; images already stored are skipped, so this is cheap.

## Default images

Carbon queues these keys on startup (if `LoadDefaultImagesOnStartup` is on). You can use them in your own UI.

| Key | URL |
|---|---|
| `carbonb` | `https://cdn.carbonmod.gg/carbonlogo_b.png` |
| `carbonw` | `https://cdn.carbonmod.gg/carbonlogo_w.png` |
| `carbonbs` | `https://cdn.carbonmod.gg/carbonlogo_bs.png` |
| `carbonws` | `https://cdn.carbonmod.gg/carbonlogo_ws.png` |
| `cflogo` | `https://cdn.carbonmod.gg/content/codefling-logo.png` |
| `checkmark` | `https://cdn.carbonmod.gg/content/checkmark.png` |
| `umodlogo` | `https://cdn.carbonmod.gg/content/umod-logo.png` |
| `clouddl` | `https://cdn.carbonmod.gg/content/cloud-dl.png` |
| `trashcan` | `https://cdn.carbonmod.gg/content/trash-can.png` |
| `shopping` | `https://cdn.carbonmod.gg/content/shopping-cart.png` |
| `installed` | `https://cdn.carbonmod.gg/content/installed.png` |
| `reload` | `https://cdn.carbonmod.gg/content/reload.png` |
| `update-pending` | `https://cdn.carbonmod.gg/content/update-pending.png` |
| `magnifying-glass` | `https://cdn.carbonmod.gg/content/magnifying-glass.png` |
| `filter` | `https://cdn.carbonmod.gg/content/filter.png` |
| `star` | `https://cdn.carbonmod.gg/content/star.png` |
| `glow` | `https://cdn.carbonmod.gg/content/glow.png` |
| `gear` | `https://cdn.carbonmod.gg/content/gear.png` |
| `sort` | `https://cdn.carbonmod.gg/content/sort.png` |
| `close` | `https://cdn.carbonmod.gg/content/close.png` |
| `fade` | `https://cdn.carbonmod.gg/content/fade.png` |
| `graph` | `https://cdn.carbonmod.gg/content/graph.png` |
| `maximize` | `https://cdn.carbonmod.gg/content/maximize.png` |
| `minimize` | `https://cdn.carbonmod.gg/content/minimize.png` |
| `folder` | `https://cdn.carbonmod.gg/content/folder.png` |
| `file` | `https://cdn.carbonmod.gg/content/file.png` |
| `translate` | `https://cdn.carbonmod.gg/content/translate.png` |
| `cf_hero` | `https://cdn.carbonmod.gg/content/cf_hero.png` |
| `umod_hero` | `https://cdn.carbonmod.gg/content/umod_hero.png` |
| `installed_hero` | `https://cdn.carbonmod.gg/content/installed_hero.png` |
| `hero_fade` | `https://cdn.carbonmod.gg/content/hero_fade.png` |
| `fade_flip` | `https://cdn.carbonmod.gg/content/fade_flip.png` |
| `empty_star` | `https://cdn.carbonmod.gg/content/empty_star.png` |
| `half_star` | `https://cdn.carbonmod.gg/content/half_star.png` |
| `full_star` | `https://cdn.carbonmod.gg/content/full_star.png` |
| `top_left` | `https://cdn.carbonmod.gg/content/top_left.png` |
| `default_profile` | `https://cdn.carbonmod.gg/content/default_profile.jpg` |
| `bsod` | `https://cdn.carbonmod.gg/content/bsod.png` |

::: info Carbon 3.0
The `umodlogo` and `umod_hero` defaults are removed. The list becomes public as `ImageDatabaseModule.DefaultImages`, so packages can add their own defaults. [Learn more](/devs/project/carbon-3-migration)
:::

## Full example

This plugin downloads two images, waits for them, then shows a logo and a QR code to a player.

```csharp
using System.Collections.Generic;
using Carbon.Base;
using Carbon.Modules;
using Oxide.Game.Rust.Cui;

namespace Carbon.Plugins;

[Info("WelcomeCard", "you", "1.0.0")]
[Description("Shows a logo and a QR code to the website.")]
public class WelcomeCard : CarbonPlugin
{
    private const string Panel = "welcomecard";
    private ImageDatabaseModule _images;
    private bool _ready;

    private void OnServerInitialized()
    {
        _images = BaseModule.GetModule<ImageDatabaseModule>();

        _images.Queue(results =>
        {
            _ready = true;
            Puts($"Loaded {results.Count} images.");
        }, new Dictionary<string, string>
        {
            ["welcomecard.logo"] = "https://example.com/logo.png",
            ["welcomecard.banner"] = "https://example.com/banner.png"
        });
    }

    [ChatCommand("welcome")]
    private void WelcomeCommand(BasePlayer player, string command, string[] args)
    {
        if (!_ready || !_images.HasImage("welcomecard.logo"))
        {
            player.ChatMessage("Images are still loading, try again in a moment.");
            return;
        }

        var qr = _images.GetQRCode("https://example.com");

        var ui = new CuiElementContainer();
        ui.Add(new CuiPanel
        {
            Image = { Color = "0 0 0 0.9" },
            RectTransform = { AnchorMin = "0.35 0.3", AnchorMax = "0.65 0.7" },
            CursorEnabled = true
        }, "Overlay", Panel);

        ui.Add(new CuiElement
        {
            Parent = Panel,
            Components =
            {
                new CuiRawImageComponent { Png = _images.GetImageString("welcomecard.logo") },
                new CuiRectTransformComponent { AnchorMin = "0.05 0.55", AnchorMax = "0.95 0.95" }
            }
        });

        ui.Add(new CuiElement
        {
            Parent = Panel,
            Components =
            {
                new CuiRawImageComponent { Png = qr.ToString() },
                new CuiRectTransformComponent { AnchorMin = "0.3 0.05", AnchorMax = "0.7 0.5" }
            }
        });

        ui.Add(new CuiButton
        {
            Button = { Close = Panel, Color = "0.6 0.2 0.2 0.9" },
            Text = { Text = "X", Align = UnityEngine.TextAnchor.MiddleCenter },
            RectTransform = { AnchorMin = "0.9 0.9", AnchorMax = "0.98 0.98" }
        }, Panel);

        CuiHelper.DestroyUi(player, Panel);
        CuiHelper.AddUi(player, ui);
    }

    private void Unload()
    {
        foreach (var player in BasePlayer.activePlayerList)
        {
            CuiHelper.DestroyUi(player, Panel);
        }
    }
}
```

::: tip
Carbon's `CUI` helper also accepts keys directly: `cui.CreateImage(container, parent, "welcomecard.logo", "1 1 1 1")` looks the key up in the Image Database for you. See [Lightweight UI](/devs/features/lightweight-ui) for Carbon's UI tools.
:::

## Related

- [Integrating modules](/devs/modules/integrating-modules)
- [Lightweight UI](/devs/features/lightweight-ui)
- [Image Database for server owners](/owners/modules/image-db-module)
