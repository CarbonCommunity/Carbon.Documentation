## Use your own image

Queue it when your plugin loads, under a name you choose. Use that name when you draw your UI:

```cs
using Carbon.Base;
using Carbon.Modules;

private ImageDatabaseModule images;

private void OnServerInitialized()
{
    images = BaseModule.GetModule<ImageDatabaseModule>();
    images.Queue("myplugin.logo", "https://example.com/logo.png");
}
```

`images.GetImageString("myplugin.logo")` gives you the value for the `png` field of a UI image. In [LUI](/devs/lui), `CreateImageFromDb` takes the name itself.

An image that is already stored isn't downloaded again. The database is emptied after a map wipe, so queue your images on every load, not once.

## If an image doesn't show

- It may still be downloading. `images.HasImage("myplugin.logo")` tells you when it is there.
- Images have to be smaller than 4 MB.
- To download it again, pass `true` first: `images.Queue(true, "myplugin.logo", url)`.

## Make a QR code

```cs
using Carbon.Base;
using Carbon.Modules;

uint id = BaseModule.GetModule<ImageDatabaseModule>().GetQRCode("https://carbonmod.gg");
```
