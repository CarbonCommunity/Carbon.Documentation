---
title: Map zones
description: Find out which zone of the map a player is in, react when they enter or leave, and add zones from your plugin.
---

# Map zones

Zones are areas of the map with rules, such as no building or no PvP. Map makers [draw them in the Map Editor](/owners/custom-maps#give-an-area-its-own-rules), and Carbon enforces them. Your plugin can react to them, let players off a rule, and add its own.

## Know when a player enters or leaves

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("ZoneLog", "You", "1.0.0")]
public class ZoneLog : CarbonPlugin
{
	private void OnMapZoneEnter(BasePlayer player, MapZone zone)
	{
		Puts($"{player.displayName} entered {zone.Name}");
	}

	private void OnMapZoneLeave(BasePlayer player, MapZone zone)
	{
		Puts($"{player.displayName} left {zone.Name}");
	}
}
```

Carbon checks every connected player twice a second, so the hooks can come up to half a second late. Dying in a zone counts as leaving it.

## Let a player off a rule

Return anything but `null` from `CanIgnoreMapZone`. Here, players with a permission can build where nobody else can:

```cs
using Carbon.Components;

namespace Carbon.Plugins;

[Info("ZoneBuilders", "You", "1.0.0")]
public class ZoneBuilders : CarbonPlugin
{
	private const string Permission = "zonebuilders.use";

	private void Init()
	{
		permission.RegisterPermission(Permission, this);
	}

	private object CanIgnoreMapZone(BasePlayer player, MapZone zone, MapZoneRules rule)
	{
		return rule == MapZoneRules.NoBuild && permission.UserHasPermission(player.UserIDString, Permission) ? true : null;
	}
}
```

Carbon asks for `NoBuild`, `NoPvp`, `NoRaid`, `NoSleeperLoot` and `NoVehicles`. For `NoPvp` and `NoRaid`, the player is the attacker. `NoDecay` and `SafeZone` hold for everyone.

## Ask what is at a place

| Call | What you get |
| --- | --- |
| `MapZones.All` | Every zone |
| `MapZones.Find("Market")` | The zone with that name, or `null` |
| `MapZones.GetAt(position)` | One of the zones at a place, or `null` |
| `MapZones.GetAt(position, MapZoneRules.NoPvp)` | One of the zones at a place with that rule, or `null` |
| `MapZones.GetAt(position, list)` | Adds all zones at a place to your list |
| `MapZones.GetOf(player, list)` | Adds the zones a player was in at the last check to your list |
| `MapZones.GetPlayers(zone, list)` | Adds the players in a zone to your list |
| `MapZones.IsStopped(player, position, MapZoneRules.NoBuild)` | Whether a zone keeps this player from doing something there. Asks `CanIgnoreMapZone` too. |

These only look at the zones near the place, so you can call them often.

## Add a zone

A zone from a plugin has the same settings as one from the editor. This one keeps players from hurting each other within 50 meters of whoever types `/arena`:

```cs
using Carbon.Components;
using UnityEngine;

namespace Carbon.Plugins;

[Info("PeaceBubble", "You", "1.0.0")]
public class PeaceBubble : CarbonPlugin
{
	private MapZone _zone;

	[ChatCommand("arena"), AuthLevel(2)]
	private void Arena(BasePlayer player, string command, string[] args)
	{
		Unload();

		_zone = new MapZone
		{
			Name = "Peace bubble",
			Shape = MapZoneShape.Sphere,
			Position = player.transform.position,
			Radius = 50f,
			Rules = MapZoneRules.NoPvp | MapZoneRules.NoRaid,
			Marker = MapZoneMarker.Area,
			Color = Color.cyan,
			EnterMessage = "Nobody can hurt you in here.",
			HasStatus = true
		};

		MapZones.Add(_zone);
	}

	private void Unload()
	{
		if (_zone != null)
		{
			MapZones.Remove(_zone);
			_zone = null;
		}
	}
}
```

Call `MapZones.Refresh()` after you change the place, the size or the rules of a zone that's already there.

::: warning Remove your zones in Unload
They don't belong to your plugin. A zone you leave behind keeps its rules until the server restarts.
:::
