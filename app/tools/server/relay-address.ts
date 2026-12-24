/** Carbon's relay. relay/ in this repository is what runs there. */
export const RELAY: string = import.meta.env.VITE_RELAY || 'wss://panel.carbon-relay.workers.dev'
