# Carbon’s relay

Connects the [Control Panel](https://carbonmod.gg/tools/control-panel/) to a server that has no open port and no certificate. The server and the browser both connect out to it, and it passes on what they send. It is a Cloudflare Worker at `panel.carbon-relay.workers.dev` with one Durable Object per server.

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

An IPv6 address counts as its whole /64.

Cloudflare’s free plan allows 100,000 requests a day for the whole account, and 20 messages count as one. When they are used up, the relay stops until midnight UTC. Requests that get refused count too, so these limits can’t stop someone who wants to use them up. The paid plan raises the limit. Rate limiting rules only work on a domain of your own, not on `workers.dev`.
