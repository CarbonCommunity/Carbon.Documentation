/**
 * Zones, pictures on signs, settings and routes of NPCs, reports from a server, and taking over what RustEdit left in a map, need a Carbon that isn't released yet. With an
 * older one they'd do nothing on a server, and a map would lose its RustEdit data for it. So they only show while
 * working on the editor.
 */
export const HAS_NEXT_CARBON = !!import.meta.dev
