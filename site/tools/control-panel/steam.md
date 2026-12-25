---
layout: app
title: Signing in with Steam
description: What the tools on this site use your Steam ID for, and where it goes.
search: false
---

<script setup>
import SteamPage from '@/tools/server/SteamPage.vue'
</script>

<!-- Steam sends people back here from the Control Panel. Game servers only accept this address (SteamSignIn.cs), so it stays. -->

<ClientOnly>
<SteamPage />
</ClientOnly>
