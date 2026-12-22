## Let an admin choose a file

This opens Carbon's config folder and shows only `.json` files:

```cs
using Carbon.Base;
using Carbon.Modules;
using Carbon.Core;

private void ChooseConfig(BasePlayer player)
{
    var folder = Defines.GetConfigsFolder();
    BaseModule.GetModule<FileModule>().Open(player, "Choose a config", folder, folder, "json",
        onConfirm: (user, browser) => user.ChatMessage($"You chose {browser.SelectedFile}"));
}
```

## Open it for admins only

Whoever has the browser open can delete files on your server's disk with it. The fourth argument keeps people in a folder, but it isn't a safe limit: it only checks that the path contains that text. Check the player before you call `Open`.
