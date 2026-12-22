## Make yourself invisible

<For edition="carbon minimal">

Grant yourself the permission first. Being a server owner isn't enough:

```console
c.grant user <steamid> vanish.allow
```

</For>
<For edition="vanilla">

On Carbon Vanilla you have to be a server owner. There is no permission to grant.

</For>

Type `/vanish` in the chat, or `vanish` in the F1 console. The same command brings you back. Other players can't see you while you are vanished, and NPCs ignore you.

If you are an admin or moderator, noclip turns on with it. It stays on when you come back, unless you set `ToggleNoclipOnUnvanish`.

## Open locked things

Grant `vanish.unlock`. It only works while you are vanished.

## Keep somebody vanished

Players with `vanish.permanent` are vanished whenever they wake up, and can't turn it off. Don't give it to a group you are in by accident.

## Stop vanished admins from doing damage

Set `CanDamageWhenVanished` to `false`. They can still damage what they own themselves.

On Carbon Vanilla, unlocking, the damage setting and permanent vanish don't work, and Bradley still sees you.
