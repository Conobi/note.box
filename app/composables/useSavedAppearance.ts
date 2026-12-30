/**
 * Language, direction and colour scheme for screens without the default layout.
 * Only reads the saved settings: writing them here would look like a user choice.
 */
export function useSavedAppearance() {
  const { locale, setLocale } = useI18n()
  const colorMode = useColorMode()
  const saved = ref(parseSettings(readStoredSettings()))
  // The saved language, known at once: a head update made while the first one is
  // still rendering gets dropped, so waiting for `setLocale` can leave it wrong.
  const language = () => saved.value.locale ?? locale.value

  useHead({
    htmlAttrs: {
      lang: language,
      dir: () => textDirection(language()),
    },
  })

  async function apply(): Promise<void> {
    saved.value = parseSettings(readStoredSettings())
    colorMode.preference = saved.value.colorScheme ?? 'light'
    if (saved.value.locale) await setLocale(saved.value.locale)
  }

  apply()

  return { apply }
}
