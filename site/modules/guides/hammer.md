## Show the panel

You need creative mode, and a hammer or a tool gun in your hand. Turn on creative mode for yourself in the server console:

```console
creative.togglecreativemodeuser <name> 1
```

Look at something you built. The panel shows what it is and lets you repair or destroy it.

## Move and switch things

| Press | What happens |
| --- | --- |
| Right mouse button | Picks up the entity. Again to place it |
| `R` while moving | Turns it by 90 degrees |
| Sprint while moving | Stops it from snapping |
| Middle mouse button | Turns it on or off, or opens and closes it |
| Sprint and middle mouse button | Locks or unlocks it |
| Hit with the hammer | Repairs the whole building. In Destruction Mode it destroys what you hit |

Building blocks and things with wires or pipes attached can't be moved. On Carbon Vanilla the panel shows, but moving, switching and repairing don't work.

## Change it for yourself

Type `hammer` in the F1 console to see your own options. This one shows the panel without a hammer in your hand:

```console
hammer hammerbypass true
```

If the panel ends up in a bad place, use `hammer resetui`.

## Be careful with creative mode

Every player in creative mode with a hammer gets the panel, including its destroy buttons. `MinimumAuthLevel` only covers moving things, hitting them with the hammer and the `hammer` command. Give creative mode to people you trust.
