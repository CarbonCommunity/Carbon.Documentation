---
title: Modules
description: The modules that ship with Carbon. What each one does, whether it is on, and how to turn it on.
---

<script setup>
import ModuleList from '@/reference/modules/ModuleList.vue'
</script>

# Modules

Modules are features that come with Carbon, like the admin panel or a whitelist. Some work right after you install Carbon. You turn on the others when you need them.

## Turn one on

Use the name of the module, without spaces. This is for the whitelist:

```console
c.setmodule Whitelist 1
```

Run it in the server console, then restart the server. A module turned on while the server runs can miss the parts Carbon only sets up at startup. `0` in place of `1` turns it off.

To see every module and whether it is on, run `c.modules`. You can also switch modules on the Modules tab of the [admin panel](/owners/admin-panel).

## For running your server

<ModuleList for="server" />

## For plugins

These are always on, in every edition. Players never see them until a plugin, or Carbon itself, opens one.

<ModuleList for="plugins" />

<For audience="developer">

How to call them is in [Use modules in a plugin](/devs/using-modules). To make your own, read [Write a module](/devs/writing-modules).

</For>

## Change a setting

Each module has a folder with a `config.json`, like `carbon/modules/Whitelist/config.json`. Every module page has a form that writes that file for you. After saving it, make Carbon read it again:

```console
c.reloadmodule Whitelist
```
