---
title: Manage it from a browser
description: Turn on Carbon's browser panel, connect to it safely and give each person on your team their own access.
---

# Manage it from a browser

Console, chat, players, plugins and a map of your server, from any browser. The server part comes with every edition of Carbon and is switched off until you turn it on.

## Turn it on

In the server console:

```console
c.webpanel.setrelay true
c.webpanel.setenabled true
```

You should see the ID of your server:

```console
Connected to the relay. ID for the Control Panel: jzw253uuo3lcnehkxh5jg32d4domst7q
```

`c.webpanel.setrelay` without anything after it prints the ID again.

Now open `carbon/config.webpanel.json` and copy the `Password` of the account called `owner`. Carbon made it up for you.

## Connect

Open the [Control Panel](/tools/control-panel/), add a server, and enter the ID and that password. There is no user name.

You don't need an open port, a domain or a certificate. Your server and your browser both connect out to `carbon-relay.carbon-relay.workers.dev`, and it passes on what they send each other.

### What the relay can see

- It can't read your password, the console or anything else you do. Your server and your browser encrypt all of it with keys the relay never gets.
- It can't pretend to be your server. The ID is made from your server's own key, and the panel checks it before it sends the password.
- It does see the IP address of your server and of everyone who opens the panel, when they are connected and how much they send. It stores none of that. Cloudflare runs the machines it is on.
- The panel itself is a page from carbonmod.gg, so you trust this site with your password, with or without the relay.

The code of all three parts is public: [the relay](https://github.com/CarbonCommunity/Carbon.Documentation/tree/main/relay), the panel next to it, and [Carbon](https://github.com/CarbonCommunity/Carbon). Turn the relay off with `c.webpanel.setrelay false`.

## Connect without the relay

Give the panel a port of its own instead. Any free one works:

```console
c.webpanel.setport 28507
c.webpanel.setenabled true
```

You should see:

```console
Started Carbon.Bridge on port 28507 (WebControlPanel)
```

In the Control Panel, choose **Directly**. What the address is depends on where your server runs. The port and the relay can both be on.

::: warning This connection is not encrypted
Carbon's side of it is plain `ws://`. Whoever can listen in between can read your password and everything you do. That is also why a browser refuses to connect a page on `https://` to a server elsewhere. The ways below avoid both.
:::

### The server is on this computer

Use `127.0.0.1:28507`. Nothing leaves your machine, so there is nothing to encrypt.

### You can log in with SSH

Run this on your own computer and leave it open:

```bash
ssh -L 28507:127.0.0.1:28507 you@your-server
```

Then connect to `127.0.0.1:28507`. SSH carries the connection and encrypts it. You don't have to open the port to the internet at all. This works from Windows, macOS and Linux, and Safari is the one browser that may refuse it.

To make sure nobody reaches the port directly, set `Ip` to `127.0.0.1` in the config file. The value `localhost` that is there at first listens on every address of the machine, not only the local one.

### You have a domain

Put a web server with a certificate in front. With [Caddy](https://caddyserver.com) the whole configuration is:

```text
panel.example.com {
	reverse_proxy 127.0.0.1:28507
}
```

Then connect to `panel.example.com` with the secure option on. Raise `MaxConnectionsPerIp` in the config file, because now everyone seems to come from the same address.

### You only have a hosting panel

Use the relay if you can. Without it, ask your host for an extra TCP port and use it in `c.webpanel.setport`. The connection to it is plain, so your browser blocks it from this site.

It does work from a page on `http://`. This site is [open source](https://github.com/CarbonCommunity/Carbon.Documentation): with [Node.js](https://nodejs.org) installed, download it, run `npm install` and `npm run dev`, and open the Control Panel at the address it prints. Your password then crosses the internet unencrypted, so use one you use nowhere else and give that account only the rights it needs.

## Give each person their own account

The password decides who someone is, so two people with one password can't be told apart or removed one by one. Add an entry to `WebAccounts` for everybody. A right you leave out is off:

```json
{
	"Name": "mia",
	"Password": "long-and-random-V8kq2xPz",
	"Permissions": {
		"chat_view": true,
		"chat_input": true,
		"players_view": true,
		"map_view": true
	}
}
```

Use letters, digits, `-` and `_` in passwords. Others may never match. Then load the file:

```console
c.webpanel.loadcfg
```

This disconnects everyone for a moment. To remove someone, delete their entry and load the file again.

### Rights that amount to full control

| Right | Because |
| --- | --- |
| `console_input` | The console can do anything, including making someone an owner |
| `plugins_edit` | Loads and unloads plugins |
| `permissions_edit` | Hands out every permission |
| `entities_edit` | Deletes buildings and vehicles |
| `players_inventory` | Shows inventories and also moves and removes items |

`content_view` and `content_edit` are for the **User Generated Content (UGC)** page, where you look through the signs, photos, recordings and shop names that players made and remove them. They came later than the others, so accounts you already had start without them. Set them to `true` in the file and load it again.

`players_view` also opens the **Teams** and **Clans** pages. A clan shows what its members see in the game: message of the day, roles, notes, score and log. Its chat needs `chat_view` too.

The **Entities** page lists everything in the world, on a map with `map_view`. Pick the folder Rust is installed in there to see the real models in 3D (Steam's client and Ferrite clients both work), and change or remove it under **Settings**. On an older Carbon the page can only search, with 200 results at most.

`players_ip` shows the addresses of your players. Give it only to people who need them.

<For edition="vanilla minimal">

The `permissions_` rights do nothing on your edition, the panel can only edit permissions on Carbon + Oxide.

</For>

## Every setting

The file is `carbon/config.webpanel.json`. After a change, run `c.webpanel.loadcfg`.

<ConfigEditor source="webpanel" />

## When it doesn't connect

Through the relay, the panel says what is wrong. If it says the server isn't connected, run `c.webpanel.setrelay` in the server console. It prints `Connected` when everything is fine. The server has to be able to reach `carbon-relay.carbon-relay.workers.dev` on port 443.

After 10 wrong passwords, your address has to wait 10 minutes.

If you copied a server together with its config file, both have the same ID and only one can be connected. Empty `Key` under `Relay` in one of them and run `c.webpanel.loadcfg`. That server then gets a new ID.

Without the relay, a wrong password and a closed port look the same in the browser. Check in this order:

1. `c.webpanel.connected` in the server console prints `True`. If not, look for `WebControlPanel couldn't start:` in the log. The reason follows it, most often `The server port isn't set in the config and the relay is off`.
2. The port is open in the firewall, for TCP. With SSH it doesn't need to be.
3. You used this port and not the one for WebRCON.
4. After many quick attempts, wait a few seconds. More than five in five seconds from one address are dropped.
