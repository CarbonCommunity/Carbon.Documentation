---
title: Permissions
description: Let server owners decide who can use what, with one attribute or a few lines of code.
---

# Permissions

<For edition="carbon minimal">

One attribute locks a command until somebody is given the permission:

```cs
namespace Carbon.Plugins;

[Info("Medic", "You", "1.0.0")]
public class Medic : CarbonPlugin
{
	[ChatCommand("heal"), Permission("medic.use"), Cooldown(10_000)]
	private void HealCommand(BasePlayer player, string command, string[] args)
	{
		player.Heal(100f);
		player.ChatMessage("Patched up.");
	}
}
```

The server owner hands it out in the console:

```console
c.grant group default medic.use
c.grant user wolf medic.use
```

```console
Granted group 'default' permission 'medic.use'
Granted user 'wolf' permission 'medic.use'
```

The attribute registers the name for you. Several `[Permission]` on one command mean that one of them is enough.

::: tip Admins need it too
Being owner of the server gives you no permissions. To give admins everything your plugin has: `c.grant group admin medic.*`.
:::

## Check a permission in code

For anything that isn't a whole command, register the name once and ask when you need it:

```cs
namespace Carbon.Plugins;

[Info("Regrowth", "You", "1.0.0")]
public class Regrowth : CarbonPlugin
{
	private const string PermissionUse = "regrowth.use";
	private const string PermissionVip = "regrowth.vip";

	private void Init()
	{
		permission.RegisterPermission(PermissionUse, this);
		permission.RegisterPermission(PermissionVip, this);
	}

	private void OnPlayerRespawned(BasePlayer player)
	{
		if (permission.UserHasPermission(player.UserIDString, PermissionVip))
		{
			player.Heal(100f);
		}
		else if (permission.UserHasPermission(player.UserIDString, PermissionUse))
		{
			player.Heal(30f);
		}
	}
}
```

A name that isn't registered can't be granted. `c.grant` answers `Couldn't grant permission - permission does not exist.`

## Name them so they don't clash

`pluginname.what`, in lower case. Carbon turns names into lower case anyway. If another plugin already owns the name, yours isn't registered, and the console names the plugin that asked second:

```console
Trying to register permission 'medic.use' but already used by another plugin. (Requestee plugin 'Medic')
```

## Groups

A player has the permissions of every group they are in. Three groups exist from the start: `default` for everyone, `moderator`, and `admin`.

| In code | Does |
| --- | --- |
| `permission.UserHasGroup(id, "vip")` | Is the player in it |
| `permission.CreateGroup("vip", "VIP", 1)` | Makes it, with a title and a rank |
| `permission.AddUserGroup(id, "vip")` | Puts a player in |
| `permission.RemoveUserGroup(id, "vip")` | Takes a player out |
| `permission.GrantUserPermission(id, "medic.use", this)` | Gives one player a permission |
| `permission.RevokeUserPermission(id, "medic.use")` | Takes it back |

`id` is always the Steam ID as text: `player.UserIDString`.

`medic.*` gives the permissions that exist at that moment. One you add in a later version has to be granted again, so mention it in your release notes.

[Permissions for server owners](/owners/permissions) has the console side. All methods are in the [API](/api/oxide-core-libraries-permission).

</For>
<For edition="vanilla">

Carbon Vanilla has no permission system. `[Access]` takes its place, and lets only server owners through:

```cs
namespace Carbon.Plugins;

[Info("Medic", "You", "1.0.0")]
public class Medic : VanillaPlugin
{
	[ChatCommand("heal"), Access("medic.use"), Cooldown(10_000)]
	private void HealCommand(BasePlayer player, string command, string[] args)
	{
		player.Heal(100f);
		player.ChatMessage("Patched up.");
	}
}
```

The same file on Carbon + Oxide asks for a real permission called `medic.use`, which owners grant with `c.grant`. So write `[Access]` in a plugin for both.

## Check access in code

```cs
using Carbon.Components;

private const string AccessUse = "medic.use";

private void Init()
{
	AccessControl.Current.Register(AccessUse, this);
}

private bool CanUse(BasePlayer player)
{
	return AccessControl.Current.Allows(player.UserIDString, AccessUse);
}
```

## Decide yourself who gets what

`AccessControl.Current` can be replaced. This plugin reads names and Steam IDs from a dictionary, and could as well ask a database:

```cs
using System.Collections.Generic;
using Carbon.Components;

namespace Carbon.Plugins;

[Info("SimpleAccess", "You", "1.0.0")]
public class SimpleAccess : VanillaPlugin
{
	private AccessControl _previous;

	private class ListAccess : AccessControl
	{
		private readonly Dictionary<string, HashSet<string>> _allowed = new()
		{
			["medic.use"] = ["76561198000000000", "76561198000000001"]
		};

		public override bool Allows(string playerId, string access, bool adminByDefault = true)
		{
			return _allowed.TryGetValue(access, out HashSet<string> players) && players.Contains(playerId)
				|| base.Allows(playerId, access, adminByDefault);
		}
	}

	private void Init()
	{
		_previous = AccessControl.Current;
		AccessControl.Current = new ListAccess();
	}

	private void Unload()
	{
		AccessControl.Current = _previous;
	}
}
```

Every plugin that uses `[Access]` follows it from then on. For commands that only need a rank, `[AuthLevel(1)]` for moderators and `[AuthLevel(2)]` for owners is enough.

</For>
