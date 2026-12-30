<!--
  All that the old address shows. It reads storage directly: a pending write from
  the usual composables could bring deleted notes back.
-->
<script setup lang="ts">
const { t, locale } = useI18n()
useSavedAppearance()
const { stored, count, state, start } = useMoveSender()

// An iOS home screen app has storage of its own, which a popup cannot reach: only a file can cross.
const isStandalone = (navigator as { standalone?: boolean }).standalone === true
// A later owner of this domain's traffic is not to be offered a hand-over.
const canMove = !isStandalone && !isPastDeadline()
const canShare = isStandalone && !!navigator.canShare?.({ files: [new File(['{}'], 'backup.json', { type: 'application/json' })] })

const isLeaving = stored.value.readable && !stored.value.notes.length
if (isLeaving) location.replace(NEW_ORIGIN)

const deadline = computed(() =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(MOVE_DEADLINE)),
)

const isDone = computed(() => state.value === 'done' && !count.value)

const message = computed(() => {
  if (state.value === 'idle') return ''
  // Notes written after a finished move are notes still here.
  return t(`move.${state.value === 'done' ? 'kept' : state.value}`)
})

function currentBackup(): File {
  const current = readStoredNotes()
  return backupFile(createBackup(current.readable ? current.notes : [], readStoredSettings()))
}

function download(): void {
  downloadFile(currentBackup())
}

function share(): void {
  // A dismissed share sheet rejects; the download button stays there either way.
  navigator.share({ files: [currentBackup()] }).catch(() => {})
}

function downloadRaw(): void {
  if (stored.value.readable) return
  const name = `note-box-backup-${new Date().toISOString().slice(0, 10)}.txt`
  downloadFile(new File([stored.value.raw], name, { type: 'text/plain' }))
}
</script>

<template>
  <main v-if="!isLeaving" class="safe-main safe-top min-h-dvh bg-default flex items-center justify-center">
    <div class="flex w-full max-w-sm flex-col items-center gap-6 py-10 text-center">
      <AppLogo class="h-9 text-highlighted" />

      <template v-if="!stored.readable">
        <p role="alert" class="text-muted">
          {{ t('move.unreadable') }}
        </p>
        <UButton icon="i-lucide-download" :label="t('move.downloadRaw')" size="lg" block @click="downloadRaw" />
      </template>

      <template v-else-if="isDone">
        <UIcon name="i-lucide-check" class="size-10 text-primary" />
        <div role="status" class="flex flex-col gap-2">
          <p class="text-highlighted">{{ t('move.done') }}</p>
          <p class="text-sm text-muted">{{ t('move.bookmark') }}</p>
        </div>
        <UButton :to="NEW_ORIGIN" external :label="t('move.open')" size="lg" block />
      </template>

      <template v-else>
        <div class="flex flex-col gap-3">
          <h1 class="text-lg font-semibold text-highlighted text-balance">{{ t('move.title') }}</h1>
          <p class="text-sm text-muted text-pretty">{{ canMove ? t('move.body') : t('move.backupOnly') }}</p>
          <p v-if="canMove" class="text-sm text-default">{{ t('move.deadline', { date: deadline }) }}</p>
          <p class="text-sm text-dimmed tabular-nums">{{ t('move.count', { count }) }}</p>
        </div>

        <p role="status" class="text-sm text-default text-pretty empty:hidden">
          {{ message }}
        </p>

        <div class="flex w-full flex-col gap-2">
          <UButton v-if="canMove" icon="i-lucide-arrow-up-right" :label="t('move.move')" size="lg" block @click="start" />
          <UButton v-if="canShare" icon="i-lucide-share" :label="t('move.share')" size="lg" block @click="share" />
          <UButton icon="i-lucide-download" :label="t('move.download')" variant="soft" color="neutral" size="lg" block @click="download" />
        </div>

        <p v-if="canMove" class="text-xs text-dimmed">{{ t('move.closeTabs') }}</p>
      </template>
    </div>
  </main>
</template>
