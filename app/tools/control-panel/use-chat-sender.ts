import { ref } from 'vue'
import { chatInput, chatTail } from '../server/calls'
import { usePanel } from './panel'
import { change, messageOf, toast } from './toasts'

/** Carbon can cut longer messages off without a word. */
export const SAFE_LENGTH = 256

/** A line of text for the chat, and sending it. */
export function useChatSender(onSent?: () => void) {
  const { entry, session, can } = usePanel()
  const text = ref('')
  const isSending = ref(false)

  async function send() {
    const message = text.value.trim()
    if (!message || isSending.value) return
    const { ChatUsername: username, ChatColor: color, ChatUserId: userId } = entry.saved
    const write = () => chatInput(session.link, { username, color, userId, message })
    isSending.value = true
    try {
      if (!can('chat_view')) {
        write()
        toast('info', 'Sent. Your account can’t read the chat, so there’s no way to see it arrive.')
        text.value = ''
        return
      }
      // The server doesn't repeat messages sent from here, so the history shows whether it took it.
      const last = Math.max(0, ...session.chat.value.map((x) => x.time))
      const isSent = await change({
        write,
        check: async () => (await chatTail(session.link, 20)).some((x) => x.time >= last && [message, message.slice(0, SAFE_LENGTH).trim()].includes(x.message.trim())),
        done: 'Message sent',
        failed: 'The message didn’t show up in the server’s chat.',
      })
      if (!isSent) return
      text.value = ''
      await session.refreshChat()
      onSent?.()
    } catch (error) {
      toast('bad', messageOf(error))
    } finally {
      isSending.value = false
    }
  }

  return { text, isSending, send }
}
