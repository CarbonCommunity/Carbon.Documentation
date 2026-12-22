---
layout: page
title: Tools
description: Free tools for Rust servers in your browser. Run a server, draw interfaces, read profiler recordings and find servers that run Carbon.
---

<script setup>
import { tools } from '@/nav'
</script>

# Tools

They run in your browser. Nothing to install, no account to make.

<ul class="tools">
  <li v-for="tool in tools" :key="tool.link">
    <a class="plain" :href="tool.link">{{ tool.text }}</a>
    <span>{{ tool.summary }}</span>
  </li>
</ul>

Looking for item names, prefabs or the game’s own commands? Those are on [Rustlas](https://rustlas.com/public/items).

<style scoped>
.tools {
  margin-top: 32px;
  padding: 0;
  border-top: 1px solid var(--line);
  list-style: none;
}

.tools li {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: 4px 24px;
  margin: 0;
  padding: 16px 0;
  border-bottom: 1px solid var(--line);
  color: var(--muted);
}

.tools a {
  color: var(--text);
  font-size: 18px;
  font-weight: 620;
}

.tools a:hover {
  color: var(--ember-hover);
}

@media (max-width: 600px) {
  .tools li {
    grid-template-columns: 1fr;
  }
}
</style>
