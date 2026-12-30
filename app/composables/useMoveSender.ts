/** The old address's side of the move: hand the notes over, delete only what is confirmed. */
import type { MoveMessage } from '~/utils/siteMove'

export type MoveState = 'idle' | 'moving' | 'blocked' | 'timeout' | 'invalid' | 'storage' | 'kept' | 'done'

const ANSWER_TIMEOUT = 30_000

export function useMoveSender() {
  const stored = shallowRef(readStoredNotes())
  const state = ref<MoveState>('idle')
  // Every window opened here, with the JSON of the notes it was sent (null before that).
  // A slow answer from an earlier attempt is still a valid one.
  const receivers = new Map<MessageEventSource, Set<string> | null>()
  let latest: Window | null = null
  let timeout: ReturnType<typeof setTimeout> | undefined

  const count = computed(() => stored.value.readable ? stored.value.notes.length : 0)

  function refresh(): void {
    stored.value = readStoredNotes()
  }

  /** The opener is kept on purpose: the two windows talk through it. */
  function start(): void {
    refresh()
    clearTimeout(timeout)
    latest = window.open(`${NEW_ORIGIN}/move`)
    if (!latest) {
      state.value = 'blocked'
      return
    }
    receivers.set(latest, null)
    state.value = 'moving'
    timeout = setTimeout(() => { state.value = 'timeout' }, ANSWER_TIMEOUT)
  }

  function send(receiver: Window): void {
    refresh()
    if (!stored.value.readable) return
    const { notes } = stored.value
    receivers.set(receiver, new Set(notes.map(note => JSON.stringify(note))))
    const message: MoveMessage = { type: MOVE_NOTES, backup: createBackup(notes, readStoredSettings()) }
    receiver.postMessage(message, NEW_ORIGIN)
  }

  function forget(sent: Set<string>, ids: string[]): void {
    clearTimeout(timeout)
    try {
      removeMoved(sent, new Set(ids))
    }
    finally {
      refresh()
      state.value = count.value ? 'kept' : 'done'
    }
  }

  function onMessage(event: MessageEvent): void {
    const { source } = event
    if (event.origin !== NEW_ORIGIN || !source || !receivers.has(source)) return

    const message = event.data as MoveMessage | null
    const sent = receivers.get(source)
    if (message?.type === MOVE_READY) {
      send(source as Window)
    }
    else if (message?.type === MOVE_SAVED && sent && Array.isArray(message.ids)) {
      forget(sent, message.ids)
    }
    else if (message?.type === MOVE_FAILED && source === latest) {
      clearTimeout(timeout)
      state.value = message.reason === 'invalid' ? 'invalid' : 'storage'
    }
  }

  onMounted(() => {
    window.addEventListener('message', onMessage)
    window.addEventListener('storage', refresh)
  })

  onBeforeUnmount(() => {
    clearTimeout(timeout)
    window.removeEventListener('message', onMessage)
    window.removeEventListener('storage', refresh)
  })

  return { stored, count, state, start }
}
