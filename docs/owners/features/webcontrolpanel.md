---
title: WebControlPanel
description: Manage your Rust server from a browser with Carbon's built-in remote admin panel.
slug: webcontrolpanel
---

<script setup lang="ts">
import CarbonButton from '@/components/CarbonButton.vue'
import { GaugeIcon } from 'lucide-vue-next'
</script>

# WebControlPanel

The WebControlPanel lets you manage your server from a browser: console, chat, players, plugins, entities, the profiler and a 3D map. It's built into Carbon and turned off by default.

You turn it on in your server, then open the [Control Panel](/tools/control-panel/) page on this site and connect. There is nothing to install or host.

<CarbonButton :icon="GaugeIcon" href="/tools/control-panel/" text="Open Control Panel"/><p></p>

## Quick start

1. Pick a free TCP port for the panel, for example `28507`. Open it in your firewall if you want to connect from another machine.
2. In the server console, set the port. This also saves the config:

   ```bash
   c.webpanel.setport 28507
   ```

3. Turn the panel on:

   ```bash
   c.webpanel.setenabled true
   ```

4. Open `carbon/config.webpanel.json` and copy the `Password` of the `owner` account. Carbon created it for you on first start.
5. Open the [Control Panel](/tools/control-panel/), click **+** to add a server, and fill in:
   - **Address**: `your-server-ip:28507`
   - **Password**: the password from step 4
6. Turn on **Bridge**, then click **Connect**.

Run `c.webpanel.connected` in the console to check that the panel is running. It prints `True` when it is.

::: warning Use http:// for remote servers
The panel connects with an unencrypted WebSocket (`ws://`). Browsers block that from an `https://` page. When you connect to a remote server, open the Control Panel with `http://` instead of `https://`.

Connecting to your own machine (`localhost` or `127.0.0.1`) works either way.
:::

## What you get

| Tab | What it's for | Needs Bridge |
| --- | --- | --- |
| **Console** | Live server log, and send commands. | No |
| **Chat** | Read in-game chat and send messages. | No |
| **Information** | Server details, description and header image. | No |
| **Players** | Online players, their inventory, IP and location. | Yes |
| **Permissions** | View and edit permission groups. | Yes |
| **Entities** | Search, inspect, edit and kill entities. | Yes |
| **Profiler** | Start and stop the [profiler](/owners/features/profiler), and load or delete recordings. | Yes |
| **Plugins** | List, load, unload and inspect plugins. | Yes |
| **Stats** | How much data the panel has sent and received. | No |
| **3D Map** | Your map in 3D, with live entities. Point it at your Rust client's `Bundles` folder to see monuments and real textures. Files are read locally and never uploaded. | Yes |

You only see the tabs your account has permission for. You can add several servers and switch between them from the top bar.

::: details Connecting without Bridge (plain RCon)
If you leave **Bridge** off, the Control Panel talks to Rust's own web RCon instead. Use your RCon port and `rcon.password`, for example `your-server-ip:28016`. You get Console, Chat, Information and Stats only. This works without enabling the WebControlPanel.
:::

## Commands

All commands need admin (auth level 2).

| Command | What it does |
| --- | --- |
| `c.webpanel.setenabled true` | Turns the panel on (`false` turns it off). Saves the config and restarts the panel server. |
| `c.webpanel.setport <port>` | Changes the panel port. Saves the config and restarts the panel server. |
| `c.webpanel.loadcfg` | Reloads `config.webpanel.json` from disk and restarts the panel server. Run this after editing accounts. |
| `c.webpanel.savecfg` | Writes the current config to disk. |
| `c.webpanel.clients` | Lists everyone connected, with their address and account name. |
| `c.webpanel.connected` | Read-only. `True` while the panel server is running. |

## Config file

The config lives at `carbon/config.webpanel.json`. Carbon creates it on first start:

```json
{
  "Enabled": false,
  "Panel": {
    "MapImageScale": 1.0
  },
  "BridgeServer": {
    "Ip": "localhost",
    "Port": 0,
    "MaxConnections": 500,
    "MaxConnectionsPerIp": 5
  },
  "WebAccounts": [
    {
      "Name": "owner",
      "Password": "aB3xZ9q",
      "Permissions": {
        "console_view": true,
        "console_input": true
      }
    }
  ]
}
```

The `owner` account gets a random 7-character password and every permission turned on. The example above shortens its permission list.

| Key | Default | What it does |
| --- | --- | --- |
| `Enabled` | `false` | Turns the panel on or off. |
| `Panel.MapImageScale` | `1.0` | Scale of the map image the panel sends to the browser, from `0.1` to `1`. Lower is smaller and faster. |
| `BridgeServer.Ip` | `localhost` | Address to listen on. `localhost` (or any value that isn't an IP address) listens on all network interfaces. Set a specific IP to listen only on that address. |
| `BridgeServer.Port` | `0` | Port to listen on. The panel won't start while this is `0`. |
| `BridgeServer.MaxConnections` | `500` | Maximum connected browsers in total. |
| `BridgeServer.MaxConnectionsPerIp` | `5` | Maximum connected browsers from one IP address. |
| `WebAccounts` | one `owner` account | Who can log in. See [Accounts and permissions](#accounts-and-permissions). |

The panel only starts when `Enabled` is `true`, `Ip` isn't empty and `Port` isn't `0`. If something is missing, Carbon logs `WebControlPanel couldn't start:` with the reason.

After you edit the file, run `c.webpanel.loadcfg` or restart the server.

## Accounts and permissions

There is no username field. **The password is the login.** Carbon finds the account whose `Password` matches what you typed.

You can add as many accounts as you want, each with its own password and permissions. Give each person their own account, so you can remove one person's access without affecting anyone else.

| Permission | Allows |
| --- | --- |
| `console_view` / `console_input` | Read the console / send console commands. |
| `chat_view` / `chat_input` | Read chat / send chat messages. |
| `players_view` | See the player list. |
| `players_ip` | See player IP addresses and locations. |
| `players_inventory` | View and edit player inventories. |
| `entities_view` / `entities_edit` | Inspect entities / edit and kill them. |
| `permissions_view` / `permissions_edit` | View / change permission groups. |
| `profiler_view` / `profiler_load` / `profiler_edit` | See recordings / load them / start and stop recording. |
| `plugins_view` / `plugins_edit` | List plugins / load and unload them. |
| `map_view` | Open the 3D map. |
| `map_entities` | See entities on the map. |
| `map_terrain` | Load the map's terrain data. |
| `map_data` | Load the map's world prefab data (monuments, rocks, props). |
| `draw_ui` | Show UI on players' screens. Used by the [Layout Designer](/tools/layout-designer/) live preview. |

Any permission you leave out of an account is `false`.

Example of a limited moderator account. Add it to the `WebAccounts` list:

```json
{
  "Name": "moderator",
  "Password": "choose-something-long-and-random",
  "Permissions": {
    "console_view": true,
    "chat_view": true,
    "chat_input": true,
    "players_view": true,
    "plugins_view": true,
    "map_view": true
  }
}
```

::: danger Treat passwords like RCon passwords
Anyone with an account password can do everything that account allows. Only give `console_input`, `plugins_edit`, `permissions_edit`, `entities_edit` and `players_inventory` to people you fully trust.
:::

## Troubleshooting

| Problem | What to check |
| --- | --- |
| `c.webpanel.connected` prints `False` | Check the server log for `WebControlPanel couldn't start:`. Usually the port is still `0` or `Enabled` is `false`. |
| The browser can't connect | Check the port is open in your firewall and your host's panel. If you opened the Control Panel with `https://`, switch to `http://`. |
| Connected, but most tabs are missing | Turn on **Bridge** before connecting. Without it you're on plain RCon. Also check the account's permissions. |
| A tab is missing for one person only | Their account lacks that `_view` permission. |

## How it works

You don't need this to use the panel.

- When enabled, Carbon starts a small WebSocket server (Carbon's [Bridge](/devs/features/bridge)) on the configured IP and port.
- The [Control Panel](/tools/control-panel/) page is a static website. Your browser connects straight to your server. Nothing passes through a third-party server.
- The browser sends the password as part of the connection address. Carbon matches it to an account and checks that account's permissions on every request.

Developers can add their own panel calls. See [Bridge](/devs/features/bridge) and the WebControlPanel source in `src/Carbon.Components/Carbon.Common/src/Carbon/WebControlPanel/`.

::: info Carbon 3.0
In Carbon 3.0 the **Permissions** tab comes from the Oxide compatibility package, so it isn't available on Carbon Vanilla servers. Everything else works the same. [Learn more](/owners/carbon-3)
:::

## Related

- [Control Panel](/tools/control-panel/)
- [Profiler](/owners/features/profiler)
- [Profiler Panel](/tools/profiler-panel/)
