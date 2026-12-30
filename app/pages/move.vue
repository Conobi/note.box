<!--
  The new address's side of the move, opened in a popup by the old one. It runs
  without the default layout so nothing writes storage before the import.
-->
<script setup lang="ts">
import type { MoveMessage } from '~/utils/siteMove'

definePageMeta({ layout: false })

const ARRIVAL_TIMEOUT = 30_000

const { t } = useI18n()
const router = useRouter()
const toast = useToast()
const { apply } = useSavedAppearance()
const { importBackup } = useNoteImport()
// Only read here: nothing is written until a note changes.
const { notes } = useNotes()

const sender = window.opener as Window | null
// Only the real new address may receive, and only while the old domain is still ours.
const isOpen = !!sender && location.origin === NEW_ORIGIN && !isPastDeadline()
const failure = ref<'invalid' | 'storage' | 'timeout'>()
let timeout: ReturnType<typeof setTimeout> | undefined

function stopListening(): void {
  clearTimeout(timeout)
  window.removeEventListener('message', onMessage)
}

function answer(message: MoveMessage): void {
  sender!.postMessage(message, OLD_ORIGIN)
  window.opener = null
}

async function onMessage(event: MessageEvent): Promise<void> {
  if (event.origin !== OLD_ORIGIN || event.source !== sender) return
  const message = event.data as MoveMessage | null
  if (message?.type !== MOVE_NOTES) return

  stopListening()
  // Checked again: the page may have been waiting across the deadline.
  if (isPastDeadline()) {
    await router.replace('/')
    return
  }
  await receive(message.backup)
}

async function receive(backup: unknown): Promise<void> {
  const result = await importBackup(backup)
  if (!result.ok) {
    failure.value = result.reason
    answer({ type: MOVE_FAILED, reason: result.reason })
    return
  }

  answer({ type: MOVE_SAVED, ids: result.acknowledged })
  flushPendingWrite(SETTINGS_KEY)
  await apply()
  toast.add({
    title: t('receive.moved', { count: result.notes }),
    description: result.leftOut ? t('receive.leftOut', { count: result.leftOut }) : undefined,
    icon: 'i-lucide-check',
  })
  await showNotes()
}

/**
 * `/` opens the newest note, which may be a blank one made by an earlier visit:
 * on a phone, with the list hidden, the moved notes would then look lost.
 */
async function showNotes(): Promise<void> {
  const note = notes.value.find(candidate => !isBlankNote(candidate))
  await router.replace(note ? `/notes/${note.slug}` : '/')
}

onMounted(() => {
  if (!isOpen) {
    router.replace('/')
    return
  }
  window.addEventListener('message', onMessage)
  sender.postMessage({ type: MOVE_READY } satisfies MoveMessage, OLD_ORIGIN)
  timeout = setTimeout(() => {
    stopListening()
    failure.value = 'timeout'
  }, ARRIVAL_TIMEOUT)
})

onBeforeUnmount(stopListening)
</script>

<template>
  <main class="min-h-dvh bg-default flex items-center justify-center px-6">
    <div v-if="isOpen" class="flex max-w-sm flex-col items-center gap-6 text-center">
      <AppLogo class="h-9 text-highlighted" />
      <template v-if="failure">
        <p role="alert" class="text-muted">{{ t(`receive.${failure}`) }}</p>
        <UButton to="/" :label="t('receive.open')" variant="soft" color="neutral" />
      </template>
      <p v-else role="status" class="text-muted">{{ t('receive.waiting') }}</p>
    </div>
  </main>
</template>
