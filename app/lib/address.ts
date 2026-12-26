/**
 * Changes the address without opening anything. The router keeps its own copy of the address in the history
 * and would bring back the old one on the way back, so that is changed too.
 */
export function replaceAddress(address: string) {
  history.replaceState({ ...history.state, current: address }, '', address)
}
