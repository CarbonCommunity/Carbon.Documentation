<script setup lang="ts">
interface Person {
  name: string
  /** File in public/team, without .webp */
  photo: string
  does?: string
  links?: Partial<Record<'GitHub' | 'Codefling' | 'X' | 'YouTube', string>>
}

const github = (name: string) => `https://github.com/${name}`
const codefling = (name: string) => `https://codefling.com/${name}`

const groups: { title: string; people: Person[] }[] = [
  {
    title: 'Running Carbon',
    people: [
      { name: 'Raul', photo: 'Raul', does: 'Creator', links: { GitHub: github('raulssorban'), Codefling: codefling('raul'), X: 'https://twitter.com/raulssorban' } },
      { name: 'Death', photo: 'Death', does: 'Producer', links: { GitHub: github('Deathicated'), Codefling: codefling('death') } },
      { name: 'Evora', photo: 'evs-ptr', does: 'Developer', links: { GitHub: github('evs-ptr') } },
      { name: 'MalS', photo: 'MalS', does: 'Moderator', links: { Codefling: codefling('mals') } },
      { name: 'Bubbafett', photo: 'Bubbafett', does: 'Documentation', links: { GitHub: github('bubbafett5611'), Codefling: codefling('bubbafett') } },
      { name: 'Goo', photo: 'Goo', does: 'Documentation', links: { GitHub: github('purnellbp'), Codefling: codefling('goo_') } },
    ],
  },
  {
    title: 'Contributors',
    people: [
      { name: 'Patrette', photo: 'Patrette', links: { Codefling: codefling('patrette') } },
      { name: 'ThePitereq', photo: 'ThePitereq', links: { GitHub: github('ThePitereq'), Codefling: codefling('thepitereq') } },
      { name: 'DezLife', photo: 'DezLife', links: { GitHub: github('DezLife'), Codefling: codefling('dezlife') } },
      { name: 'Kulltero', photo: 'Kulltero', links: { GitHub: github('Kulltero'), Codefling: codefling('Kulltero') } },
      { name: 'JakeRich', photo: 'JakeRich', links: { GitHub: github('Jake-Rich') } },
      { name: 'Grimston', photo: 'Grimston', links: { GitHub: github('Grimston'), Codefling: codefling('grimston') } },
      { name: 'BillyJoe', photo: 'BillyJoe', links: { GitHub: github('TravisDevLife'), Codefling: codefling('Billy-Joe') } },
      { name: 'Farkas', photo: 'Farkas', links: { GitHub: github('farkas1121'), Codefling: codefling('farkas') } },
      { name: 'Kopter', photo: 'Kopter', links: { GitHub: github('kop7er'), Codefling: codefling('kopter') } },
      { name: 'Hizen', photo: 'Hizen', links: { GitHub: github('hizenxyz'), Codefling: codefling('hizenxyz') } },
      { name: 'Whispers88', photo: 'Whispers88', links: { GitHub: github('Whispers88'), Codefling: codefling('Whispers88') } },
    ],
  },
  {
    title: 'Testing and thanks',
    people: [
      { name: 'UKN', photo: 'UKN' },
      { name: 'RustySpoon', photo: 'RustySpoon' },
      { name: 'Rust Admin Academy', photo: 'RAA', links: { YouTube: 'https://www.youtube.com/@srtbull' } },
      { name: 'Facepunch Studios', photo: 'FP' },
    ],
  },
]
</script>

<template>
  <section v-for="(group, index) in groups" :key="group.title" :class="{ lead: index === 0 }">
    <h2>{{ group.title }}</h2>
    <ul class="people">
      <li v-for="person in group.people" :key="person.name">
        <img :src="`/team/${person.photo}.webp`" alt="" width="72" height="72" loading="lazy" />
        <div>
          <strong>{{ person.name }}</strong>
          <span v-if="person.does">{{ person.does }}</span>
          <p v-if="person.links">
            <a v-for="(url, site) in person.links" :key="site" :href="url" target="_blank" rel="noopener" :aria-label="`${person.name} on ${site}`">{{ site }}</a>
          </p>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.prose .people {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 22px 24px;
  margin-top: 24px;
  padding: 0;
  list-style: none;
}

.prose .lead .people {
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 28px;
}

.people li {
  display: flex;
  gap: 14px;
  align-items: center;
  margin: 0;
}

.people img {
  flex: none;
  width: 48px;
  height: 48px;
  margin: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--raised);
  object-fit: cover;
}

.lead .people img {
  width: 72px;
  height: 72px;
}

strong,
span {
  display: block;
  line-height: 1.4;
}

.lead strong {
  font-size: 18px;
}

span {
  color: var(--muted);
  font-size: 14.5px;
}

.prose .people p {
  display: flex;
  gap: 12px;
  margin-top: 2px;
  font-size: 13.5px;
  line-height: 1.5;
}

.prose p a:not(.plain, .button) {
  color: var(--faint);
  text-decoration-color: var(--line-strong);
}

.prose p a:not(.plain, .button):hover {
  color: var(--text);
}
</style>
