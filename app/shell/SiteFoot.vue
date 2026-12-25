<script setup lang="ts">
import meta from '../../data/meta.json'

const columns = [
  { title: 'Server owners', links: [['Install Carbon', '/owners/install'], ['Move from Oxide', '/owners/from-oxide'], ['Fix a problem', '/owners/troubleshooting']] },
  { title: 'Developers', links: [['First plugin', '/devs/first-plugin'], ['API reference', '/api/'], ['Hook list', '/references/hooks/']] },
  { title: 'Project', links: [['Carbon 3.0', '/carbon-3'], ['Release notes', '/references/release-notes/'], ['Commits', '/references/commits/'], ['News', '/news/'], ['Team', '/team'], ['Your Steam account', '/steam']] },
  { title: 'Community', links: [['Discord', 'https://discord.gg/carbonmod'], ['GitHub', 'https://github.com/CarbonCommunity'], ['YouTube', 'https://www.youtube.com/@carbonmodgg'], ['Codefling', 'https://codefling.com']] },
] as const

const synced = new Date(meta.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
</script>

<template>
  <footer>
    <div class="inner">
      <div v-for="column in columns" :key="column.title">
        <h2>{{ column.title }}</h2>
        <a v-for="[text, link] in column.links" :key="link" :href="link" :target="link.startsWith('http') ? '_blank' : undefined" :rel="link.startsWith('http') ? 'noopener' : undefined">{{ text }}</a>
      </div>
    </div>
    <p>
      Reference data read from Carbon’s source at
      <a :href="`https://github.com/CarbonCommunity/Carbon/commit/${meta.commit}`" target="_blank" rel="noopener"
        ><code>{{ meta.commit.slice(0, 8) }}</code></a
      >, {{ synced }}. Carbon is free software under the GNU GPL v3. Rust is a trademark of Facepunch Studios.
    </p>
  </footer>
</template>

<style scoped>
footer {
  margin-top: 120px;
  padding: 48px 24px 40px;
  border-top: 1px solid var(--line);
}

.inner,
p {
  max-width: calc(var(--page) - 48px);
  margin-inline: auto;
}

.inner {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 32px 24px;
}

h2 {
  margin-bottom: 8px;
  font-size: 14px;
  letter-spacing: 0;
}

.inner a {
  display: block;
  padding: 3px 0;
  color: var(--muted);
  font-size: 14.5px;
}

.inner a:hover {
  color: var(--text);
}

p {
  margin-top: 44px;
  color: var(--faint);
  font-size: 13.5px;
}

p a {
  color: var(--muted);
}
</style>
