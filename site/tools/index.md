---
layout: page
title: Tools
description: Free tools for Rust servers in your browser. Run a server, draw interfaces, read profiler recordings and find servers that run Carbon.
---

<script setup>
import { sceneStyle } from '@/lib/scenes'
import { tools } from '@/nav'
import { DOWNLOAD } from '@/tools/map-editor/model/desktop'
</script>

# Tools

They run in your browser. Nothing to install, no account to make.

<ul class="tools">
  <li v-for="tool in tools" :key="tool.link">
    <a class="plain scene-link" :href="tool.link" :style="sceneStyle(tool.link)"><strong>{{ tool.text }}</strong><span>{{ tool.summary }}</span></a>
  </li>
</ul>

## Carbon Suite

All of these tools are also in one app for Windows. It works without internet, connects straight to your server, and opens `.map` files from your disk.

<a class="button primary" :href="DOWNLOAD">Download Carbon Suite</a>

1. Unzip it into a folder of its own, like one in your documents. In Program Files it can't update itself.
2. Open **Carbon Suite** in that folder. If Windows says it doesn't know the app, pick **More info**, then **Run anyway**.

There is nothing to install. When a new version is out, the app says so at the top right, and you decide whether to take it. To get new versions without a click, press the version there and turn on **Update automatically**. To remove the app, delete the folder.

## More

Looking for item names, prefabs or the game’s own commands? Those are on [Rustlas](https://rustlas.com/public/items).

<style scoped>
.tools {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin: 32px 0;
  padding: 0;
  list-style: none;
}

.tools li {
  margin: 0;
}

.tools a {
  display: grid;
  align-content: end;
  height: 100%;
  min-height: 190px;
  padding: 22px 24px;
}

.tools strong {
  font-size: 22px;
  font-stretch: 110%;
  font-weight: 640;
}

.tools a:hover strong {
  color: var(--ember-hover);
}

.tools span {
  max-width: 34ch;
  color: var(--muted);
  line-height: 1.5;
}

@media (max-width: 900px) {
  .tools {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 600px) {
  .tools {
    grid-template-columns: 1fr;
  }

  .tools a {
    min-height: 140px;
  }
}
</style>
