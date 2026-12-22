---
title: Permissions
description: Register permissions in your plugin, check them, and manage users and groups from code.
---

# Permissions

Permissions decide which players can use which parts of your plugin. This page is for plugin developers who want to register permissions, check them, and manage groups from code.

Carbon uses the same `permission` API as Oxide, so existing Oxide plugins work without changes.

## Quick start

Register your permissions once, then check them wherever you need to.

```csharp
namespace Carbon.Plugins;

[Info("MyPlugin", "You", "1.0.0")]
public class MyPlugin : CarbonPlugin
{
    private const string PermUse = "myplugin.use";
    private const string PermAdmin = "myplugin.admin";

    private void Init()
    {
        permission.RegisterPermission(PermUse, this);
        permission.RegisterPermission(PermAdmin, this);
    }

    [ChatCommand("heal")]
    private void HealCommand(BasePlayer player, string command, string[] args)
    {
        if (!permission.UserHasPermission(player.UserIDString, PermUse))
        {
            player.ChatMessage("You don't have permission to use this.");
            return;
        }

        player.Heal(100f);
    }
}
```

Server owners then grant it with a console command:

```bash
c.grant user 76561198000000000 myplugin.use
c.grant group default myplugin.use
```

## Registering permissions

Call `RegisterPermission` in `Init()` or `OnServerInitialized()`. Pass `this` as the owner.

- Names are stored in lowercase. `MyPlugin.Use` becomes `myplugin.use`.
- Start every name with your plugin name (`myplugin.`) so it can't clash with other plugins.
- If another plugin already registered the same name, Carbon logs a warning and skips it.
- Carbon removes your permissions from the registry when your plugin unloads. Grants already given to users and groups stay saved.

```csharp
permission.RegisterPermission("myplugin.vip", this);

var exists = permission.PermissionExists("myplugin.vip", this); // true
```

## Checking permissions

| Method | Returns | What it does |
| --- | --- | --- |
| `UserHasPermission(id, perm)` | `bool` | True if the user has the permission directly or through any of their groups (including parent groups). |
| `GroupHasPermission(group, perm)` | `bool` | True if the group or one of its parents has the permission. |
| `UserHasGroup(id, group)` | `bool` | True if the user is in the group. |
| `GetUserPermissions(id)` | `string[]` | All permissions of the user, including ones from groups. |
| `GetUserGroups(id)` | `string[]` | All groups the user is in. |
| `GetPermissionUsers(perm)` | `string[]` | Users that have the permission granted directly, as `"id(name)"`. |
| `GetPermissionGroups(perm)` | `string[]` | Groups that have the permission granted directly. |
| `GetPermissions()` | `string[]` | Every registered permission. |

`id` is the player's Steam ID as a string. Use `player.UserIDString`.

::: tip
The server console (`server_console`) always passes `UserHasPermission`.
:::

## Granting and revoking

```csharp
// Users
permission.GrantUserPermission(player.UserIDString, "myplugin.use", this);
permission.RevokeUserPermission(player.UserIDString, "myplugin.use");

// Groups
permission.GrantGroupPermission("vip", "myplugin.use", this);
permission.RevokeGroupPermission("vip", "myplugin.use");
```

All four return `true` when something changed.

- A grant fails if the permission isn't registered by the plugin you pass as owner (or by any plugin, when you pass `null`).
- A name ending in `*` grants or revokes every matching permission, for example `myplugin.*`. The wildcard is expanded when you grant, so permissions registered later aren't included.

## Groups

```csharp
// Create a group: name, display title, rank
if (permission.CreateGroup("vip", "VIP", 0))
{
    Puts("Created the vip group.");
}

// Add or remove a player
permission.AddUserGroup(player.UserIDString, "vip");
permission.RemoveUserGroup(player.UserIDString, "vip");

// Delete a group
permission.RemoveGroup("vip");
```

| Method | Returns | What it does |
| --- | --- | --- |
| `GroupExists(group)` | `bool` | True if the group exists. |
| `GetGroups()` | `string[]` | All group names. |
| `GetUsersInGroup(group)` | `string[]` | Users in the group, as `"id (name)"`. |
| `GetGroupPermissions(group, parents)` | `string[]` | The group's permissions. Pass `true` to include permissions from parent groups. |
| `GetGroupTitle(group)` / `SetGroupTitle(group, title)` | `string` / `bool` | Read or change the display title. |
| `GetGroupRank(group)` / `SetGroupRank(group, rank)` | `int` / `bool` | Read or change the rank. |
| `GetGroupParent(group)` / `SetGroupParent(group, parent)` | `string` / `bool` | Read or change the parent. A group inherits all permissions of its parent. Circular parents are refused. |

`CreateGroup` returns `false` if the group already exists. `RemoveGroup` returns `false` if it doesn't.

## Default groups

Carbon creates three groups and puts players in them automatically. Owners change this in the `Permissions` section of `carbon/config.json`.

| Config key | Default | What it does |
| --- | --- | --- |
| `PlayerDefaultGroup` | `default` | Group for every player. |
| `AdminDefaultGroup` | `admin` | Group for players with auth level 2. |
| `ModeratorDefaultGroup` | `moderator` | Group for players with auth level 1. |
| `AutoGrantPlayerGroup` | `true` | Add new players to the player group. |
| `AutoGrantAdminGroup` | `true` | Add auth level 2 players to the admin group. |
| `AutoGrantModeratorGroup` | `true` | Add auth level 1 players to the moderator group. |

The same settings exist as convars: `c.default_player_group`, `c.default_admin_group`, `c.default_mod_group`, `c.autogrant_player_group`, `c.autogrant_admin_group`, `c.autogrant_mod_group`.

## Storage modes

Carbon can store permissions in three ways. The mode is the `PermissionSerialization` key in the `Permissions` section of `carbon/config.json`.

| Value | Mode | Where data lives |
| --- | --- | --- |
| `0` (default) | Protobuf | `oxide.users.data` and `oxide.groups.data` in the data folder. Everything is loaded into memory and saved on every server save. |
| `1` | SQL | A SQLite database at `carbon.perms.db` in the server identity folder. Saved as it changes, not on server save. |
| `-1` | Storeless | Nothing is saved. Data is lost on restart. Useful for tests. |

Your plugin code is the same in every mode.

### Switching to SQL

Run this in the server console. It copies all groups, users and grants into the database and switches the mode. No restart or plugin reload is needed.

```bash
c.migrate_perms_sql
```

To go back, run `c.migrate_perms_proto`.

- If `carbon.perms.db` already exists, it is renamed to `carbon.perms.db.old` first.
- Use the `-carbon.sqlpermsdb <path>` launch switch to put the database somewhere else.
- `SqlPermissionUserPreload` (default `true`) loads all users from the database at startup.

::: info Carbon 3.0
Permissions move to the Oxide package. Carbon Vanilla plugins don't have `permission`; use `AccessControl.Current` or your own system. Protobuf data files are renamed to `carbon.users.data` and `carbon.groups.data`, and the old `oxide.*` files are imported once. [Learn more](/devs/project/carbon-3-migration)
:::

## Permission hooks

Carbon calls these hooks when permission data changes. Look them up in the [Hooks reference](/references/hooks/).

| Hook | Called when |
| --- | --- |
| `OnPermissionRegistered` | A plugin registers a permission. |
| `OnPermissionsUnregistered` | A plugin's permissions are removed (usually on unload). |
| `OnUserPermissionGranted` / `OnUserPermissionRevoked` | A user gains or loses a permission. |
| `OnGroupPermissionGranted` / `OnGroupPermissionRevoked` | A group gains or loses a permission. |
| `OnUserGroupAdded` / `OnUserGroupRemoved` | A user joins or leaves a group. |
| `OnGroupCreated` / `OnGroupDeleted` | A group is created or deleted. |
| `OnGroupTitleSet` / `OnGroupRankSet` / `OnGroupParentSet` | A group's title, rank or parent changes. |
| `OnUserNameUpdated` | A user's stored name changes. |

## Console commands

Owners manage permissions with these commands (auth level 2). Run `c.grant`, `c.revoke`, `c.show`, `c.group`, `c.usergroup` or `c.cleanup` without arguments to see the syntax. The two migrate commands run straight away.

| Command | What it does |
| --- | --- |
| `c.grant` | Grant permissions to a user or group. |
| `c.revoke` | Revoke permissions from a user or group. |
| `c.show` | Show a user's or group's permissions, groups and members. |
| `c.group` | Add or remove a group. |
| `c.usergroup` | Add or remove a player from a group. |
| `c.cleanup` | Remove grants whose plugin is no longer registered. |
| `c.migrate_perms_sql` / `c.migrate_perms_proto` | Switch the storage mode. |

See the [Commands reference](/references/commands/) for the full list.

## Related

- [Commands](/devs/features/commands)
- [Admin module](/owners/modules/admin-module) (has a Permissions tab)
- [Configuring Carbon](/owners/configuring-carbon)
