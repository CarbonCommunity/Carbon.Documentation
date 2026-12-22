# carbonmod.gg

The website and documentation of [Carbon](https://github.com/CarbonCommunity/Carbon), the modding framework for Rust.

```bash
npm install
npm run dev      # http://localhost:5173
npm run check    # types
npm run build    # site/.vitepress/dist
```

## Where things are

| Folder | What is in it |
| --- | --- |
| `site/` | The pages, in Markdown. The folder is the URL. |
| `site/.vitepress/theme/shell` | Top bar, sidebar, search and page layouts |
| `site/.vitepress/theme/content` | Components for pages. Each one works in any Markdown file by its file name. |
| `site/.vitepress/theme/reference` | Pages made from data: modules, API, hooks, commands |
| `site/.vitepress/theme/tools` | Control Panel, Layout Designer, Profiler and the others |
| `site/.vitepress/theme/nav.ts` | Sidebars, menus and which pages belong together |
| `site/.vitepress/redirects.ts` | Old addresses and where they lead |
| `data/` | What the pages are made from. Written by the two scripts below, never by hand. |
| `generator/` | Plugin that runs on a Rust server and writes the public metadata at api.carbonmod.gg |
| `examples/` | Compiles every C# example on the site against a real server |
| `site/.vitepress/theme/three` | The Carbon 3.0 page. Its text and code start in `site/carbon-3.md`. |
| `relay/` | Cloudflare Worker that connects the Control Panel to servers without an open port. Has its own README. |
| `sync/` | Reads modules, commands, config, events and the API out of Carbon's source |

## Updating the data

```bash
npm run sync -- ../Carbon data     # from a Carbon checkout, needs the .NET 11 SDK
node scripts/sync-live.mjs         # hooks, releases and release notes from api.carbonmod.gg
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
| `<CarbonFolder />` | What's in the `carbon` folder |
| `<TroubleFinder />` | Finds the entry for a pasted console line. Reads the `###` headings around it. |

## Checking the examples

Point it at a Rust server with Carbon 3.0 in it. It compiles every `cs` block for Carbon and for Vanilla and lists the ones that fail:

```
dotnet run --project examples -- C:\rustserver
```

A comment above a block says what the code alone doesn't. `examples/Blocks.cs` lists them all.

## Pictures behind pages and panels

Every page has a blurred picture from Rust at the top, and its panels show the same one faintly. `site/.vitepress/theme/lib/scenes.ts` says which page gets which. A page that isn't listed uses the picture of its folder.

- New panels use `background: var(--panel)` and `box-shadow: var(--lift)`.
- `scene-link` is a link with a picture of where it leads, `scene-band` a picture behind a whole section. Both are in `styles/depth.css`.
- New pictures go in `site/public/scenes` as WebP, 960 by 540, already blurred, with nothing brighter than 165 of 255. That keeps text readable.

## Writing a news post

Add a file to `site/news/carbon/` or `site/news/docs/`, with the same frontmatter as [hammer.md](site/news/carbon/hammer.md): `layout: landing`, `title`, `description`, `date`, `author`, `cover` (artwork with a transparent background), `scene` (a screenshot from `site/public/news/scenes`, without `.webp`) and `tags`. The top of the post, the news page and the RSS feed are made from it.

Put the text in `<NewsPost>` and each part in `<NewsSection>`. `<NewsSection scene="jungle">` shows that screenshot behind the part.
