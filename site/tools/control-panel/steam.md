---
layout: app
title: Signing in
description: Steam sends you back here after you sign in to the Control Panel.
search: false
---

<script setup>
import SteamReturn from '@/tools/control-panel/SteamReturn.vue'
</script>

<ClientOnly>
<SteamReturn />
</ClientOnly>
