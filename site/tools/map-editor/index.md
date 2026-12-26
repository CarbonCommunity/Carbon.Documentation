---
layout: app
title: Map Editor
description: Make and change Rust maps in your browser. Shape the land, paint biomes, place prefabs, draw roads, and set up cargo ship routes, Bradleys and wiring for Carbon servers.
---

<script setup>
import { defineAsyncComponent, onMounted, ref } from 'vue'

const load = () => import('@/tools/map-editor/MapEditor.vue')
const MapEditor = defineAsyncComponent(load)
const isLoaded = ref(false)
onMounted(() => load().then(() => (isLoaded.value = true)))
</script>

<ClientOnly v-if="isLoaded">
<MapEditor />
</ClientOnly>

<div v-else class="intro prose">

# Map Editor

Make a Rust map or change one you have. Shape the land, paint the ground and its biomes, place any prefab of the game, draw roads, rails and rivers, and save the result as a `.map` file your server can load. The editor can also make a whole island from a size and a seed, with monuments, roads and everything else on it.

Walk around in your map to see how big things are, and open the doors you placed.

On a Carbon server, a map can also bring its own route for the cargo ship, places for Bradleys to patrol, wires between switches, doors and lights, loot, shops, and points where players start. [Use your own map](/owners/custom-maps) says how to load it.

Your maps stay on your computer. Nothing is uploaded.

## Make a new map by your own rules

Pick a size, a seed and a kind of land at the start, then **Create map**. For more say in it, open **Rules and monuments** first. It needs Rust's folder open.

- Switch rules on or off, or change them: how many monuments there are, how far apart they stand, on which biomes and ground, and how close together cliffs, rocks and wrecks are.
- Under **What it places**, leave out single prefabs, or change how many there are.
- Every change has an arrow beside it that brings back what the game has, for one value, one prefab or a whole rule. **Reset all** does it for everything.
- Save your rules under a name, or as a file for somebody else.

These rules are about what is in the map file. Ore, trees, animals and loot that a server spawns while it runs aren't part of it.

### Add your own monuments

1. Build the monument on any map, select everything in it, and save it as a prefab. Tick **With the land around it** to keep the shape and paint of the ground too.
2. In **Rules and monuments**, pick it under **Add one of your prefabs**.
3. Pick which monuments it is placed like, and how many you want. With **In place of**, it stands where one of the game's monuments would have been. Roads, rails and power lines can come in from each side.

### Use Rust's own generator

The [app for Windows](#use-it-without-internet) can also let Rust make the map. Pick a branch of Rust under **Made by**. Without changes to the rules, you get the map a server on that branch makes from the same size and seed. You see the island grow while Rust works on it, which takes about a minute.

This uses the same server as **Test in game**. The first time, the app downloads it: about 3 GB, and 9 GB on the disk for each branch.

### Compare two maps

**Compare two maps** at the start shows what is different between two map files: the land, the monuments that moved, are missing or are new, and how many there are of each object. In the app for Windows you can also pick two branches of Rust. It makes the same size and seed on both, so you see what an update changes.

## Edit a map with others

1. Open your map and pick **Share** at the top.
2. Pick **Make an invite link** and send the link to up to eight people.
3. Keep the page open. The others are connected to your computer, and the link works until you stop sharing.

You see each other as players on the map, where each of you is looking from or walking, with your names above. Press **Sign in with Steam** in **Share** to go by your Steam name and look the way you do in the game. [What it's used for](/steam). The others need Rust's folder open to see it, and see a plain figure without it. Pick a name in the list to go there.

Write to everyone under **Chat** in the same panel. While it is closed, **Share** at the top shows how many new messages there are. Messages aren't kept: people who join later don't see the earlier ones, and they are gone once you stop sharing or leave.

Everyone can change everything, and Ctrl Z only takes back what you did yourself. When two people change the same thing at once, the last change stays. If the connection ends, everyone keeps a copy of the map.

The map goes directly from your computer to theirs, so the people you share with can see your IP address, and you theirs. A small relay run by Carbon helps the computers find each other and never sees the map. To learn its own address, your browser asks a public server of Cloudflare or Google. Some company and mobile networks don't allow direct connections. Joining doesn't work there.

## Show Steam skins

Select one thing you placed, such as a box or a door, and type the number of a Steam skin into **Skin ID**. The map then shows that skin.

In the app for Windows, press **Browse** beside the number to choose from the skins on Steam's Workshop. The app finds the skins Steam already has on your computer, and downloads the others. The first download also gets SteamCMD, Steam's own download tool, which takes 180 MB. You don't have to sign in.

In the browser, the editor only shows skins Steam already has on your computer. Press **Choose folder** below the number once and pick `steamapps\workshop\content\252490`, in the folder Steam installs Rust to.

## Use it without internet

The editor is also an app for Windows. It works without internet, remembers Rust's folder even in Program Files, and keeps itself up to date.

1. [Download the app](https://github.com/CarbonCommunity/Carbon.Documentation/releases/latest/download/Carbon-Map-Editor.zip) and unzip it into a folder of its own, like one in your documents. In Program Files it can't update itself.
2. Open **Carbon Map Editor** in that folder. If Windows says it doesn't know the app, pick **More info**, then **Run anyway**.

There is nothing to install. To remove the app, delete the folder.

<noscript>

The editor runs in your browser and needs JavaScript.

</noscript>

</div>

<style scoped>
.intro {
  max-width: 46rem;
  margin: 0 auto;
  padding: 56px 24px;
}
</style>
