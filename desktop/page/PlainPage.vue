<script setup lang="ts">
/** For tools that are a part of a page on the site: a title, a few words and the tool. */
defineProps<{ title: string }>()
</script>

<template>
  <main>
    <h1>{{ title }}</h1>
    <p><slot name="about" /></p>
    <slot />
  </main>
</template>

<style scoped>
main {
  max-width: var(--page);
  margin: 0 auto;
  padding: 24px 20px 48px;
}

h1 {
  font-size: 22px;
}

main > p {
  margin: 4px 0 18px;
  color: var(--muted);
  font-size: 14px;
}

main > p :deep(a) {
  color: var(--text);
  text-decoration: underline;
}
</style>
