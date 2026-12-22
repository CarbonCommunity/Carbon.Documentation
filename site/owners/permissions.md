---
title: Give players permissions
description: Make a group, give it permissions and put players in it. Default groups, inheritance, wildcards and what to do when a permission does not exist.
---

# Give players permissions

A permission is a word like `kits.vip` that a plugin checks before it lets someone do something. You give it to a group or to a single player, with one line in the server console.

<For edition="vanilla">

::: warning Not in Carbon Vanilla
Groups, permissions and every command on this page belong to the Oxide package. On Vanilla, the commands of Carbon’s modules are for server owners, and each plugin decides itself who may use it. To hand out permissions, switch to [Carbon + Oxide](/owners/editions).
:::

</For>

## Put the commands together

<GrantBuilder />

<For edition="carbon">

Prefer to click? The admin panel has a **Permissions** tab. Type `/cp` in the chat.

</For>

## Find out what a permission is called

The plugin’s page lists them. Most start with the name of the plugin. Or ask the server:

```console
c.show perms
```

A permission exists while its plugin is loaded. If Carbon says `Couldn't grant permission - permission does not exist.`, the plugin isn’t running or the word has a typo.

## The three groups you already have

| Group | Who’s in it |
| --- | --- |
| `default` | everyone who joins |
| `moderator` | players you made a moderator with Rust’s `moderatorid` |
| `admin` | players you made an owner with Rust’s `ownerid` |

Carbon sorts players into them each time they join. So this lets every player on the server use a plugin:

```console
c.grant group default myplugin.use
```

Remove someone’s `ownerid` and they’re out of `admin` the next time they join. Putting a player into `admin` by hand doesn’t work for the same reason: they drop out again if they’re not an owner in Rust.

The group `admin` starts empty. Being an owner doesn’t give you every plugin permission. To give owners all of them:

```console
c.grant group admin *
```

## `*` means everything there is right now

`c.grant group vip kits.*` gives every permission that starts with `kits.` today. Carbon writes them down one by one. When you add a plugin or a plugin adds a permission later, run the line again.

Taking away works the same: `c.revoke group vip kits.*` or `c.revoke group vip *`.

## Let one group build on another

With VIP and VIP+, you don’t want to list everything twice. Make one the parent of the other, and it gets all the parent has:

```console
c.group add vip "VIP"
c.group add vipplus "VIP+"
c.group parent vipplus vip
```

`c.show group vipplus` lists only what the group has itself, not what comes from `vip`.

## Check why someone can or can’t

```console
c.show user 76561198000000000
c.show group vip
c.show perm kits.vip
```

The first shows the groups and permissions of a player, the second who’s in a group and what it may do, the third who has a permission.

## Clean up after old plugins

Permissions of a plugin you removed stay with their groups. They do nothing, and if you bring the plugin back everything is as before. To see them and throw them out:

```console
c.show orphans
c.cleanup orphans
```

::: warning
Load all your plugins first. One that’s merely unloaded counts as gone, and its permissions go too.
:::

## All commands

| Command | Does |
| --- | --- |
| `c.group add <group> [title] [rank]` | Makes a group |
| `c.group set <group> <title\|rank> <value>` | Changes its title or rank |
| `c.group parent <group> <parent>` | Lets it have everything the parent has |
| `c.group remove <group>` | Deletes it |
| `c.usergroup add <player> <group>` | Puts a player in |
| `c.usergroup remove <player> <group>` | Takes a player out |
| `c.usergroup addall <group>`, `removeall <group>` | The same for every player the server knows |
| `c.grant <user\|group> <name> <permission>` | Allows it |
| `c.revoke <user\|group> <name> <permission>` | Takes it back |
| `c.show groups`, `c.show perms` | Lists all |

Names with a space need quotes. A SteamID works even before the player has ever joined.

Everything is saved in `carbon/data`, in `carbon.users.data` and `carbon.groups.data`. The names of the three groups and whether players are sorted into them are in [Carbon settings](/owners/config).
