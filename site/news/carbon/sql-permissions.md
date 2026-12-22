---
layout: landing
title: SQLite Permissions & More
description: Permissions can live in a database that only loads the players who are there. Plus chat commands for admins.
date: 2025-08-07
author: Raul
cover: /news/sql-perms.webp
scene: sql-header
tags: [carbon, permissions, sql, server owners]
---

<NewsPost>
<NewsSection>

The permission file remembers everyone who ever joined, also the ones who stayed for two seconds six years ago. All of them sit in memory and are written again with every save. You can now move them to a database that only loads who is needed.

![The permission tables in a database viewer](/news/sql-1-showcase.webp){width=1600 height=670}

2 MB of `oxide.users.data` is about 50,000 players. Some servers have 50 MB of it, most of it people who never came back.

</NewsSection>
<NewsSection scene="silencer">

## Move to the database

```console
c.migrate_perms_sql
```

This creates `carbon.perms.db`, copies your groups, players and their permissions into it, and switches over. No restart, no plugin reloads. After that, a server save no longer has to write permissions.

While the server runs, the file is locked. Stop the server to open it in another program.

</NewsSection>
<NewsSection>

## Move back

```console
c.migrate_perms_proto
```

It copies everything from the database into the old kind of file. More on both in [Give players permissions](/owners/permissions).

</NewsSection>
<NewsSection scene="raid">

## Admin panel actions as chat commands

The new [Admin Extensions](/modules/admin-extensions) module, by Bubbafett, puts actions from the admin panel into chat commands. Each one has its own permission.

| Command | Does |
| --- | --- |
| `/blind Bob` | Blacks out his screen |
| `/empower Bob` | Fills his health, food and water |
| `/cpm Bob hello` | Sends him a private message |
| `/lock Bob belt` | Locks a part of his inventory: `main`, `belt`, `wear` or `all` |
| `/tpm` | Teleports you to every marker you put on the map, until you type it again |

Kicking, banning and muting moved here from the Moderation Tools module, which is gone.

Plugins can react to these actions with new hooks such as `OnCarbonBlinded` and `OnCarbonLockPlayerContainer`. You find them in the [hook list](/references/hooks/).

</NewsSection>
<NewsSection scene="jungle">

## Install your own build of Carbon

If you build Carbon yourself, put the address of the archive in `RedirectUri` in `carbon/config.json`. The server then installs that one on every start instead of ours.

```json
"SelfUpdating": {
	"Enabled": true,
	"HookUpdates": true,
	"RedirectUri": "https://my.endpoint/carbon.tar.gz"
}
```

</NewsSection>
<NewsSection scene="knife">

## Extensions and modules need a restart

They used to reload while the server ran. .NET can't unload a library cleanly, so when one depended on another the old one stayed around and strange things happened. From now on both load when the server starts.

</NewsSection>
<NewsSection scene="impact">

## Fixed

The profiler no longer crashes with `Out of Memory` on some Ubuntu versions.

The full list of changes is in the [release notes](/references/release-notes/) of 2.0.202 and 2.0.203.

</NewsSection>
</NewsPost>
