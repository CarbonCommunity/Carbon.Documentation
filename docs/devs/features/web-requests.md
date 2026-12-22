---
title: Web Requests
description: Send HTTP requests from your plugin with the webrequest API, using callbacks or async/await.
---

# Web Requests

The `webrequest` API sends HTTP requests (GET, POST, PUT, PATCH, DELETE) from your plugin without blocking the server. Use it to talk to Discord webhooks, your own website, or any REST API.

It's the same API as Oxide's. Carbon adds `async`/`await` versions on top.

## Quick start

```csharp
using Oxide.Core.Libraries;

namespace Carbon.Plugins;

[Info("StatusCheck", "You", "1.0.0")]
public class StatusCheck : CarbonPlugin
{
    private void OnServerInitialized()
    {
        webrequest.Enqueue("https://api.example.com/status", null, (code, response) =>
        {
            if (code != 200)
            {
                PrintError($"Request failed with code {code}");
                return;
            }

            Puts($"Status: {response}");
        }, this, RequestMethod.GET);
    }
}
```

The callback gets the HTTP status code and the response body as a string.

## Enqueue

```csharp
webrequest.Enqueue(url, body, callback, owner, method, headers, timeout);
```

| Parameter | Type | Default | What it is |
| --- | --- | --- | --- |
| `url` | `string` | | The address to call. |
| `body` | `string` | | The request body. Pass `null` for GET. |
| `callback` | `Action<int, string>` | | Runs when the request finishes: status code and response text. |
| `owner` | `Plugin` | | Your plugin. Pass `this`. |
| `method` | `RequestMethod` | `GET` | `GET`, `POST`, `PUT`, `PATCH` or `DELETE`. |
| `headers` | `Dictionary<string, string>` | `null` | Extra request headers. |
| `timeout` | `float` | `0` | Seconds. `0` uses the default of 30 seconds. |
| `decompressionMethod` | `DecompressionMethods` | `None` | Set to `GZip` or `Deflate` to unpack compressed responses. |

`Enqueue` returns the `WebRequest` object. You can read `ResponseCode`, `ResponseDuration` and `ResponseError` from it after it finishes.

## POST with JSON

Non-GET requests send `Content-Type: application/x-www-form-urlencoded` by default. Set the header yourself when you send JSON.

```csharp
private void SendReport(object payload)
{
    var body = JsonConvert.SerializeObject(payload);
    var headers = new Dictionary<string, string>
    {
        ["Content-Type"] = "application/json"
    };

    webrequest.Enqueue("https://api.example.com/report", body, (code, response) =>
    {
        if (code < 200 || code >= 300)
        {
            PrintError($"Report failed ({code}): {response}");
            return;
        }

        Puts("Report sent.");
    }, this, RequestMethod.POST, headers);
}
```

## Headers and authentication

```csharp
var headers = new Dictionary<string, string>
{
    ["Authorization"] = "Bearer " + config.ApiToken
};

webrequest.Enqueue("https://api.example.com/private", null, (code, response) => Puts(response), this, RequestMethod.GET, headers);
```

::: tip
Don't hard-code tokens. Keep them in your config, and protect them with the [Vault](/devs/features/vault) on Carbon.
:::

## Timeouts

Pass the timeout in seconds as the last argument. `0` (the default) means 30 seconds.

```csharp
webrequest.Enqueue("https://api.example.com/slow", null, (code, response) => Puts(response), this, RequestMethod.GET, null, 10f);
```

## Binary responses

Use `EnqueueData` to get the response as a `byte[]`, for example to download an image. For POST, PUT, PATCH or DELETE, always pass a body (use `""` if you have none): a `null` body fails the request with code `0`.

```csharp
webrequest.EnqueueData("https://example.com/logo.png", null, (code, bytes) =>
{
    if (code == 200 && bytes != null)
    {
        Puts($"Downloaded {bytes.Length} bytes.");
    }
}, this);
```

## Async / await (Carbon only)

`EnqueueAsync` and `EnqueueDataAsync` take the same arguments, but return a `Task` you can `await`. The task finishes after your callback has run.

```csharp
private async void OnServerInitialized()
{
    var request = await webrequest.EnqueueAsync("https://api.example.com/init", null, (code, response) =>
    {
        Puts($"Init response ({code}): {response}");
    }, this);

    Puts($"Done in {request.ResponseDuration.TotalMilliseconds:0} ms.");
}
```

These methods don't exist in Oxide. If your plugin must also run on Oxide, wrap them in `#if CARBON`:

```csharp
private void OnServerInitialized()
{
#if CARBON
    _ = InitAsync();
#else
    webrequest.Enqueue("https://api.example.com/init", null, OnInit, this);
#endif
}

#if CARBON
private async System.Threading.Tasks.Task InitAsync()
{
    await webrequest.EnqueueAsync("https://api.example.com/init", null, OnInit, this);
}
#endif

private void OnInit(int code, string response)
{
    if (code == 200) Puts($"Init OK: {response}");
}
```

See [Conditionals](/devs/features/conditionals) for more on `#if CARBON`.

## Handling errors

- Always check `code` before you use the response.
- If the server can't be reached (DNS failure, timeout, refused connection), `code` is `0` and the response is empty.
- If the server answers with an error (for example `404` or `500`), `code` is that status and the response is the error body.
- Exceptions thrown inside your callback are caught and logged. They don't crash the server.

## Method reference

| Method | Oxide | Carbon | Notes |
| --- | :---: | :---: | --- |
| `Enqueue(url, body, callback, owner, method, headers, timeout)` | Yes | Yes | Use this for every request. |
| `EnqueueData(...)` | No | Yes | Same, with a `byte[]` response. |
| `EnqueueAsync(...)` | No | Yes | Awaitable `Enqueue`. |
| `EnqueueDataAsync(...)` | No | Yes | Awaitable `EnqueueData`. |
| `EnqueueGet` / `EnqueuePost` / `EnqueuePut` | Yes | Yes | Obsolete. They call `Enqueue`. Use `Enqueue` in new code. |

## For server owners

Carbon sends every request with its own User-Agent. If the machine has more than one IP address, set `WebRequestIp` in `carbon/config.json` (or in the Admin module's Carbon tab) to choose which one outgoing requests use.

::: info Carbon 3.0
`webrequest` moves to the Oxide package. `CarbonPlugin` and `RustPlugin` keep it unchanged. Plugins based on `VanillaPlugin` don't have it; use `System.Net.Http.HttpClient` or your own wrapper. [Learn more](/devs/project/carbon-3-migration)
:::

## Related

- [Timers](/devs/features/timers)
- [Vault](/devs/features/vault)
- [Conditionals](/devs/features/conditionals)
