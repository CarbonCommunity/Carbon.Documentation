---
title: Manage it from a browser
description: Turn on Carbon's browser panel, connect to it safely and give each person on your team their own access.
---

# Manage it from a browser

Console, chat, players, plugins and a map of your server, from any browser. The server part comes with every edition of Carbon and is switched off until you turn it on.

## Turn it on

In the server console:

```console
c.webpanel.setowner 76561198000000000
c.webpanel.setrelay true
c.webpanel.setenabled true
```

The first one takes your own Steam ID, which you get by [signing in with Steam](/steam). Whoever has it is the owner: they can do everything in the panel and give others access.

You should see the ID of your server:

```console
Connected to the relay. ID for the Control Panel: jzw253uuo3lcnehkxh5jg32d4domst7q
```

`c.webpanel.setrelay` without anything after it prints the ID again.

::: tip You don't know your Steam ID?
[Sign in with Steam](/steam) on this site. **Add a server** in the Control Panel then has the whole command with your Steam ID in it.
:::

## Connect

Open the [Control Panel](/tools/control-panel/), add a server and enter the ID. Then press **Sign in with Steam**. The window that opens says [what your Steam ID is used for](/steam), and goes on to Steam.

The server remembers your browser, so you only do that once. After 30 days without using it, or on another browser, you sign in again.

On a computer that isn’t yours, press **Sign out** at the top when you’re done. The server then forgets that browser. **Disconnect** only ends the connection.

You don't need an open port, a domain or a certificate. Your server and your browser both connect out to `panel.carbon-relay.workers.dev`, and it passes on what they send each other.

### What the relay can see

- It can't read the console or anything else you do. Your server and your browser encrypt all of it with keys the relay never gets.
- It can't pretend to be your server. The ID is made from your server's own key, and the panel checks it before it sends anything.
- It does see the IP address of your server and of everyone who opens the panel, when they are connected and how much they send. It stores none of that. Cloudflare runs the machines it is on.
- The panel itself is a page from carbonmod.gg, so you trust this site with what you do in it, with or without the relay.

The code of all three parts is public: [the relay](https://github.com/CarbonCommunity/Carbon.Documentation/tree/main/relay), the panel next to it, and [Carbon](https://github.com/CarbonCommunity/Carbon). Turn the relay off with `c.webpanel.setrelay false`.

### How signing in works

There is no password, neither in your files nor in your browser.

1. Your browser makes a key for this server. It never gives the private half away, not even to the page.
2. Steam sends your browser back with a signed answer that says who you are. It's made for this one server and this one key.
3. Your browser hands that answer to your server, and the server asks Steam directly if it's real. Nothing your browser, this site or the relay says counts before that.
4. From then on your browser proves with its key that it's the same one. The server only keeps the public half.

An answer that someone copied doesn't work a second time, on another server or in another browser. Steam only gives out your Steam ID. carbonmod.gg has no account of you and isn't asked: the page only passes the answer on inside your browser.

Your server has to reach `steamcommunity.com` on port 443 when someone signs in. Browsers that are signed in already don't need it.

## Connect without the relay

Give the panel a port of its own instead. Any free one works:

```console
c.webpanel.setport 28507
c.webpanel.setenabled true
```

You should see:

```console
Started Carbon.Bridge on port 28507 (WebControlPanel)
ID of this server: abcdefghijklmnopqrstuvwxyz234567
```

In the Control Panel, choose **Direct**. What the address is depends on where your server runs. The port and the relay can both be on.

The first time you connect, the panel shows the server's ID. If you're on a network you don't trust, check that it's the one from the console.

What you do is encrypted here as well, the same way as through the relay. Someone in between can't read it, change it or act as you. The exception is an account that still [has a password](#accounts-that-still-have-a-password).

::: warning Browsers don't know that
The address still starts with `ws://`, and a browser refuses to open one of those from a page on `https://`, like this site, unless the server is on your own computer. The ways below get around that.
:::

### The server is on this computer

Use `127.0.0.1:28507`. Nothing leaves your machine, so there is nothing to encrypt.

### You can log in with SSH

Run this on your own computer and leave it open:

```bash
ssh -L 28507:127.0.0.1:28507 you@your-server
```

Then connect to `127.0.0.1:28507`. SSH carries the connection. You don't have to open the port to the internet at all. This works from Windows, macOS and Linux, and Safari is the one browser that may refuse it.

To make sure nobody reaches the port directly, set `Ip` to `127.0.0.1` in the config file. The value `localhost` that is there at first listens on every address of the machine, not only the local one.

### You have a domain

Put a web server with a certificate in front. With [Caddy](https://caddyserver.com) the whole configuration is:

```text
panel.example.com {
	reverse_proxy 127.0.0.1:28507
}
```

Then connect to `panel.example.com` with **Connect with wss** on. Raise `MaxConnectionsPerIp` in the config file, because now everyone seems to come from the same address.

### You only have a hosting panel

Use the relay if you can. Without it, ask your host for an extra TCP port and use it in `c.webpanel.setport`. The address is a `ws://` one, so your browser blocks it from this site.

It does work from a copy of this site on your own computer. It is [open source](https://github.com/CarbonCommunity/Carbon.Documentation): with [Node.js](https://nodejs.org) installed, download it, run `npm install` and `npm run dev`, and open the Control Panel at the address it prints.

## Give each person their own account

Open **Accounts** in the panel. Only the owner sees that page. Choose **Add a person**, enter their Steam ID or the link to their profile, tick what they may do and save. They add the server in their own panel and sign in with Steam.

- **Change** what someone may do at any time. It counts right away, also while they're connected.
- **Sign out** makes every browser of an account go through Steam again. Use it when someone lost a laptop.
- **Remove** disconnects them and keeps them out.

The owner can only be changed in the server console, with `c.webpanel.setowner`.

### Groups

Set rights once for all your moderators instead of for each of them. Under **Accounts**, choose **Add a group**, tick what it allows and who is in it. You can also pick the groups of an account when you add or change it.

- An account can do everything its groups allow, plus what you tick for the account itself. It can be in several groups.
- A group can't take a right away that an account has from somewhere else.
- Changing a group counts right away for everyone in it. Removing it keeps the accounts, without what it allowed.

### In the config file

You can also write groups and accounts into `carbon/config.webpanel.json`. A right you leave out is off:

```json
{
	"Groups": [
		{
			"Name": "Moderators",
			"Permissions": {
				"chat_view": true,
				"chat_input": true,
				"players_view": true
			}
		}
	],
	"Accounts": [
		{
			"SteamId": "76561198000000000",
			"Name": "mia",
			"Groups": ["Moderators"],
			"Permissions": {
				"map_view": true
			}
		}
	]
}
```

Then load the file. This disconnects everyone for a moment:

```console
c.webpanel.loadcfg
```

### Accounts that still have a password

Accounts used to have a password each. They're under `WebAccounts` in the config file, and they keep working after you update. Nothing in there changes by itself. To move to Steam:

1. Run `c.webpanel.setowner` with your Steam ID and sign in with Steam. If your browser has the server in its list with a password, open its settings there and turn **Use a password instead of Steam** off first.
2. Open **Accounts**. The ones with a password have their own list at the end. Choose **Add Steam ID** for each. The rights stay, and that password stops working. Remove the one that was your own.
3. Once nobody needs them, turn passwords off:

```console
c.webpanel.setpasswords false
```

::: warning A password without the relay isn't encrypted
Whoever can listen in between can read it and use it from then on. Move those accounts first.
:::

Passwords will go away in a later version, so give new people a Steam ID.

### Rights that amount to full control

| Right | Because |
| --- | --- |
| `console_input` | The console can do anything, including making someone else the owner of the panel |
| `plugins_edit` | Loads and unloads plugins |
| `files_edit` | Changes and adds plugins, and a plugin can do anything |
| `permissions_edit` | Hands out every permission |
| `entities_edit` | Deletes buildings and vehicles |
| `players_inventory` | Shows inventories and also moves and removes items |

`content_view` and `content_edit` are for the **User Generated Content (UGC)** page, where you look through the signs, photos, recordings and shop names that players made and remove them. They came later than the others, so accounts you already had start without them.

`players_view` also opens the **Teams** and **Clans** pages. A clan shows what its members see in the game: message of the day, roles, notes, score and log. Its chat needs `chat_view` too.

The **Entities** page lists everything in the world, on a map with `map_view`. Pick the folder Rust is installed in there to see the real models in 3D (Steam's client and Ferrite clients both work), and change or remove it under **Settings**. On an older Carbon the page can only search, with 200 results at most.

`files_view` and `files_edit` are for the **Files** page, further down. `files_view` opens every text file of the server, with the passwords and keys that are in them. `files_edit` changes, makes, moves and deletes files, and needs `files_view` too. Accounts and groups you already had start without them.

`players_ip` shows the addresses of your players. Give it only to people who need them.

<For edition="vanilla minimal">

The `permissions_` rights do nothing on your edition, the panel can only edit permissions on Carbon + Oxide.

</For>

## Read and change files

**Files** shows the folder your server runs in, with everything below it. The owner sees that page, and so does everyone with the `files_view` right. Changing anything takes `files_edit` as well. If several people run the server with you, put them in a group with both under **Accounts**.

If you moved folders of Carbon with [switches](/references/switches/) like `-carbon.rootdir` or `-carbon.scriptdir`, those outside of the server's folder are at the top of the list, with their whole path. **Files** shows everything in them too, so don't point a switch at a folder with private things in it.

::: warning Only for people you trust with the whole server
Whoever can change files can add a plugin that does anything. The console of the server says who changed, made, moved or deleted what.
:::

If **Files** isn't among the rights you can tick, update Carbon. Before, only the owner could open files.

- Text opens in an editor: plugins, configs, logs, `server.cfg` and the like. Programs, maps and other files that aren't text don't open.
- Save with **Ctrl + S**. Carbon loads a plugin again after you save it, and its errors show up next to the lines they're about.
- If a file changed on the server while you had it open, the panel asks which version to keep before it saves.
- Right-click a file or folder to rename, move or delete it, or to make a new one next to it. You can also drag it to another folder. Nothing gets replaced: if the name is taken, the panel says so.
- Text files up to 5 MB can be changed. A larger one shows only its end. New lines of a log appear as they are written.

### Write plugins

In a `.cs` file the editor knows the game, Carbon and Oxide, because your server looks at the code with the same assemblies it compiles plugins with.

- Suggestions come up as you type, also every hook with its parameters. `Ctrl + Space` brings them up at any time.
- Errors show while you write, before you save. If only a `using` is missing, the error offers to add it.
- Hold the mouse over anything to see what it is. `F12` or `Ctrl` and a click goes to where it is written. For something from the game or Carbon, that shows its code.
- The types of another plugin work as soon as yours has a `// Requires:` line for it, the same as when Carbon compiles it. Without one, the error offers to add it.
- Right-click the text for everything else: find where something is used, rename it, or remove usings the plugin doesn't need.

Some keys from Visual Studio work too. `Ctrl` can stay down for the second key.

| Keys | What they do |
| --- | --- |
| `Ctrl + M`, `O` | Fold all methods |
| `Ctrl + M`, `M` | Fold or unfold the block the cursor is in |
| `Ctrl + M`, `L` | Fold or unfold everything |
| `Ctrl + M`, `P` | Unfold everything |
| `Ctrl + K`, `C` | Comment lines out |
| `Ctrl + K`, `U` | Bring them back |
| `F2` | Rename |
| `F8` | Go to the next error |
| `Shift + F12` | Find where something is used |

What the editor knows about code needs a Carbon that has it. With an older one, the bottom of the editor says so and the rest works as before.

::: warning Deleted files don't come back
There is no recycle bin. Deleting a plugin's `.cs` file also unloads the plugin.
:::

Links to other places aren't followed. `config.webpanel.json` and `config.webpanel.devices.json` hold the keys of the panel, so they don't open, and the `carbon` folder around them can't be moved or deleted.

## Every setting

The file is `carbon/config.webpanel.json`. After a change, run `c.webpanel.loadcfg`.

<ConfigEditor source="webpanel" />

## When it doesn't connect

Through the relay, the panel says what is wrong. If it says the server isn't connected, run `c.webpanel.setrelay` in the server console. It prints `Connected` when everything is fine. The server has to be able to reach `panel.carbon-relay.workers.dev` on port 443.

If Steam says who you are but the server doesn't let you in, your Steam ID has no account there. The panel shows the ID, so you can send it to the owner.

After 10 failed sign-ins, your address has to wait 10 minutes.

If the server says its clock is wrong, set the time of the machine. Steam's answers are only good for 10 minutes.

If you run a copy of this site on a domain of your own, add its address to `Pages` in the config file. Otherwise the server refuses sign-ins from it.

If you copied a server together with its config file, both have the same ID and only one can be connected. Empty `Key` under `Relay` in one of them and run `c.webpanel.loadcfg`. That server then gets a new ID, and everyone signs in with Steam again.

Without the relay, the browser doesn't say why. Check in this order:

1. `c.webpanel.connected` in the server console prints `True`. If not, look for `WebControlPanel couldn't start:` in the log. The reason follows it, most often `The server port isn't set in the config and the relay is off`.
2. The port is open in the firewall, for TCP. With SSH it doesn't need to be.
3. You used this port and not the one for WebRCON.
4. After many quick attempts, wait a few seconds. More than five in five seconds from one address are dropped.
