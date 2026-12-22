## Open the panel

Type `/cp` in the chat, or `cp` in the F1 console. You have to be a server owner, which is auth level 2. If you aren't yet, run this in the server console and reconnect:

```console
ownerid <steamid>
server.writecfg
```

What each tab does is in [Use the admin panel](/owners/admin-panel).

## Let somebody else in

A permission alone doesn't open the panel. The player's auth level has to be between `MinimumAuthLevel` and `MaximumAuthLevel`, and everyone in that range can do everything in the panel. To let moderators in, set `MinimumAuthLevel` to `1` below.

Keep it above `0`. At `0`, every player on your server gets the full panel.

The permissions matter when a plugin lets a player in through the hook `CanAccessAdminModule`. That player then only gets what you grant.

## Add your own buttons

`QuickActions` puts buttons on the Carbon tab that run console commands. Separate several commands with `|`. Turn on `ConfirmDialog` for anything you don't want to press by accident.
