const COLORS = ['#f0a03c', '#4fb3ff', '#ff6f91', '#7ddc6f', '#c48bff', '#ffd84d', '#3fd6c1', '#ff8a5c', '#a9b8ff']

/** The same person has the same color for everyone. */
export const colorOf = (id: number) => COLORS[id % COLORS.length]
