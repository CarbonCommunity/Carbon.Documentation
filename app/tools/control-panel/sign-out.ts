import { watch } from 'vue'
import { signOut } from '../server/calls'
import { stateOf, useServers, type ServerEntry } from '../server/servers'
import { messageOf, toast } from './toasts'

/** Has the server forget this browser, and goes back to signing in. Other browsers of the account stay signed in. */
export function signOutHere(entry: ServerEntry) {
  const { connect, disconnect } = useServers()
  const link = entry.connection
  if (!link) return
  // The server ends the connection. Left alone it would count as lost and come back after a while.
  const stop = watch(
    () => [entry.connection, stateOf(entry).status] as const,
    ([connection, status]) => {
      if (connection === link && status === 'online') return
      stop()
      if (connection !== link || status !== 'reconnecting') return
      disconnect(entry)
      connect(entry)
    },
    { flush: 'sync' }
  )
  try {
    signOut(link)
  } catch (error) {
    stop()
    toast('bad', messageOf(error))
  }
}
