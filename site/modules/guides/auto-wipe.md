## Plan your first wipe

Add an entry to `AvailableWipes` in the settings below. This one wipes every Thursday at 18:00 UTC, with a new random map of size 4000:

```json
{
  "WipeName": "Weekly",
  "Commands": ["restart 300"],
  "MapBrowserName": "",
  "MapUrl": "",
  "MapSize": 4000,
  "ServerSeed": 0,
  "Cron": "0 18 * * 4",
  "Temp": false,
  "Type (0=fullwipe 1=mapwipe)": 1
}
```

**The module never restarts your server.** It runs your `Commands` when the time comes and does the wipe on the next start. That is why `restart 300` is in there, which restarts after 5 minutes. Your [start script](/owners/install) has to start the server again by itself.

`Commands` can't be missing or `null`. Times are always in UTC. Check your list with `autowipe.wipes`.

## Wipe blueprints too

A full wipe doesn't remove blueprints by itself. List the files in `PostWipeDeletes` of `FullWipe`, with the name of your own server folder:

```json
"PostWipeDeletes": ["server/my_server/player.blueprints.*.db"]
```

Everything on that list is deleted for good after each full wipe. Read it twice.

## Use custom maps

Put the address of the map in `MapUrl`. To pick a random one each time, write `POOL` and fill `Maps`. With `POOL` and an empty list, the wipe fails.

To remove a map, edit the settings. `autowipe.deletemap` removes the wrong entry in this version.

## Tell players when the next wipe is

Set `WipeChatCommand` to `wipe` and players can type `/wipe`. Set it in the file, since a name set with `autowipe.wipechat` is gone after a restart.

You can also put `[WIPE_DAY]`, `[WIPE_MONTH]`, `[WIPE_YEAR]`, `[WIPE_HOUR]` and `[WIPE_MINUTE]` in `server.hostname` and `server.description`. They show the last wipe, in UTC. On Carbon Vanilla they only update when the server starts.
