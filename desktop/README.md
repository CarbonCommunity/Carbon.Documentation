# Carbon Suite for Windows

All [tools of the site](https://carbonmod.gg/tools/) as one app, with a start page. They have the same code as on the site: `page/` puts what is in `app/tools` on pages of their own, and `src/` is the Electron app around them.

It was the Map Editor app once, which had a folder of its own in AppData. A release of Carbon Suite takes the maps and settings from there the first time it opens (`src/old-data.ts`).

## Windows and tools

Each tool has one window (`src/windows.ts`), at the same address as on the site. A link to a tool brings up its window, and every other link opens the site in the user's browser. To add a tool, put it in `ToolId` (`app/tools/map-editor/model/desktop.ts`), `src/windows.ts` and `page/tool.ts`, and have its page tell what can't be interrupted (`tellWork`, `onKeep`).

A tool must not import anything that reaches `app/lib/page.ts`, as that needs Nuxt.

## Connecting to servers

Unlike a browser, the app may open unencrypted connections (`ws://`), so the Control Panel gets to servers directly without the relay or a certificate.

Game servers only take answers from Steam that were made for the site's address. So the app asks Steam in a window of its own, and takes the answer when Steam sends that window to the site (`confirm` in `src/steam.ts`). That window has a session of its own, which is gone when the app closes.

```bash
npm install                 # in the root of the repository, for the editor
cd desktop && npm install   # for the app
npm start                   # builds it and opens it, F12 for the developer tools
npm run check               # types
npm run pack                # release/Carbon-Suite.zip, and the same in release/win-unpacked
```

`start.cmd` and `pack.cmd` do the same with a double click. Apps built like this have no version and never update themselves.

## Releases

Every push to `main` that changes `app/tools` or `desktop` releases a new version, with the last number one higher (`.github/workflows/suite.yml`). Of pushes that come while one is made, only the newest is released, with everything in it. Changes to other code the tools use, like `app/lib`, come along with the next one.

For a bigger version, or to release anyway, open Actions, Carbon Suite, "Run workflow" on GitHub. It can also only build the app, to try it.

What is new comes from the commits since the last version that start with `Carbon Suite:`, `Rust files:` or the name of a tool, like `Map Editor:`. People read these in the app and on the releases page, so write them for them.

- The app reads the release GitHub calls "Latest". A release of anything else in this repository must not be marked as that, or the apps find no update.
- `Carbon-Suite.zip` and `latest.json`, which `portable.mjs` writes, have to stay in each release.
- `latest-portable.json` is for the Map Editor app that was there before. It finds its last version with it, `map-editor-v1.14.0`, which only tells people to get Carbon Suite. It comes from `last-map-editor.json`, and that release has to stay.
- The tags look like `suite-v1.2.3`, with three numbers. The version is only in the tag.
- The app isn't signed, so Windows warns about it when it is opened for the first time after the download.

## Updates

Nobody has to update. The app looks at the newest release when it starts, every four hours, and when the internet comes back. When there is a newer one, the bar at the top says so. The card behind that (`page/UpdateNotice.vue`) has what is new, the button to update and the switch for automatic updates, which is off at first.

- **By hand**, "Update" downloads the new version. After that people restart the app when they like, or have it with the next start.
- **Automatically**, new versions are downloaded by themselves and nothing is said about it while somebody works.
- Either way a downloaded version is put in place when the app closes. While nothing is open, the app restarts for it after 15 seconds, which "Later" stops.
- Before a restart every window keeps its newest changes (`src/updates.ts`), and the same windows open again.
- If a version couldn't be put in place, the app doesn't try again by itself, and offers the download.

The app updates in its own folder (`src/portable.ts`, `src/swap.ts`): the new version is downloaded, checked and unpacked into `.update` beside the app. After the app closed, the new version renames its files into place, and undoes that if one of them can't be moved. Other files in the folder stay.

## Without internet

Rust's items come with the app and are replaced by the newest list when there is internet. Everything else is in the app or in the user's own Rust folder. Without that folder, items have a name but no picture.

## Opening maps

A `.map` file opens in the app when people pick it under "Open with", or drop the file on its icon. Files the user opened are also in the app's list in the taskbar.

The page never gets a path. `src/maps.ts` gives it a number for each of these files, and `app://editor/files/<number>` reads and writes only those. A file picked in the page itself goes through the browser's own file handles, which are faster than this.

## Steam

"Sign in with Steam" opens the user's own browser. Steam sends it back to an address on this computer, `http://127.0.0.1:<port>`, where `src/steam.ts` listens until the answer is there. It asks Steam whether the answer is real. The app also reads the name from the public profile by itself, as Steam often turns down the relay that does it for the site.

## Skins

The page asks `app://editor/skins/<skin ID>/<file>` for a skin. `src/skins.ts` finds Steam in the registry and looks through all of its library folders, then through the skins the app downloaded itself. It only gives out files of skins.

A `POST` to `app://editor/workshop/skins/<skin ID>` downloads a skin. `src/steamcmd.ts` does that with SteamCMD, signed in as nobody, which it gets from Valve the first time and keeps in `steamcmd` in the app's folder in AppData. The skins stay in there too. The page only downloads by itself once somebody pressed the button for the first one.

`app://editor/workshop/list` has the skins on Steam's Workshop. Steam's API for that needs a key, so `src/workshop.ts` reads the data out of the Workshop's web page. When Steam changes that page, the window with the skins says it can't read the list. Downloading by ID still works then.

## Testing a map in the game

`server-mod/` is a Harmony mod for a Rust server on Ferrite. It puts another map on the running server while the players stay connected: they see the loading screen, and are back on the new map about half a minute later. Restarting the server instead takes longer and sends everybody to the main menu.

In the editor that is "Test in game" (`page` side: `ui/TestPanel.vue` and `ui/use-map-test.ts`). `src/map-test.ts` runs the test, `src/rust-server.ts` the server:

- The server comes from Steam with SteamCMD, about 9 GB for each branch, into `rust-server` beside the app or a folder somebody picks (`src/server-home.ts`). Updates leave it alone. If the app can't write there, and in builds that aren't released, it is in the app's folder in AppData. That is where all of them used to be, and they move over when the app starts. `build.mjs` puts the mod into the app if it was built. The release workflow builds it with the DLLs of the `new-engine` server, which it gets from Steam, and stops if that fails.
- Carbon is always on it, from its Ferrite build for that branch (`edge_ferrite_build`, `release_ferrite_build`, `staging_ferrite_build`). It does what the editor puts on a map for it: wires, loot, NPCs, zones. The app looks for newer versions of both when the last look is six hours ago.
- The server only listens on this computer, and everybody on it is an admin. The app shows the `connect` command to paste into Rust. It never starts Rust itself.
- When the test is stopped or the app closes, players are kicked with a word about it before the server ends.

```bash
dotnet build server-mod -c Release -p:Rust=C:\server\bin   # .NET 11 and the DLLs of a Ferrite server
```

`server-mod/bin/Release/MapTest.dll` goes into `HarmonyMods` in the server's folder. It works with and without Carbon, and was made for a server that only runs on the user's own computer.

The app starts the server with `-noconsole` and talks with it through its input and output, one line of JSON at a time (`Talk.cs`):

```
{"url":"http://127.0.0.1:29581/2/my-map.map","file":"C:\\maps\\my-map.map","at":[120,15,-40]}
@map {"state":"changed","url":"http://127.0.0.1:29581/2/my-map.map","seconds":15.6,"memory":4582}
```

- `url` has to be a new one for every version of the map. The server and the game keep what they downloaded from an old one. A number in front of the name is enough.
- `file` is the same map on this computer. The mod reads it first, and leaves the old map in place if it can't.
- `at` is where the players go. Without it they stay where they were. If that is under water or outside of the map, they get a spawn point.
- Without `url` the players only go to `at`. `{"end":true}` kicks them, and the app ends the server after `ended`.
- `started`, `changing` and `changed` say how far the server is, `refused` that a map can't be used. After `broken` the server closes itself and has to be started again.
- Each change leaves 100 to 200 MB behind in the server. `memory` says in MB what it takes, so the app can start it again when that gets too much.

`CarbonMap.cs` has Carbon forget the old map and set up the new one, as Carbon only does that when a server starts. It finds `WorldExtras` and `MapZones` by name, so look there if Carbon changes those.

`OldWorld.cs` has what Rust would still use or keep of the old map. If a new version of Rust crashes in a second change, look there first: something new probably reads a map that is gone.

## Making maps with Rust

"Made by: Rust" on the start screen and the branches in "Compare two maps" use the generator of the same server (`src/map-maker.ts`, page side: `model/rust-maker.ts`). It runs with an identity and a port of its own, makes one map, and ends. It can't run while a map is tested.

- `POST /make/map?branch&size&seed` has the plan as files: `plan.json` (`generate/plan.ts`, `MapPlan.cs`), and the land of the editor and of own monuments. The answer is the map. `GET /make/report` has the rules Rust used and how long each took, `GET /make/live` the world as far as it is.
- The app puts the plan in `map-make` in its folder in AppData and starts the server with `MAP_EDITOR_PLAN` set to it. Without that the mod does none of this.
- `Making.cs` changes the rules before they run and says how far it is. `RuleFields.cs` reads and sets their fields by name, so new ones of the game show up by themselves. `Customs.cs` makes prefabs out of own monuments, which Rust then places like its own. `LivePicture.cs` writes the small picture of the world.
- With an empty plan the map has to be the same as the one a server makes without the mod, except for the time in it. Compare the two after changes to the mod.
- Rules are known by `<script>/<object name>`, with `#2` for a second one of the same name. The editor's own generator takes the same plan.

## What makes it fast

- What takes long to put together from Rust's files (prefabs, materials, the lists of what there is) is kept in the browser storage `carbon-prepared`, about 60 MB, by the version of the game's files and of the code that reads them. Emptying it only makes the next opening slower. Not while developing, and not for a server's content. See `prepared.ts`.
- Several workers read Rust's files, more of them when a lot is waiting (`client.ts`). Rust's files aren't compressed and little time goes into decoding, so native code wouldn't gain much.
- `memory.ts` tells the pages how much memory the computer and its graphics card have, as a browser only says so roughly. With a graphics card of its own the 3D map then keeps more (`memory-budget.ts`), and doesn't read textures again in a smaller size.
- `build.mjs` sets `NODE_ENV` to `production`. Without it the app gets Vue's slow development build and keeps nothing in `carbon-prepared`.
- The scripts keep their compiled form between starts (`codeCache`), and the graphics card's shaders are kept in `GPUCache`, both in the app's folder in AppData.
- While a map is opened, made or saved, the window isn't slowed down when it is behind others.
- After a crash of the page it starts over by itself. The start screen then offers the map as it was kept a moment before.
