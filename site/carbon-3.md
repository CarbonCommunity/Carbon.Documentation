---
layout: landing
title: Carbon 3.0
description: What is new in Carbon 3.0, what Carbon Vanilla is, how Carbon runs on Rust's new engine, and what you have to do.
---

<script setup>
import CarbonThree from './.vitepress/theme/three/CarbonThree.vue'
</script>

<CarbonThree>
<template #carbon>

<!-- only: carbon -->
```cs
namespace Carbon.Plugins;

[Info("Medic", "You", "1.0.0")]
public class Medic : CarbonPlugin // [!code highlight]
{
	private void OnServerInitialized()
	{
		timer.Every(600f, Remind); // [!code highlight]
	}

	private void Remind()
	{
		foreach (BasePlayer player in BasePlayer.activePlayerList)
		{
			player.ChatMessage("Hurt? Type /heal");
		}
	}

	[ChatCommand("heal"), Permission("medic.heal")] // [!code highlight]
	private void HealCommand(BasePlayer player, string command, string[] args)
	{
		player.Heal(100f);
	}
}
```

</template>
<template #vanilla>

```cs
using Carbon.Components; // [!code highlight]

namespace Carbon.Plugins;

[Info("Medic", "You", "1.0.0")]
public class Medic : VanillaPlugin // [!code highlight]
{
	private Scheduler.Delay _reminder; // [!code highlight]

	private void OnServerInitialized()
	{
		_reminder = Community.Runtime.Scheduler.Every(600f, Remind); // [!code highlight]
	}

	private void Unload() => _reminder?.Destroy(); // [!code highlight]

	private void Remind()
	{
		foreach (BasePlayer player in BasePlayer.activePlayerList)
		{
			player.ChatMessage("Hurt? Type /heal");
		}
	}

	[ChatCommand("heal"), Access("medic.heal")] // [!code highlight]
	private void HealCommand(BasePlayer player, string command, string[] args)
	{
		player.Heal(100f);
	}
}
```

</template>
</CarbonThree>
