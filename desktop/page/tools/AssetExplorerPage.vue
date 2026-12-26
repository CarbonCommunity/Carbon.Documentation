<script setup lang="ts">
import AssetExplorer from '@/tools/asset-explorer/AssetExplorer.vue'
import { tellInUse } from '../tool'

tellInUse(true)
</script>

<template>
  <AssetExplorer />
</template>
