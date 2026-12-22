# Carbon’s relay

Connects the [Control Panel](https://carbonmod.gg/tools/control-panel/) to a server that has no open port and no certificate. The server and the browser both connect out to it, and it passes on what they send. It is a Cloudflare Worker at `relay.carbonmod.gg` with one Durable Object per server.

## Who holds what

- **The server** has a key in `carbon/config.webpanel.json`. Its ID is the first 20 bytes of the SHA-256 of the public half, in base32. To connect it signs random bytes from the relay, so nobody can take somebody else’s ID.
- **The panel** knows the ID and a password. It checks the server’s key against the ID before it sends the password, so the relay can’t pretend to be the server.
- **The relay** passes on messages encrypted with AES-256-GCM. The keys come from an ECDH exchange that is new for each connection. It sees IP addresses, IDs, times and sizes. It stores and logs nothing.

The relay reports the address of each panel, and the server only blocks guessing by address. So a relay run by someone hostile could guess passwords without a limit, and only a long password helps. Carbon makes 16 random characters and warns about ones under 12.

It doesn’t protect against a changed panel page. Whoever controls carbonmod.gg controls the code that asks for the password.

## Where the code is

| Part | File |
| --- | --- |
| Relay | `src/room.ts`, which also describes the frames |
| Server | `Components/BridgeRelay.cs` in the Carbon repository |
| Panel | `site/.vitepress/theme/tools/server/relay.ts` |

All three have to agree. A change that breaks older servers needs a new version byte at the start of the panel’s first message.

## Run it here

```bash
npm install
npm run dev
```

Set `Relay.Address` to `ws://127.0.0.1:8787` in the server’s config, and start the site with `VITE_RELAY=ws://127.0.0.1:8787`.

## Deploy

`.github/workflows/relay.yml` does it when something in this folder changes on `main`, once the repository has the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Make the token in Cloudflare from the template “Edit Cloudflare Workers”, for this account and only the zone carbonmod.gg. The first deploy makes the DNS record and the certificate for `relay.carbonmod.gg`, so that name can’t have a record yet.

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

Cloudflare’s free plan allows 100,000 requests a day for the whole account, and 20 messages count as one. When they are used up, the relay stops until midnight UTC. Requests that get refused count too, so these limits can’t stop someone who wants to use them up. A rate limiting rule in Cloudflare for `relay.carbonmod.gg` stops the simple ways, and the paid plan the rest.
