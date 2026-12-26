# Carbon Tools for Windows

The tools of the site as one app: a start page, the [Map Editor](https://carbonmod.gg/tools/map-editor/), the [Control Panel](https://carbonmod.gg/tools/control-panel/) and the [Profiler](https://carbonmod.gg/tools/profiler-panel/). They have the same code as on the site: `page/` puts what is in `app/tools` on pages of their own, and `src/` is the Electron app around them.

It was the Map Editor app before. Its exe, zip, release tags and folder in AppData still have that name, as older versions look for the first three to update, and people's maps and settings are in the last.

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
npm run pack                # release/Carbon-Map-Editor.zip, and the same in release/win-unpacked
```

`start.cmd` and `pack.cmd` do the same with a double click. Apps built like this have no version and never update themselves.

## Make a release

On GitHub, open Actions, Desktop app, "Run workflow", type a version like `1.2.3` and run it. It releases what is on `main`, and the version has to be newer than the last one. Without a version it only builds the app, to try it.

Pushing a tag does the same:

```bash
git tag -m "Map Editor 1.2.3" map-editor-v1.2.3
git push origin map-editor-v1.2.3
```

The Desktop app workflow builds that version and publishes it on the releases page of this repository. The version is only in the tag.

Installed apps look at the newest release when they start, every four hours, and when the internet comes back. They download it in the background, show how far that is, and list what is new. Then they have to restart (`page/UpdateNotice.vue`):

- While nothing is open the app restarts by itself after a few seconds.
- With a map open or a server connected there are ten minutes to finish something. The time stands still while a map is made, opened or saved, while it is shared with others, and while files in the Control Panel aren't saved. The app only restarts once every window has kept its newest changes (`src/updates.ts`), and opens the same windows again.
- Whoever closes the app before that has the new version the next time.
- If a version couldn't be put in place, the app doesn't restart for it by itself again, and offers the download.

What is new comes from the commits since the last version that start with `Carbon Tools:`, `Map Editor:`, `Map Editor app:`, `Control Panel:`, `Profiler:` or `Rust files:`. People read these, so write them for them.

There are two kinds of apps, and each release has the files for both:

- **The zip** is what the site offers. It updates itself in its own folder (`src/portable.ts`, `src/swap.ts`): the new version is downloaded, checked and unpacked into `.update` beside the app. After the app closed, the new version renames its files into place, and undoes that if one of them can't be moved. Other files in the folder stay. It reads the version from `latest-portable.json`, which `portable.mjs` writes.
- **The installer** is only there one last time, for those who have the app installed: they still get this version by themselves, and it tells them to switch to the zip. It doesn't look for updates any more. Once it is released, `nsis` and what belongs to it can go from `electron-builder.yml` and the workflow.

- The app reads the release GitHub calls "Latest". A release of anything else in this repository must not be marked as that, or the apps find no update.
- `latest-portable.json` and `latest.yml` have to stay in each release. The apps read the version from them, `latest.yml` only the installed ones.
- The tag has to look like `map-editor-v1.2.3`, with three numbers.
- The app isn't signed, so Windows warns about it when it is opened for the first time after the download.

## Without internet

Rust's items come with the app and are replaced by the newest list when there is internet. Everything else is in the app or in the user's own Rust folder. Without that folder, items have a name but no picture.

## Opening maps

A `.map` file opens in the app by a double click once the installer has told Windows about it. With the zip, pick the app under "Open with", or drop the file on its icon. Files the user opened are also in the app's list in the taskbar.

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

- The server comes from Steam with SteamCMD, about 9 GB for each branch, into `rust-server` in the app's folder in AppData or a folder somebody picks. `build.mjs` puts the mod into the app if it was built. The release workflow builds it with the DLLs of the `new-engine` server, which it gets from Steam, and stops if that fails.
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

## What makes it fast

- The scripts keep their compiled form between starts (`codeCache`), and the graphics card's shaders are kept in `GPUCache`, both in the app's folder in AppData.
- While a map is opened, made or saved, the window isn't slowed down when it is behind others.
- After a crash of the page it starts over by itself. The start screen then offers the map as it was kept a moment before.
