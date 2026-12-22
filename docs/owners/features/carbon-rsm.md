---
title: Carbon Rust Server Metrics
description: Send live performance metrics from your Carbon server to InfluxDB and view them in Grafana.
---

# Rust Server Metrics (RSM)

Carbon RSM is a Harmony-based module for Carbon that collects performance metrics from your Rust server and sends them to an InfluxDB database. You then view them on a ready-made Grafana dashboard.

Use it if you run one or more servers and want long-term graphs of FPS, memory, network traffic, players, and the cost of each plugin. It's a Carbon fork of [Rust.ServerMetrics](https://github.com/RustyMoose/Rust.ServerMetrics).

Source and downloads: [CarbonCommunity/Carbon.RSM](https://github.com/CarbonCommunity/Carbon.RSM)

## What you need

- A machine to run **InfluxDB 1.8** and **Grafana 9 or newer**. It can be the game server, but a separate machine is better.
- InfluxDB **2.0 and newer don't work**. Use 1.8.

## Setup

### 1. Prepare InfluxDB and Grafana

1. Install Grafana and InfluxDB 1.8.
2. In the InfluxDB config (`influxdb.conf`), set both of these to `0`:

   ```ini
   max-values-per-tag = 0
   max-series-per-database = 0
   ```

   Player metrics create a lot of series. With the default limits, uploads eventually fail and you lose data.
3. Restart InfluxDB.
4. Create a database. A good starting retention policy is **12 weeks**, with a **24-hour** shard group duration.
5. Create a database user with **write** permission on that database.
6. Secure InfluxDB before exposing it to the internet. See [Securing InfluxDB](#securing-influxdb).
7. In Grafana, import the [dashboard](https://raw.githubusercontent.com/CarbonCommunity/Carbon.RSM/main/res/Grafana-Dashboard.json) and set its **DataSource** variable to your InfluxDB.

### 2. Install the module

1. Stop the Rust server.
2. Download `Carbon.Windows.RSM.dll` or `Carbon.Linux.RSM.dll` from the [latest RSM release](https://github.com/CarbonCommunity/Carbon.RSM/releases/tag/main_build).
3. Copy it into `carbon/managed/modules` in your server folder.
4. Start the server. On first start, the module creates its config file with placeholder values.

::: warning Don't swap the DLL while the server runs
Always stop the server before you update or delete the RSM DLL. Changing it while the server runs can cause invalid IL errors and eventually crash the server.
:::

### 3. Configure it

1. Open `HarmonyMods_Data/ServerMetrics/Configuration.json`. This path is relative to your server's root folder.
2. Fill in your database details, set a unique `Server Tag`, and set `Enabled` to `true`.
3. In the server console, run:

   ```bash
   servermetrics.reloadcfg
   ```

4. Run `servermetrics.status` and check that `Ready` is `True`.

The module refuses to start while the database URL, database name or server tag are still the placeholder values. Look for `[ServerMetrics]` errors in the server log if it doesn't start.

## Configuration

```json
{
  "Enabled": true,
  "Influx Database Url": "https://my-influx-database:8086",
  "Influx Database Name": "rust-server-metrics",
  "Influx Database User": "my-database-user",
  "Influx Database Password": "my-super-secret-password-thats-a-decent-size",
  "Server Tag": "us-10x",
  "Debug Logging": false,
  "Amount of metrics to submit in each request": 1000,
  "Gather Player Averages (Client FPS, Client Latency, Player FPS, Player Memory, Player Latency, Player Packet Loss)": true
}
```

| Setting | Default | What it does |
| --- | --- | --- |
| `Enabled` | `false` | Collects metrics and sends them to InfluxDB when `true`. |
| `Influx Database Url` | `http://exampledb.com` | Address of your InfluxDB. Use `https://` if it's reached over the internet. |
| `Influx Database Name` | `CHANGEME_rust_server_example` | The database you created. |
| `Influx Database User` | `admin` | The database user. |
| `Influx Database Password` | `adminadmin` | That user's password. |
| `Server Tag` | `CHANGEME-01` | A label added to every record. Use a different tag per server. |
| `Debug Logging` | `false` | Logs the raw HTTP response when an upload fails. Turn it off once things work, as it can hurt performance. |
| `Amount of metrics to submit in each request` | `1000` | Records sent per HTTP request. Values below `1000` are treated as `1000`. |
| `Gather Player Averages (...)` | `true` | Collects per-player stats: client FPS, latency, memory and packet loss. |

::: tip Several servers, one database
Multiple servers can send to the same database. Give each one its own `Server Tag`.
:::

### Choosing the batch size

`Amount of metrics to submit in each request` is a trade-off:

- **Too high**: each upload takes longer and can lower server FPS.
- **Too low**: records pile up faster than they're sent, and some get dropped.

The upload buffer holds at most **100,000** records. Once it's full, new records are dropped and you'll see gaps in Grafana. Watch the buffer with `servermetrics.status` when you change this value.

The RSM authors report servers with **200 to 600 players** running fine at `1000`.

## Commands

| Command | What it does |
| --- | --- |
| `servermetrics.reloadcfg` | Reloads `Configuration.json`. Starts or stops collection based on `Enabled`. |
| `servermetrics.status` | Shows whether the module is ready, whether an upload is running, and how many records are waiting in the buffer. |

Both need server admin.

## What it collects

- Server framerate and frame time
- Memory and garbage collection
- Network traffic and packet loss, including per-message network updates
- Player counts (online, joining, queued) and entity count
- Per-player client performance and latency (if player averages are on)
- Hook time for each plugin and each Carbon module
- Time spent in invokes, RPC calls, work queues, server update and console commands

## Securing InfluxDB

::: danger Don't leave InfluxDB open
An unsecured InfluxDB can be read by anyone. Also note that RSM sends the database user and password in the request URL, so use HTTPS whenever traffic leaves your machine or private network.
:::

### Turn on authentication

1. Open `influxdb.conf` (usually in `/etc/influxdb/`).
2. In the `[http]` section, set:

   ```ini
   [http]
     auth-enabled = true
   ```

3. Restart InfluxDB:

   ```bash
   sudo systemctl restart influxdb
   ```

4. Open the InfluxDB shell with `influx` and create an admin user:

   ```sql
   CREATE USER admin_user WITH PASSWORD 'a-long-random-password' WITH ALL PRIVILEGES
   ```

5. Create a separate user with only write access for RSM.

### Turn on HTTPS

1. Get a certificate, for example from Let's Encrypt.
2. In the `[http]` section of `influxdb.conf`, set:

   ```ini
   [http]
     https-enabled = true
     https-certificate = "/path/to/certificate.pem"
     https-private-key = "/path/to/privatekey.pem"
   ```

3. Restart InfluxDB.

### Other good habits

- Only allow trusted IPs to reach the InfluxDB port (`8086` by default) in your firewall.
- Keep InfluxDB updated.
- Back up the database regularly.

## Related

- [What are modules?](/owners/modules/what-are-modules)
- [Profiler](/owners/features/profiler) for finding the cause of a slowdown once RSM shows you when it happens
