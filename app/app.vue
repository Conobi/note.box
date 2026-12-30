<script setup lang="ts">
const { locale } = useAppSettings()
const colorMode = useColorMode()

// The old address shows only the moving notice: the editor must never run there.
const isOldAddress = import.meta.client && location.origin === OLD_ORIGIN

useHead({
  titleTemplate: (title?: string) => title ? `${title} - note.box` : 'note.box',
  htmlAttrs: {
    lang: () => locale.value,
    dir: () => textDirection(locale.value),
  },
  meta: [
    { name: 'description', content: 'A minimal, distraction-free note-taking app.' },
    { name: 'theme-color', content: () => colorMode.value === 'dark' ? '#020617' : '#ffffff' },
    { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
    { name: 'apple-mobile-web-app-capable', content: 'yes' },
    { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
  ],
  link: [
    { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
  ],
})
</script>

<template>
  <UApp :tooltip="{ delayDuration: 150 }">
    <MovingNotice v-if="isOldAddress" />
    <NuxtLayout v-else>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
