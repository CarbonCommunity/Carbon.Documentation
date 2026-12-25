# Carbon’s relay

Connects the [Control Panel](https://carbonmod.gg/tools/control-panel/) to a server that has no open port and no certificate. The server and the browser both connect out to it, and it passes on what they send. It is a Cloudflare Worker at `panel.carbon-relay.workers.dev` with one Durable Object per server.

It also introduces people who edit a map together in the [Map Editor](https://carbonmod.gg/tools/map-editor/). See [Shared maps](#shared-maps).

And it looks up the Steam name of whoever signed in on the site: `/steam-name/<Steam ID>`, in `src/steam-name.ts`. Steam doesn’t let the site’s pages read it, and GitHub Pages can’t run code that asks. Only carbonmod.gg, the Map Editor app and localhost get an answer.

## Who holds what

- **The server** has a key in `carbon/config.webpanel.json`. Its ID is the first 20 bytes of the SHA-256 of the public half, in base32. To connect it signs random bytes from the relay, so nobody can take somebody else’s ID.
- **The panel** knows the ID. It checks the server’s key against it before it sends anything, so the relay can’t pretend to be the server. Then someone signs in over the encrypted connection, with Steam or with the key of a browser that did before.
- **The relay** passes on messages encrypted with AES-256-GCM. The keys come from an ECDH exchange that is new for each connection. It sees IP addresses, IDs, times and sizes. It stores and logs nothing.

There is nothing to guess when people sign in with Steam: `WebControlPanel.Login.cs` in the Carbon repository describes how that works. Accounts from before that, and servers with an older Carbon, have a password. The panel sends it as the first encrypted message, and starts with version 1 instead of 2. The relay reports the address of each panel and the server blocks guessing by address, so a hostile relay could guess without a limit. Only a long password helps against that.

It doesn’t protect against a changed panel page. Whoever controls carbonmod.gg controls the code people sign in with.

## Where the code is

| Part | File |
| --- | --- |
| Relay | `src/room.ts`, which also describes the frames |
| Server | `Components/BridgeRelay.cs` in the Carbon repository |
| Panel | `app/tools/server/relay.ts` |

All three have to agree. A change that breaks older servers needs a new version byte at the start of the panel’s first message.

## Shared maps

The editors connect to each other directly with WebRTC. To do that they first have to swap a few messages, and those go through here: `/host/<room>` for whoever shares, `/guest/<room>` for whoever joins, one Durable Object per room. Once a guest is connected it leaves, and the map and all changes go from browser to browser.

- The invite link holds a random token. The room is made from its SHA-256, and what goes through here is encrypted with AES-256-GCM and a key made from the token. The relay can't read it or join.
- Whoever has the link can also take the host's place in the room. That keeps new guests from reaching the real host, and changes nothing for those who are connected.
- It is a Durable Object class of its own with its own limit on connections, so it can't get in the way of servers and panels. The daily requests of the account are the one thing they share.

The code is in `src/meeting.ts` here and in `app/tools/map-editor/share` for the editor.

## Run it here

```bash
npm install
npm run dev
```

Set `Relay.Address` to `ws://127.0.0.1:8787` in the server’s config, and start the site with `VITE_RELAY=ws://127.0.0.1:8787`.

## Deploy

`.github/workflows/relay.yml` does it when something in this folder changes on `main`, once the repository has the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The relay runs on its own Cloudflare account, not the one carbonmod.gg is on. Make the token there, from the template “Edit Cloudflare Workers”.

The address is built into Carbon, and servers keep using it until they update. It is made of the Worker’s name (`panel`, from `wrangler.jsonc`) and the account’s `workers.dev` name (`carbon-relay`). Never change either, and keep this address running even if the relay gets another one.

A deploy disconnects everyone for a moment. Servers and panels come back by themselves.

## Limits

| What | Limit |
| --- | --- |
| Panels logged in to one server | 16 |
| Connections waiting to log in | 32 per server, 3 per address. The oldest makes room. |
| Messages from a panel | 200 at once, then 40 a second |
| Messages from a server | 5,000 at once, then 100 a second |
| Size of a message | 300 KB. Longer ones are cut into parts. |
| New connections | 60 a minute per address |
| Shared maps: guests that are still connecting | 16 per room, for a minute at most |
| Shared maps: messages | 40 in all from a guest, 400 at once and then 10 a second from the host |
| Shared maps: size of a message | 16 KB |
| Shared maps: new connections | 30 a minute per address, counted apart |
| Steam names | 20 a minute per address, counted apart. A browser keeps the name for a day. |

An IPv6 address counts as its whole /64.

Cloudflare’s free plan allows 100,000 requests a day for the whole account, and 20 messages count as one. When they are used up, the relay stops until midnight UTC. Requests that get refused count too, so these limits can’t stop someone who wants to use them up. The paid plan raises the limit. Rate limiting rules only work on a domain of your own, not on `workers.dev`.
