/** Something to show on the map or not. The 3D map of the Control Panel has some of the same ones. */
export type ViewId = 'grid' | 'contours' | 'labels' | 'growth' | 'spawns' | 'zones' | 'water'

export interface View<Id extends ViewId = ViewId> {
  id: Id
  name: string
  /** As people read it: "Shift S". */
  key?: string
  about: string
  isOff?: boolean
}

/** As far as volumes can be drawn (m). From here on it means all of them. */
export const FAR_ZONES = 5000

/** What the map shows, with Shift. */
export const VIEWS: (View & { key: string })[] = [
  { id: 'grid', name: 'Map squares', key: 'Shift S', about: 'The squares of the map in the game, A0 and so on' },
  { id: 'contours', name: 'Height lines', key: 'Shift H', about: 'Lines along places of the same height' },
  { id: 'labels', name: 'Monument names', key: 'Shift N', about: 'The names of monuments, over the map' },
  { id: 'water', name: 'Water', key: 'Shift W', about: 'The sea, lakes and rivers. Without it the ground below shows, to look at and to work on' },
  { id: 'growth', name: 'Trees and bushes', key: 'Shift T', about: 'What a server grows by itself, by the game’s own rules. It isn’t saved in the map' },
  { id: 'spawns', name: 'Map entities', key: 'Shift E', about: 'What a server spawns by itself: crates, barrels, guards, doors, recyclers, ore and junk piles. In monuments they have the game’s own places, elsewhere it’s where they are likely. Mannequins stand in for people. It isn’t saved in the map' },
  { id: 'zones', name: 'Volumes and triggers', key: 'Shift V', about: 'What nobody sees in the game, such as radiation and no building. Those of what is selected always show' },
]
