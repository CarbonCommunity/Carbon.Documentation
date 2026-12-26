# carbonmod.gg

The website and documentation of [Carbon](https://github.com/CarbonCommunity/Carbon), the modding framework for Rust.

```bash
npm install
npm run dev      # http://localhost:5173
npm run check    # types
npm run build    # .output
npm run preview  # the build in a local Cloudflare Worker, http://localhost:4173
```

It runs on [Nuxt](https://nuxt.com). `npm run host` is `dev` for other devices in your network. Both take the next free port when 5173 is in use, and say which.

## Where things are

| Folder | What is in it |
| --- | --- |
| `site/` | The pages, in Markdown. The folder is the URL. |
| `app/shell` | Top bar, sidebar, search and page layouts |
| `app/content` | Components for pages. Each one works in any Markdown file by its file name. |
| `app/reference` | Pages made from data: modules, API, hooks, commands |
| `app/tools` | Control Panel, Layout Designer, Asset Explorer, Profiler and the others |
| `app/tools/rust-files` | Reads models, textures, sounds and animations from the visitor's own Rust folder. For any page that shows something from the game. |
| `app/nav.ts` | Sidebars, menus and which pages belong together |
| `app/styles` | Colors, sizes and what all pages share |
| `build/` | Turns the Markdown into pages, and makes the search, redirects, feed and sitemap |
| `build/redirects.ts` | Old addresses and where they lead |
| `server/` | Code that runs on the server. So far only the data of API and module pages while you develop. |
| `data/` | What the pages are made from. Written by the scripts below, never by hand. |
| `generator/` | Plugin that runs on a Rust server and writes the public metadata at api.carbonmod.gg |
| `examples/` | Compiles every C# example on the site against a real server |
| `app/three` | The Carbon 3.0 page. Its text and code start in `site/carbon-3.md`. |
| `relay/` | Cloudflare Worker that connects the Control Panel to servers without an open port, introduces people who edit a map together, and looks up Steam names. Has its own README. |
| `desktop/` | Carbon Suite: all tools as one app for Windows. Every push to a tool releases it. Has its own README. |
| `sync/` | Reads modules, commands, config, events and the API out of Carbon's source |

## Updating the data

```bash
npm run sync -- ../Carbon data     # from a Carbon checkout, needs the .NET 11 SDK
node scripts/sync-live.mjs         # hooks, releases and release notes from api.carbonmod.gg
node scripts/sync-plugins.mjs      # plugins from Codefling, for the carousel
npm run commits                    # history of Carbon's repositories, for the commits page
```

Descriptions of modules, settings and API members come from the `/// <summary>` comments in Carbon. To change one, change it there.

## Writing a page

Write for someone who is good at something else and new to this.

- Say what the page gets the reader, then show it. Code or a command comes before the explanation.
- Short sentences, everyday words, "you". Explain a term where it first comes up or link it.
- One thing per page. If it needs a second topic, link to that page.
- Only state what the source does. If Carbon prints a message, copy it exactly.
- Every example runs as it is: usings, namespace and `[Info]` included on first use.
- No filler. Cut "simply", "powerful", "seamless", "robust", "Let's", "In this guide", and sentences that announce the next one. No dashes as punctuation, no emoji, no exclamation marks.
- Headings say what the reader does or gets: "Give a group a permission", not "Permissions overview".
- `::: warning` is for something that breaks or gets lost. Most pages need none or one.
- 3.0 is the version these pages describe.

Readers pick Windows or Linux, an edition, and server owner or developer. Show the part that fits with `<For>`:

```md
<For os="linux">

Start the server with `carbon.sh`.

</For>
```

| Component | Use |
| --- | --- |
| `<For os="linux" edition="carbon minimal" audience="developer">` | Content for some readers only. Leave a blank line inside the tags. |
| `<Steps>` | Numbered steps. Each `###` directly inside is one. A `###` inside `<For>` gets no number. |
| `<Downloads />` | Picks the archive from the live releases |
| `<EditionLayers />` | What an edition is made of |
| `<ReleaseLine />` | The current stable version |
| `<EditionPicker />`, `<EditionTable />` | Questions that end in an edition, and the full comparison |
| `<StartScript />` | Fills in a start script |
| `<GrantBuilder />` | Turns choices into permission commands |
| `<PluginShowcase />` | A carousel of random plugins from Codefling and OxideMod |
| `<CarbonFolder />` | What's in the `carbon` folder |
| `<TroubleFinder />` | Finds the entry for a pasted console line. Reads the `###` headings around it. |

Components from `app/content` need no import. Code marks lines with `cs{3,5-7}` and `// [!code highlight]`, and a group of tabs is `::: code-group`.

The build fails when a link on a page leads nowhere.

## Tailwind

Tailwind 4 is there for new parts, next to the styles in `app/styles`. Its classes start with `tw:` so they never meet a class of ours, as in `tw:flex tw:mt-4 tw:text-ember`. Colors, fonts and corners come from `app/styles/tokens.css`. Existing components keep their own styles.

## Hosting

`npm run build` writes two things:

| Folder | What is in it |
| --- | --- |
| `.output/public` | The whole site as files. Every page is made in advance, so any host for files can serve it. |
| `.output/server` | A Cloudflare Worker with its `wrangler.json`. It serves those files and is the place for accounts and an API later. |

GitHub Pages still hosts the site. The workflow uploads `.output/public` instead of `site/.vitepress/dist`, and nothing else changes there. GitHub Pages never runs the Worker, so anything in `server/` that isn't made in advance only works after a move to Cloudflare.

For that move, `npx wrangler deploy -c .output/server/wrangler.json` publishes the build as the Worker `carbonmod-site`. The domain then has to point to it. The relay is a Worker of its own and stays as it is.

Pages about Carbon's code live under `/api/`, so an API for accounts needs another address, such as `/_api/`.

## Checking the examples

Point it at a Rust server with Carbon 3.0 in it. It compiles every `cs` block for Carbon and for Vanilla and lists the ones that fail:

```
dotnet run --project examples -- C:\rustserver
```

A comment above a block says what the code alone doesn't. `examples/Blocks.cs` lists them all.

## Pictures behind pages and panels

Every page has a blurred picture from Rust at the top, and its panels show the same one faintly. `app/lib/scenes.ts` says which page gets which. A page that isn't listed uses the picture of its folder.

- New panels use `background: var(--panel)` and `box-shadow: var(--lift)`.
- `scene-link` is a link with a picture of where it leads, `scene-band` a picture behind a whole section. Both are in `styles/depth.css`.
- New pictures go in `site/public/scenes` as WebP, 960 by 540, already blurred, with nothing brighter than 165 of 255. That keeps text readable.

## Writing a news post

Add a file to `site/news/carbon/` or `site/news/docs/`, with the same frontmatter as [hammer.md](site/news/carbon/hammer.md): `layout: landing`, `title`, `description`, `date`, `author`, `cover` (artwork with a transparent background), `scene` (a screenshot from `site/public/news/scenes`, without `.webp`) and `tags`. The top of the post, the news page and the RSS feed are made from it.

Put the text in `<NewsPost>` and each part in `<NewsSection>`. `<NewsSection scene="jungle">` shows that screenshot behind the part.
