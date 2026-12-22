---
title: Web requests
description: Get and send data over HTTP without stopping the server, from any edition of Carbon.
---

# Web requests

<For edition="carbon minimal">

```cs
using Oxide.Core.Libraries;

namespace Carbon.Plugins;

[Info("Status", "You", "1.0.0")]
public class Status : CarbonPlugin
{
	[ConsoleCommand("status.check"), AuthLevel(2)]
	private void CheckCommand(ConsoleSystem.Arg arg)
	{
		webrequest.Enqueue("https://api.github.com/repos/CarbonCommunity/Carbon", null, (code, body) =>
		{
			if (code != 200)
			{
				PrintWarning($"No luck: {code}");
				return;
			}

			Puts($"Got {body.Length} characters");
		}, this, RequestMethod.GET, timeout: 10f);
	}
}
```

The server goes on while the request is under way. Your code runs on the main thread when the answer is in, so you can use players and entities there.

| `code` | Means |
| --- | --- |
| 200 to 299 | It worked, and `body` has the answer |
| 400 and up | The other side refused. `body` has its explanation, if it sent one |
| 0 | No answer: wrong address, no connection, or it took too long |

If you give no timeout, it waits 30 seconds. A request without an answer is logged for you, with the reason where the dots are:

```console
Failed executing 'GET' webrequest [response] (https://example.com/api) (...)
```

## Read JSON

Describe the parts you need as a class. Anything else in the answer is ignored.

```cs
using Newtonsoft.Json;

private class Repository
{
	[JsonProperty("stargazers_count")]
	public int Stars;
}

private void ShowStars()
{
	webrequest.Enqueue("https://api.github.com/repos/CarbonCommunity/Carbon", null, (code, body) =>
	{
		if (code == 200)
		{
			Repository repository = JsonConvert.DeserializeObject<Repository>(body);
			Puts($"{repository.Stars} stars");
		}
	}, this);
}
```

## Send JSON

Set the content type yourself. Without it the request says it carries a web form, and most APIs refuse it.

```cs
using System.Collections.Generic;
using Newtonsoft.Json;
using Oxide.Core.Libraries;

private void Report(BasePlayer player)
{
	string body = JsonConvert.SerializeObject(new { name = player.displayName, id = player.UserIDString });

	Dictionary<string, string> headers = new()
	{
		["Content-Type"] = "application/json",
		["Authorization"] = "Bearer your-token"
	};

	webrequest.Enqueue("https://example.com/api/players", body, (code, answer) =>
	{
		Puts($"Reported: {code}");
	}, this, RequestMethod.POST, headers);
}
```

`GET`, `POST`, `PUT`, `PATCH` and `DELETE` are there. Keep real tokens in the [vault](/devs/vault).

## The answer can come late

Ten seconds later the player may have left and your plugin may have been unloaded. The callback runs either way:

```cs
private void Check(BasePlayer player)
{
	webrequest.Enqueue($"https://example.com/vip/{player.UserIDString}", null, (code, body) =>
	{
		if (!IsLoaded || player == null || !player.IsConnected)
		{
			return;
		}

		player.ChatMessage(code == 200 ? "Welcome back, VIP." : "Welcome back.");
	}, this);
}
```

For images and other files, `webrequest.EnqueueData` gives you a `byte[]` instead of text.

</For>
<For edition="vanilla">

The `webrequest` helper belongs to the Oxide package. Unity brings its own, which you run in a coroutine:

```cs
using System.Collections;
using UnityEngine.Networking;

namespace Carbon.Plugins;

[Info("Status", "You", "1.0.0")]
public class Status : VanillaPlugin
{
	[ConsoleCommand("status.check"), AuthLevel(2)]
	private void CheckCommand(ConsoleSystem.Arg arg)
	{
		persistence.StartCoroutine(Check());
	}

	private IEnumerator Check()
	{
		using UnityWebRequest request = UnityWebRequest.Get("https://api.github.com/repos/CarbonCommunity/Carbon");
		request.timeout = 10;
		request.SetRequestHeader("User-Agent", "Status");

		yield return request.SendWebRequest();

		if (request.result != UnityWebRequest.Result.Success)
		{
			PrintWarning($"No luck: {request.responseCode} {request.error}");
			yield break;
		}

		Puts($"Got {request.downloadHandler.text.Length} characters");
	}
}
```

The server goes on while the request is under way, and the code after `yield return` runs on the main thread. Because the coroutine is started on `persistence`, it stops when your plugin unloads.

## Send JSON

```cs
using System.Collections;
using System.Text;
using Newtonsoft.Json;
using UnityEngine.Networking;

private IEnumerator Report(BasePlayer player)
{
	string body = JsonConvert.SerializeObject(new { name = player.displayName, id = player.UserIDString });

	using UnityWebRequest request = new("https://example.com/api/players", "POST");
	request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
	request.downloadHandler = new DownloadHandlerBuffer();
	request.SetRequestHeader("Content-Type", "application/json");
	request.timeout = 10;

	yield return request.SendWebRequest();

	Puts($"Reported: {request.responseCode}");
}
```

A player can leave while you wait. Check `player != null && player.IsConnected` after the `yield` before you write to them. Keep tokens in the [vault](/devs/vault).

</For>

## Don't ask too often

One request for each player who joins is fine. One for each hit is not: many APIs block you, and answers pile up. Collect what you have and send it every minute with a [timer](/devs/timers).
