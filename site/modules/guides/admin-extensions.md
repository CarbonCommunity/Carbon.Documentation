## Give your staff the commands

<For edition="carbon minimal">

Turn the module on, then grant each command to a group. This lets everyone in the `admin` group mute players:

```console
c.grant group admin adminextensions.mute
```

Being a server owner isn't enough. Owners need the permission too.

</For>
<For edition="vanilla">

Carbon Vanilla has no permissions to grant. Server owners can use every command once the module is on, other players can't.

</For>

## Use the commands

Players are found by name or Steam ID.

| Type | What happens |
| --- | --- |
| `/kick <player> [reason]` | Kicks the player |
| `/ban <player> [reason]` | Bans the player, without an end date |
| `/unban <player>` | Unbans a player who is awake or sleeping on the map |
| `/mute <player> [reason]` | Mutes the player. Again to unmute |
| `/mutelist` | Lists muted players |
| `/blind <player>` | Blacks out the player's screen. Again to undo |
| `/empower <player>` | Fills health, food and water |
| `/lock <player> <main\|wear\|belt\|all>` | Locks that part of the inventory |
| `/cpm <player> <message>` | Sends a private message |
| `/tpm` | Teleports you to the markers you place on the map. Again to stop |
| `/cadmin` | Switches the developer flag on yourself |

On Carbon Vanilla, `/tpm` doesn't teleport.

## Clean up player names

`NameFilter` acts on names with characters you don't allow. Use mode `2`, which renames the player. Mode `1` kicks everyone who doesn't have the bypass permission, even with a normal name.

On Carbon Vanilla, `NameFilter` has no effect.
