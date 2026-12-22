---
title: Hooks
layout: wide
description: Every hook a Carbon plugin can use, when it runs, what it passes and what returning a value does.
---

<script setup>
import HookBrowser from '@/reference/hooks/HookBrowser.vue'
</script>

# Hooks

A hook is a method in your plugin that runs when something happens in the game. Name the method after the hook and Carbon calls it. [How hooks work](/devs/hooks)

<For edition="vanilla">

Most of these come with Oxide and are never called on Carbon Vanilla. See [which ones work there](/devs/hooks#hooks-that-work-on-vanilla).

</For>

<HookBrowser />
