/** What the numbers in a map's grids mean. */

export interface Layer {
  name: string
  /** Its place in the grid, or its bit for topologies. */
  index: number
  color: string
  about?: string
}

const list = (names: [name: string, color: string, about?: string][]): Layer[] => names.map(([name, color, about], index) => ({ name, color, about, index }))

export const GROUNDS = list([
  ['Dirt', '#8a6f4e'],
  ['Snow', '#e8eef2'],
  ['Sand', '#d8c08a'],
  ['Rock', '#8d8f94'],
  ['Grass', '#7d9a4a'],
  ['Forest', '#4d6b3a'],
  ['Stones', '#a3a08f'],
  ['Gravel', '#6f6a66'],
])

export const BIOMES = list([
  ['Arid', '#e0a84f'],
  ['Temperate', '#7fb35a'],
  ['Tundra', '#b98a5e'],
  ['Arctic', '#cfe3f0'],
  ['Jungle', '#2f8f5b'],
])

export const TOPOLOGIES: Layer[] = list([
  ['Field', '#b5cf6b', 'Open land. Many animals and collectibles spawn here.'],
  ['Cliff', '#a07d6a', 'Steep rock. Nothing grows on it.'],
  ['Summit', '#e0e0e0', 'Mountain tops.'],
  ['Beachside', '#e8d9a0', 'The land right behind a beach.'],
  ['Beach', '#f0c95c', 'Where players without a bag wake up, and barrels wash up.'],
  ['Forest', '#2f8f4e', 'Trees spawn here.'],
  ['Forestside', '#7fc08a', 'The edge of a forest.'],
  ['Ocean', '#2f6fbf', 'The sea. Boats and fish need it.'],
  ['Oceanside', '#6fa3dc', 'Land next to the sea.'],
  ['Decor', '#c39bd3', 'Has decoration on it, so nothing else spawns.'],
  ['Monument', '#e8553c', 'Part of a monument. Players can’t build here.'],
  ['Road', '#5c5c5c', 'Barrels, crates and road signs spawn along it.'],
  ['Roadside', '#9a9a9a', 'The strip next to a road.'],
  ['Swamp', '#6b7f3a', 'Wet, shallow ground.'],
  ['River', '#3fa7d6', 'Running fresh water.'],
  ['Riverside', '#93d1ea', 'Banks of a river.'],
  ['Lake', '#3a86c8', 'Standing fresh water.'],
  ['Lakeside', '#8fbfe6', 'The shore of a lake.'],
  ['Offshore', '#1d3f73', 'Deep sea, far from land.'],
  ['Rail', '#7a5a4a', 'Train tracks.'],
  ['Railside', '#b3927f', 'The strip next to train tracks.'],
  ['Building', '#d95f8c', 'Keeps spawns away from buildings on the map.'],
  ['Cliffside', '#c9ab9b', 'Ground around a cliff.'],
  ['Mountain', '#8e8ea8', 'High, steep land.'],
  ['Clutter', '#d1b06b', 'Has clutter on it, such as rocks.'],
  ['Alt', '#ff9ff3', 'Keeps the game from changing a place. Free for your own use.'],
  ['Tier 0', '#5fd38a', 'The easiest third of the map, with the poorest loot.'],
  ['Tier 1', '#f0b84a', 'The middle third.'],
  ['Tier 2', '#e8553c', 'The hardest third, with the best loot.'],
  ['Mainland', '#aab7a0', 'The big island, not the small ones around it.'],
  ['Hilltop', '#d7d7b0', 'Tops of hills.'],
])

export const topologyBit = (name: string) => 1 << TOPOLOGIES.find((x) => x.name === name)!.index

export const T = {
  Field: 1,
  Cliff: 1 << 1,
  Summit: 1 << 2,
  Beachside: 1 << 3,
  Beach: 1 << 4,
  Forest: 1 << 5,
  Forestside: 1 << 6,
  Ocean: 1 << 7,
  Oceanside: 1 << 8,
  Decor: 1 << 9,
  Monument: 1 << 10,
  Road: 1 << 11,
  Roadside: 1 << 12,
  Swamp: 1 << 13,
  River: 1 << 14,
  Riverside: 1 << 15,
  Lake: 1 << 16,
  Lakeside: 1 << 17,
  Offshore: 1 << 18,
  Rail: 1 << 19,
  Railside: 1 << 20,
  Building: 1 << 21,
  Cliffside: 1 << 22,
  Mountain: 1 << 23,
  Clutter: 1 << 24,
  Alt: 1 << 25,
  Tier0: 1 << 26,
  Tier1: 1 << 27,
  Tier2: 1 << 28,
  Mainland: 1 << 29,
  Hilltop: 1 << 30,
} as const

export const S = { Dirt: 0, Snow: 1, Sand: 2, Rock: 3, Grass: 4, Forest: 5, Stones: 6, Gravel: 7 } as const
export const B = { Arid: 0, Temperate: 1, Tundra: 2, Arctic: 3, Jungle: 4 } as const

/** A hex color as three numbers from 0 to 1. */
export const rgbOf = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
