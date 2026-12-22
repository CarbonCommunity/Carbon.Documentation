---
title: Launch switches
layout: wide
description: Options you add to the line that starts your Rust server, to move Carbon's folders or run commands at startup.
---

<script setup>
import SwitchTable from '@/reference/switches/SwitchTable.vue'
</script>

# Launch switches

Add these to the line that starts your server. Each one is followed by its value, in quotes if the value has spaces.

<For os="windows">

```bat
RustDedicated.exe -batchmode -carbon.scriptdir "D:\shared\plugins" +carbon.onserverinit "c.version|c.plugins"
```

</For>
<For os="linux">

```bash
./carbon.sh -batchmode -carbon.scriptdir "/srv/shared/plugins" +carbon.onserverinit "c.version|c.plugins"
```

</For>

Always put a value after a switch. Carbon takes the next word as the value, whatever it is. A normal install needs none of these.

<SwitchTable />
