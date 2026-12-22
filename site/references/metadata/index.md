---
title: Metadata API
description: Carbon's hooks, commands, releases and Rust's items and prefabs as JSON files your own scripts can read.
---

# Metadata API

The lists on this site are also JSON files. Fetch them from a script, a bot or a web page. There is no key.

```js
const response = await fetch('https://api.carbonmod.gg/meta/carbon/hooks.json')
const categories = await response.json()

console.log(categories.Player.map((hook) => hook.FullName))
```

Any website may read them, the server allows all origins. It also asks browsers not to cache, so keep a copy if you need the data often. The files under `/meta/` are built by hand after bigger changes, so something from this week can be missing. The `Last-Modified` header says when each one was built.

Every example below is a real response, cut down to one entry.

## Carbon

### Hooks

`https://api.carbonmod.gg/meta/carbon/hooks.json` · 1.8 MB

An object with one list per category. The [hook list](/references/hooks/) shows the same data.

```json
{
  "Player": [
    {
      "Id": 3560982762,
      "Name": "OnPlayerDeath",
      "FullName": "OnPlayerDeath",
      "Category": "Player",
      "Parameters": [
        { "name": "basePlayer", "typeName": "BasePlayer", "optional": false, "byRef": false },
        { "name": "info", "typeName": "HitInfo", "optional": false, "byRef": false }
      ],
      "Flags": 0,
      "Descriptions": ["Called when a player is dead."],
      "CarbonCompatible": true,
      "OxideCompatible": true,
      "MethodSource": "public override void Die(HitInfo info = null)\n{ … }",
      "ParametersText": "BasePlayer basePlayer, HitInfo info",
      "TargetName": "BasePlayer",
      "MethodName": "Die",
      "AssemblyName": "Assembly-CSharp",
      "ReturnTypeName": "void",
      "ReturnBehavior": "Cancel"
    }
  ]
}
```

- `Name` and `Id` repeat when a hook is called from several places. `FullName` is unique.
- `typeName` is the .NET name, so `float` is `System.Single` and a nested class has a `+` in it. `ParametersText` has the C# version.
- `Descriptions` can be `null`. A machine wrote them, and some are wrong.
- `MethodSource` is the game's method with the hook in it, decompiled. It can be `null` or empty.

| `ReturnBehavior` | What returning a value does |
| --- | --- |
| `Discarded` | Nothing. |
| `Cancel` | Anything except `null` skips what the game was about to do. |
| `Override` | A `ReturnTypeName` value becomes the result, and the game's own code is skipped. |
| `Modify` | A `ReturnTypeName` value replaces the one the game uses. The game carries on. |
| `Unspecified` | Not known. |

`https://api.carbonmod.gg/meta/carbon/hooks_research.json` · 104 KB holds only the descriptions, as a list. It hasn't changed since September 2025.

```json
{
  "hook": "CanAdministerVending",
  "descriptions": ["Called to determine whether to administer vending.", "Return true to allow the action and false to block it."]
}
```

### Commands

`https://api.carbonmod.gg/meta/carbon/commands.json` · 21 KB

A list of the `c.` commands. `AuthLevel` is 2 for owners, 1 for moderators and -1 for everyone. The [command list](/references/commands/) has more: defaults, editions and the commands of modules.

```json
{
  "Name": "c.autogrant_admin_group",
  "Help": "Carbon should automatically grant (auth level 2) players the default admin group to them.",
  "AuthLevel": 2
}
```

### Gameplay variables

`https://api.carbonmod.gg/meta/carbon/convars.json` · 5 KB

A list of Carbon's [gameplay tweaks](/owners/gameplay). `ForceModded` means that using it marks the server as modded.

```json
{
  "Name": "c.vendingbuydurationmultiplier",
  "DisplayName": "Vending Buy Duration (*)",
  "Help": "The duration multiplier of transaction delay when buying from vending machines.",
  "ForceModded": true,
  "Protected": false
}
```

### Launch switches

`https://api.carbonmod.gg/meta/carbon/switches.json` · 2 KB

A list. `Help` can contain line breaks. Also on [Launch switches](/references/switches/).

```json
{
  "Name": "-carbon.carbonconfigdir",
  "Help": "Overrides the settings root directory where Carbon stores its configuration files"
}
```

### Release notes

`https://api.carbonmod.gg/meta/carbon/changelogs.json` · 213 KB

A list, newest version first. The [release notes](/references/release-notes/) are made from it.

```json
{
  "Date": "2026-12-03 17:33UTC+1",
  "Version": "2.0.268",
  "CommitUrl": "https://github.com/CarbonCommunity/Carbon/commit/9934c716e89eb64b2681ae3202df2e719c204cfc",
  "Changes": [
    {
      "Message": "Added the RobotoMono (Bold/Regular), Dripping and SuperChiby fonts, plus other missing fonts, to CUI and LUI",
      "Type": 0,
      "Authors": ["evs-ptr"]
    }
  ]
}
```

`Type` is 0 for added, 1 updated, 2 removed, 3 fixed and 4 for the rest. `Date` is typed by hand in several formats, so don't count on a date parser reading it. `Date`, `CommitUrl` and `Authors` can be missing.

### Current builds

`https://api.carbonmod.gg/releases/` · 2 KB

A list with one entry per download channel. `date` is in seconds since 1970. `protocol` is the Rust version the build is for, and `null` when it doesn't need the game.

```json
{
  "name": "production_build",
  "version": "2.0.273",
  "date_string": "19 12 2026 00:57:58",
  "date": 1797641878,
  "protocol": "2026.12.03.1",
  "prerelease": false
}
```

### Servers

`https://api.carbonmod.gg/serverlist/` · about 3 MB

Rust servers, the fullest first. `loc` is the country, `la` and `lo` are its position and `con` is the continent. `tags` can be `null`. The [server browser](/tools/server-browser/) uses this.

```json
{
  "Servers": [
    {
      "hostname": "EU | Helli's Aimtrain | Facechecks/1v1/Ranked/Hellis",
      "map": "Custom Map",
      "players": 2397,
      "maxplayers": 2450,
      "tags": "mp2450,cp2398,ptrak,qp0,$r1,v2638,^m,^d,EU,born1797919386,gmrust,cs0,ts22",
      "ip": "168.100.161.166",
      "port": 28015,
      "query_port": 27017,
      "loc": "GB",
      "lo": -0.1278,
      "la": 51.5074,
      "con": "EU"
    }
  ]
}
```

## Rust

To browse Rust's items, prefabs and commands, use [Rustlas](https://rustlas.com/public/items). For a new script, start with the [Rustlas API](https://rustlas.com/api/docs). The files here stay for scripts that already use them.

### Items

`https://api.carbonmod.gg/meta/rust/items.json` · 1.3 MB

A list. The `ItemMod_` fields are `null` unless the item has that part.

```json
{
  "Id": -2072273936,
  "DisplayName": "Bandage",
  "ShortName": "bandage",
  "Description": "Heal yourself or others with this bandage. Left-click heals you, right-click heals a target.",
  "Stack": 3,
  "Hidden": false,
  "Flags": 0,
  "Category": 6,
  "Rarity": 1,
  "RedirectOf": null,
  "SteamDlcItem": null,
  "SteamStoreItem": null,
  "ItemMods": ["ItemModEntity", "ItemBlueprint", "ItemModConsumable"],
  "ItemMod_Deployable": null,
  "ItemMod_Entity": {
    "ResourcePath": "assets/prefabs/weapons/bandage/bandage.entity.prefab",
    "ResourceID": 1383987667
  },
  "ItemMod_EntityReference": null,
  "ItemMod_Repair": null,
  "ItemMod_Burnable": null,
  "ItemMod_Compostable": null,
  "ItemMod_FoodSpoiling": null
}
```

### Blueprints

`https://api.carbonmod.gg/meta/rust/blueprints.json` · 1.9 MB

A list of what can be crafted. `Item` is a whole entry from `items.json`, shortened here.

```json
{
  "Ingredients": [{ "Item": { "Id": -858312878, "ShortName": "cloth" }, "Amount": 4 }],
  "Item": { "Id": -2072273936, "ShortName": "bandage" },
  "UserCraftable": true,
  "Rarity": 1,
  "Time": 5,
  "CraftAmount": 1,
  "ScrapRequired": 0,
  "ScrapFromRecycle": 0,
  "WorkbenchLevelRequired": 0,
  "RequireUnlockedItem": null,
  "NeedsSteamItem": false,
  "NeedsSteamDLC": false
}
```

### Entities and prefabs

`https://api.carbonmod.gg/meta/rust/entities.json` · 611 KB  
`https://api.carbonmod.gg/meta/rust/prefabs.json` · 1.7 MB

Two lists with the same fields. `Type` can be `null`.

```json
{
  "Type": null,
  "Path": "assets/prefabs/npc/autoturret/autoturret_deployed.prefab",
  "Name": "autoturret_deployed",
  "Components": ["AutoTurret", "Model", "DestroyOnGroundMissing", "GroundWatch", "EntityFlag_Toggle"],
  "ID": 3312510084
}
```

### Loot tables

`https://api.carbonmod.gg/meta/rust/loot-tables.json` · 212 KB

A list of containers. Each entry of `Items` has the fields of `items.json` plus `Amount` and `MaxAmount`, shortened here. `Items` can be `null`.

```json
{
  "Items": [{ "Amount": 1, "MaxAmount": 1, "Id": -24571537, "ShortName": "coconut" }],
  "SpawnSlotItems": [],
  "ScrapAmount": 0,
  "SpawnType": 0,
  "Type": "LootContainer",
  "Path": "assets/prefabs/food/coconut/coconut.tree.prefab",
  "Name": "coconut.tree",
  "Components": ["LootContainer"],
  "ID": 4281314580
}
```

### Rust commands

`https://api.carbonmod.gg/meta/rust/commands.json` · 174 KB

```json
{
  "Name": "basemission.profilenextmissionsvalidstateworkqueue",
  "Help": "Generate a performance capture containing the next run of updateMissionValidStateWorkQueue",
  "ServerUser": false,
  "Client": false,
  "Server": true
}
```

### Rust variables

`https://api.carbonmod.gg/meta/rust/convars.json` · 388 KB

`DefaultValue` can be a number, text, `true` or `false`, or an object. `Help` can be `null`.

```json
{
  "Name": "autoturret.scan_budget_ms",
  "Help": "How many milliseconds to spend on target scanning per frame",
  "Type": "float",
  "Saved": false,
  "ServerAdmin": true,
  "ServerUser": false,
  "Clientside": false,
  "Serverside": true,
  "DefaultValue": 0.5
}
```

### Old hook list

`https://api.carbonmod.gg/meta/rust/hooks.json` · 1.5 MB

An older copy of the hooks with different field names, from April 2025. Use [`meta/carbon/hooks.json`](#hooks) instead.

```json
{
  "Global": [
    {
      "name": "OnEntitySaved",
      "fullName": "OnEntitySaved",
      "category": "Global",
      "parameters": [
        { "name": "networkable", "optional": false, "typeName": "BaseNetworkable", "typeFriendly": "BaseNetworkable" },
        { "name": "info", "optional": false, "typeName": "BaseNetworkable.SaveInfo", "typeFriendly": "BaseNetworkable.SaveInfo" }
      ],
      "flags": 16,
      "descriptions": ["Called when an entity's data is saved to the server."],
      "carbonCompatible": true,
      "oxideCompatible": true,
      "methodSource": "private void ToStream(System.IO.Stream stream, BaseNetworkable.SaveInfo saveInfo)\r\n{ … }",
      "targetName": "BaseNetworkable",
      "methodName": "ToStream",
      "assemblyName": "Assembly-CSharp",
      "returnTypeName": "void"
    }
  ]
}
```
