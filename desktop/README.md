# Map Editor for Windows

The [Map Editor](https://carbonmod.gg/tools/map-editor/) as an app that also works without internet. It has the same code as the site: `page/` puts `app/tools/map-editor` on a page of its own, and `src/` is the Electron app around it.

```bash
npm install                 # in the root of the repository, for the editor
cd desktop && npm install   # for the app
npm start                   # builds it and opens it, F12 for the developer tools
npm run check               # types
npm run pack                # release/Carbon-Map-Editor.zip and the installer
```

## Make a release

```bash
git tag map-editor-v1.0.0
git push origin map-editor-v1.0.0
```

The Desktop app workflow builds that version and publishes it on the releases page of this repository. The version is only in the tag.

Installed apps look at the newest release when they start, every four hours, and when the internet comes back. They download it in the background and offer a restart. Whoever says "Later" gets it when they close the app.

There are two kinds of apps, and each release has the files for both:

- **The zip** is what the site offers. It updates itself in its own folder (`src/portable.ts`, `src/swap.ts`): the new version is downloaded, checked and unpacked into `.update` beside the app. After the app closed, the new version renames its files into place, and undoes that if one of them can't be moved. Other files in the folder stay. It reads the version from `latest-portable.json`, which `portable.mjs` writes.
- **The installer** is for those who have the app installed. That one updates with electron-updater.

- The app reads the release GitHub calls "Latest". A release of anything else in this repository must not be marked as that, or the apps find no update.
- `latest-portable.json` and `latest.yml` have to stay in each release. The apps read the version from them.
- The tag has to look like `map-editor-v1.2.3`, with three numbers.
- The app isn't signed, so Windows warns about it when it is opened for the first time after the download.

## Without internet

Rust's items come with the app and are replaced by the newest list when there is internet. Pictures of items are kept once they were seen. Everything else is in the app or in the user's own Rust folder.
