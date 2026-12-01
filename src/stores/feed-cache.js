const MAX_CACHE = 32
const TTL_MS = 15 * 60 * 1000
const store = new Map()

export function getFeedCache(key) {
  if (!key) return null
  const entry = store.get(key)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    store.delete(key)
    return null
  }
  store.delete(key)
  store.set(key, entry)
  return entry.data
}

export function setFeedCache(key, data) {
  if (!key || !data) return
  store.delete(key)
  store.set(key, {
    data,
    expiresAt: Date.now() + TTL_MS,
  })
  while (store.size > MAX_CACHE) {
    const oldest = store.keys().next().value
    if (oldest === undefined) break
    store.delete(oldest)
  }
}

export function deleteFeedCache(key) {
  if (!key) return
  store.delete(key)
}

export function clearFeedCache() {
  store.clear()
}
