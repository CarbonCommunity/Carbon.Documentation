import { isServerId } from '../server/relay'
import type { SavedServer } from '../server/servers'

export type Target = Pick<SavedServer, 'Address' | 'Password' | 'Secure' | 'Bridge' | 'Relay'>

/** Bridge only with an account from before signing in with Steam. */
export const usesPassword = (target: Target) => !target.Bridge || target.Password !== ''

export const usesRelay = (target: Target) => target.Bridge && target.Relay

const isLocal = (address: string) => /^(localhost|127(\.\d+){3}|\[::1\])(:|$)/i.test(address)

/** The page is encrypted and the connection wouldn't be, which browsers refuse unless the server is this computer. */
export const isBlocked = (target: Target) => location.protocol === 'https:' && !usesRelay(target) && !target.Secure && !isLocal(target.Address)

/** People paste whole links. The panel only wants what is between `ws://` and the first slash. */
export const cleanAddress = (text: string) => text.trim().replace(/^\w+:\/\//, '').replace(/\/.*$/, '')

/** What can be seen to be wrong before trying. */
export function warningsFor(target: Target) {
  const warnings: string[] = []
  const address = cleanAddress(target.Address)
  if (usesRelay(target)) {
    if (address && !isServerId(address)) warnings.push('That isn’t a server ID. It has 32 letters and digits, and c.webpanel.setrelay prints it.')
    return warnings
  }
  if (isServerId(address)) warnings.push('That looks like a server ID. Pick the relay above to use it.')
  if (address && !/:\d+$/.test(address) && !target.Secure) warnings.push('The address has no port. It looks like 1.2.3.4:28507.')
  if (/[^A-Za-z0-9._~-]/.test(target.Password)) warnings.push('The password travels in an address, and browsers change some characters there. Use letters, digits, - and _ only.')
  if (target.Bridge && target.Password && !target.Secure && !isLocal(address)) warnings.push('Without the relay, this password isn’t encrypted. Signing in with Steam is.')
  if (address && isBlocked({ ...target, Address: address })) warnings.push('This page is on https, and the browser won’t open an unencrypted connection from it. Use the relay, or put the server behind a proxy with TLS and turn on wss.')
  return warnings
}
