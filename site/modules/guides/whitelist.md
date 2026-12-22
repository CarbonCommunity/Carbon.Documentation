<For edition="carbon minimal">

## Let a player in

Turn the module on, then add each player to its group:

```console
c.usergroup add <steamid> whitelisted
```

The group exists once the module is on. Before that, Carbon answers `Group 'whitelisted' could not be found.` To take a player off the list, use `remove` in place of `add`.

Everybody else is refused with `Not whitelisted`. Server owners can always join.

## Let a whole group in

If you already have a group, like `vip`, grant it the permission:

```console
c.grant group vip whitelist.bypass
```

</For>
<For edition="vanilla">

## Don't rely on it here

On Carbon Vanilla everybody can join, whether the module is on or not. To keep people out, use Carbon + Oxide.

</For>
