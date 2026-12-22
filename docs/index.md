---
layout: home

hero:
  name: "Carbon"
  text: "Modding Framework"
  tagline: A fast modding framework for Rust servers. It runs your Oxide plugins, keeps itself up to date, and comes with an in-game admin panel.
  actions:
    - theme: brand
      text: Get Carbon
      link: /owners/installing-carbon
    - theme: alt
      text: Server Owners
      link: /owners/getting-started
    - theme: alt
      text: Developers
      link: /devs/
    - theme: alt
      text: Hooks
      link: /references/hooks/
    - theme: alt
      text: Discord
      link: https://discord.gg/carbonmod

features:
  - title: Runs Oxide Plugins
    details: Most Oxide plugins work on Carbon without changes. Moving a server over takes a few steps. <a class="textLink" href="/owners/oxide-porting">Learn more</a>
    icon: 🎯
  - title: Hooks Only When Needed
    details: Most hooks are patched into the game only when a loaded plugin uses them. Hooks that no plugin uses are never patched in. <a class="textLink" href="/references/hooks/">Learn more</a>
    icon: 🪝
  - title: Updates Itself
    details: On startup, Carbon checks for a newer build of the same release type (for example production or edge) and for updated hooks. You can turn this off in the config. <a class="textLink" href="/owners/auto-updates">Learn more</a>
    icon: 🔄
  - title: Plugin Hot Reload
    details: Carbon watches your plugins folder. Save a plugin and it recompiles and reloads on its own, with no server restart.
    icon: 🔥
  - title: In-Game Admin Panel
    details: Manage plugins, permissions, players, config and the profiler from an in-game panel. <a class="textLink" href="/owners/modules/admin-module">Learn more</a>
    icon: ⚙️
  - title: Developer Docs
    details: Write plugins, use Carbon's APIs, or work on Carbon itself. Guides, code samples and a full project overview. <a class="textLink" href="/devs/">Learn more</a>
    icon: 🧑‍💻
---

<script setup>
import { VPTeamMembers } from 'vitepress/theme'
import { onMounted } from 'vue'

onMounted(() => {
  const rnd = Math.random()
  if (rnd > 0.1169 / 100) {
    return
  }
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_TEXT,
    null,
    false
  )

  const replacements = {
    'c#': '👀#',
    'carbon': 'Yarbon',
    'oxide': 'Rexide',
    'rust': 'Rust🦀',
    'best': 'beast',
    'modding': 'Modden',
    'framework': 'Fremwerk',
    'codefling': 'coolfling'
  }

  const pattern = new RegExp(Object.keys(replacements).join('|'), 'gi')
  
  let node
  while (node = walker.nextNode()) {
    node.textContent = node.textContent.replace(pattern, match => {
      const key = match.toLowerCase()
      return replacements[key]
    })
  }
})
const mainMembers = [
  {
    avatar: '/team/Raul.webp',
    name: 'Raul',
    title: 'Creator',
    links: [
      { icon: 'github', link: 'https://github.com/raulssorban' },
      { icon: 'twitter', link: 'https://twitter.com/raulssorban' },
      { icon: 'cf', link: 'https://codefling.com/raul' }
    ]
  },
  {
    avatar: '/team/Death.webp',
    name: 'Death',
    title: 'Producer',
    links: [
      { icon: 'github', link: 'https://github.com/Deathicated' },
      { icon: 'cf', link: 'https://codefling.com/death' }
    ]
  },
  {
    avatar: '/team/evs-ptr.webp',
    name: 'Evora',
    title: 'Developer',
    links: [
      { icon: 'github', link: 'https://github.com/evs-ptr' }
    ]
  },
  {
    avatar: '/team/MalS.webp',
    name: 'MalS',
    title: 'Moderator',
    links: [
      { icon: 'cf', link: 'https://codefling.com/mals' }
    ]
  }
]

const docsMembers = [
  {
    avatar: '/team/Bubbafett.webp',
    name: 'Bubbafett',
    title: 'Documentation',
    links: [
      { icon: 'github', link: 'https://github.com/bubbafett5611' },
      { icon: 'cf', link: 'https://codefling.com/bubbafett' }
    ]
  },
  {
    avatar: '/team/Goo.webp',
    name: 'Goo',
    title: 'Documentation',
    links: [
      { icon: 'github', link: 'https://github.com/purnellbp' },
      { icon: 'cf', link: 'https://codefling.com/goo_' }
    ]
  }
]

const contributorMembers = [
  {
    avatar: '/team/Patrette.webp',
    name: 'Patrette',
    title: 'Contributor',
    links: [
      { icon: 'cf', link: 'https://codefling.com/patrette' }
    ]
  },
  {
    avatar: '/team/ThePitereq.webp',
    name: 'ThePitereq',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/ThePitereq' },
      { icon: 'cf', link: 'https://codefling.com/thepitereq' }
    ]
  },
  {
    avatar: '/team/DezLife.webp',
    name: 'DezLife',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/DezLife' },
      { icon: 'cf', link: 'https://codefling.com/dezlife' }
    ]
  },
  {
    avatar: '/team/Kulltero.webp',
    name: 'Kulltero',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/Kulltero' },
      { icon: 'cf', link: 'https://codefling.com/Kulltero' }
    ]
  },
  {
    avatar: '/team/JakeRich.webp',
    name: 'JakeRich',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/Jake-Rich' }
    ]
  },
  {
    avatar: '/team/Grimston.webp',
    name: 'Grimston',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/Grimston' },
      { icon: 'cf', link: 'https://codefling.com/grimston' }
    ]
  },
  {
    avatar: '/team/BillyJoe.webp',
    name: 'BillyJoe',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/TravisDevLife' },
      { icon: 'cf', link: 'https://codefling.com/Billy-Joe' }
    ]
  },
  {
    avatar: '/team/Farkas.webp',
    name: 'Farkas',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/farkas1121' },
      { icon: 'cf', link: 'https://codefling.com/farkas' }
    ]
  },
  {
    avatar: '/team/Kopter.webp',
    name: 'Kopter',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/kop7er' },
      { icon: 'cf', link: 'https://codefling.com/kopter' }
    ]
  },
  {
    avatar: '/team/Hizen.webp',
    name: 'Hizen',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/hizenxyz' },
      { icon: 'cf', link: 'https://codefling.com/hizenxyz' }
    ]
  },
  {
    avatar: '/team/Whispers88.webp',
    name: 'Whispers88',
    title: 'Contributor',
    links: [
      { icon: 'github', link: 'https://github.com/Whispers88' },
      { icon: 'cf', link: 'https://codefling.com/Whispers88' }
    ]
  }
]

const qaMembers = [
  {
    avatar: '/team/UKN.webp',
    name: 'UKN',
    title: 'Communication',
  },
  {
    avatar: '/team/RustySpoon.webp',
    name: 'RustySpoon',
    title: 'Communication',
  },
  {
    avatar: '/team/RAA.webp',
    name: 'Rust Admin Academy',
    title: 'Communication',
    links: [
      { icon: 'youtube', link: 'https://www.youtube.com/@srtbull' }
    ]
  },
  {
    avatar: '/team/FP.webp',
    name: 'Facepunch Studios',
    title: 'Communication',
  }
]

</script>

<h1 style="padding-top: 40px;">Our Team</h1>

<VPTeamMembers size="small" :members=mainMembers />

<h2>Docs</h2>
<VPTeamMembers size="small" :members=docsMembers />

<h2>Contributors</h2>
<VPTeamMembers size="small" :members=contributorMembers />

<h2>QA & Special Thanks</h2>
<VPTeamMembers size="small" :members=qaMembers />
