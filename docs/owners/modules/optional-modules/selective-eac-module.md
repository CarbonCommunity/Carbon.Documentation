---
title: Selective EAC Module
description: Let chosen players join your server without Easy Anti-Cheat checks, using a permission or a group.
---

# Selective EAC Module

Selective EAC lets chosen players join without Easy Anti-Cheat (EAC). Everyone else still goes through EAC as normal.

It is off by default. Use it for test servers, developers running custom or modified clients, or trusted staff tools.

![Selective EAC Module](/misc/selectiveeac_a.webp){width=1640px height=502px}

::: danger Only for trusted players
Players who bypass EAC are not checked for cheats. Only give access to people you fully trust.
:::

## Quick start

1. In the server console, run `c.setmodule SelectiveEAC 1`.
2. Give a player access, by permission or by group:

```bash
c.grant user 76561198000000000 selectiveeac.use
c.usergroup add 76561198000000000 selectiveeac
```

The player can now connect without EAC.

## What it does

When a player with access connects, the module:

- skips the EAC authentication for that player, and
- uses network encryption level `1` for that player, instead of your `server.encryption` value.

Players without access are not affected.

## Enable and configure

| What | How |
| --- | --- |
| Turn on | `c.setmodule SelectiveEAC 1` |
| Turn off | `c.setmodule SelectiveEAC 0` |
| Config file | `carbon/modules/SelectiveEAC/config.json` |
| Reload config | `c.loadmodule SelectiveEAC` |

You can also turn the module on and edit it from the **Modules** tab of the [Admin Module](/owners/modules/admin-module).

## Config keys

| Key | Default | What it does |
| --- | --- | --- |
| `UsePermission` | `selectiveeac.use` | Players with this permission bypass EAC. |
| `UseGroup` | `selectiveeac` | Players in this group bypass EAC. The group is created for you. |

```json
{
  "Enabled": true,
  "Config": {
    "UsePermission": "selectiveeac.use",
    "UseGroup": "selectiveeac"
  }
}
```

## Permissions

| Permission | What it does |
| --- | --- |
| `selectiveeac.use` | Lets the player join without EAC. |

The module has no commands.

::: info Carbon 3.0
Permission checks go through Carbon's access control. With the Oxide package installed, `c.grant` and `c.usergroup` work as above. Without it, only server owners (`ownerid`) skip EAC. [Learn more](/owners/carbon-3)
:::

## Related

- [What are modules?](/owners/modules/what-are-modules)
- [Whitelist Module](/owners/modules/optional-modules/whitelist-module)
- [Permissions for developers](/devs/features/permissions)
