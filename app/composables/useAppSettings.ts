import type { AppSettings, ColorScheme, CopyFormat, SupportedLocale, WritingFont } from '~/types/settings'

const STORAGE_KEY = 'note.box:settings'
export const DEFAULT_SETTINGS: AppSettings = { font: 'inter', colorScheme: 'light' }

export function useAppSettings() {
  const settings = useLocalStorage<AppSettings>(STORAGE_KEY, DEFAULT_SETTINGS)

  const font = computed<WritingFont>({
    get: () => settings.value.font,
    set: (value) => { settings.value = { ...settings.value, font: value } },
  })

  const colorScheme = computed<ColorScheme>({
    get: () => settings.value.colorScheme,
    set: (value) => { settings.value = { ...settings.value, colorScheme: value } },
  })

  const locale = computed<SupportedLocale>({
    get: () => settings.value.locale ?? 'en',
    set: (value) => { settings.value = { ...settings.value, locale: value } },
  })

  const copyFormat = computed<CopyFormat>({
    get: () => settings.value.copyFormat ?? 'html',
    set: (value) => { settings.value = { ...settings.value, copyFormat: value } },
  })

  return { font, colorScheme, locale, copyFormat }
}
