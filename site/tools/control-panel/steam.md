---
layout: app
title: Your Steam account
description: Sign in or out with Steam, and see what the tools on this site use your Steam ID for.
search: false
---

<script setup>
import SteamPage from '@/tools/server/SteamPage.vue'
</script>

<!-- Steam sends people back here from the Control Panel. Game servers only accept this address (SteamSignIn.cs), so it stays. -->

<ClientOnly>
<SteamPage />
</ClientOnly>
