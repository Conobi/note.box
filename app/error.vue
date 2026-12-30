<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{
  error: NuxtError
}>()

const { t } = useI18n()
const isOldAddress = location.origin === OLD_ORIGIN

const message = computed(() => {
  return props.error.statusCode === 404
    ? t('error.notFound')
    : t('error.generic')
})
</script>

<template>
  <UApp>
    <MovingNotice v-if="isOldAddress" />
    <div v-else class="min-h-screen bg-default flex items-center justify-center">
      <div class="flex flex-col items-center gap-6 text-center px-8">
        <p class="text-[8rem] leading-none text-dimmed tabular-nums select-none" style="font-family: 'Vollkorn', serif; font-style: italic; font-weight: 400">
          {{ error.statusCode }}.
        </p>
        <p class="text-lg text-muted max-w-xs">
          {{ message }}
        </p>
        <UButton
          :label="t('error.backHome')"
          icon="i-lucide-arrow-left"
          variant="ghost"
          color="neutral"
          @click="clearError({ redirect: '/' })"
        />
      </div>
    </div>
  </UApp>
</template>
