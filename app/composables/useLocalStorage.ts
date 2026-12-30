const cache = new Map<string, Ref>()
const writeSchedulers = new Map<string, () => void>()
const writeFlushers = new Map<string, () => boolean>()

export function _scheduleWrite(key: string): void {
  writeSchedulers.get(key)?.()
}

/**
 * Write this tab's pending value for `key` now. False means the write failed, so
 * storage is older than what the tab holds in memory.
 */
export function flushPendingWrite(key: string): boolean {
  return writeFlushers.get(key)?.() ?? true
}

/**
 * One shared ref per key, saved 500 ms after a change. It outlives the component
 * that asked first, so its watcher runs in a detached effect scope.
 */
export function useLocalStorage<T>(key: string, defaultValue: T): Ref<T> {
  if (cache.has(key)) return cache.get(key) as Ref<T>

  const data = ref<T>(read()) as Ref<T>
  cache.set(key, data)

  function read(): T {
    if (import.meta.server) return defaultValue
    try {
      const raw = localStorage.getItem(key)
      return raw ? JSON.parse(raw) as T : defaultValue
    }
    catch {
      return defaultValue
    }
  }

  function write(value: T): boolean {
    try {
      localStorage.setItem(key, JSON.stringify(value))
      return true
    }
    catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        console.warn(`[useLocalStorage] Storage quota exceeded for key "${key}"`)
      }
      return false
    }
  }

  let writeTimeout: ReturnType<typeof setTimeout> | null = null

  function scheduleWrite(): void {
    if (writeTimeout) clearTimeout(writeTimeout)
    writeTimeout = setTimeout(() => {
      writeTimeout = null
      write(data.value)
    }, 500)
  }

  function flushWrite(): boolean {
    if (!writeTimeout) return true
    clearTimeout(writeTimeout)
    writeTimeout = null
    return write(data.value)
  }

  writeSchedulers.set(key, scheduleWrite)
  writeFlushers.set(key, flushWrite)

  effectScope(true).run(() => {
    watch(data, () => {
      scheduleWrite()
    }, { deep: true })
  })

  if (import.meta.client) {
    window.addEventListener('beforeunload', flushWrite)

    window.addEventListener('storage', (event) => {
      if (event.key === key) {
        data.value = event.newValue ? JSON.parse(event.newValue) as T : defaultValue
      }
    })
  }

  return data
}

export function _resetLocalStorage() {
  cache.clear()
  writeSchedulers.clear()
  writeFlushers.clear()
}
