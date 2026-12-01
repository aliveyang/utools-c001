import { reactive } from 'vue'
import { storageGet, storageGetRawKey, storageRemoveRawKey, storageSet } from './storage.js'

const FAVORITES_KEY = 'favorites.v1'
const HISTORY_KEY = 'history.v1'
const LEGACY_FAVORITES_KEY = 'c001.c001.favorites.v1'
const LEGACY_HISTORY_KEY = 'c001.c001.history.v1'

// 本机收藏/历史只在渲染层读写；内存副本避免列表逐卡同步读取 dbStorage。
let favoritesCache = null
let favoriteIds = null
let historyCache = null

export const libraryVersion = reactive({ favorites: 0, history: 0 })

function clip(value, max) {
  const s = String(value ?? '')
  return s.length > max ? s.slice(0, max) : s
}

function readAndMigrate(key, legacyKey, limit) {
  const current = storageGet(key, null)
  if (Array.isArray(current)) return current.slice(0, limit)
  const legacy = storageGetRawKey(legacyKey, null)
  if (Array.isArray(legacy)) {
    const cleaned = legacy
      .filter((entry) => entry && entry.id !== undefined && entry.id !== null)
      .slice(0, limit)
      .map((entry) => ({
        id: clip(entry.id, 64),
        title: clip(entry.title || '', 160),
        username: clip(entry.username || '', 60),
        userAvatar: clip(entry.userAvatar || '', 512),
        pic: clip(entry.pic || '', 512),
        dateline: Number(entry.dateline) || 0,
        savedAt: Number(entry.savedAt) || Date.now(),
      }))
    const res = storageSet(key, cleaned)
    if (res.ok) storageRemoveRawKey(legacyKey)
    return cleaned
  }
  return []
}

function syncFavoriteIds(list) {
  favoriteIds = new Set(list.map((item) => String(item.id)))
}

export function snapshot(item) {
  if (!item) return null
  const userInfo = item.userInfo || {}
  const pic = item.pic || (Array.isArray(item.picArr) && item.picArr[0]) || item.logo || ''
  return {
    id: clip(item.id ?? item.entityId ?? '', 64),
    title: clip(item.message_title || item.title || '', 160),
    username: clip(item.username || userInfo.username || '', 60),
    userAvatar: clip(item.userAvatar || userInfo.userAvatar || '', 512),
    pic: clip(pic, 512),
    dateline: Number(item.dateline) || 0,
    savedAt: Date.now(),
  }
}

export function getFavorites() {
  if (!favoritesCache) {
    favoritesCache = readAndMigrate(FAVORITES_KEY, LEGACY_FAVORITES_KEY, 200)
    syncFavoriteIds(favoritesCache)
  }
  return favoritesCache
}

function saveFavorites(next) {
  const res = storageSet(FAVORITES_KEY, next)
  if (!res.ok) return { ok: false, error: res.error, list: getFavorites() }
  favoritesCache = next
  syncFavoriteIds(next)
  libraryVersion.favorites += 1
  return { ok: true, list: next }
}

export function isFavorite(id) {
  if (!favoriteIds) getFavorites()
  return favoriteIds.has(String(id))
}

export function addFavorite(item) {
  const data = snapshot(item)
  if (!data || !data.id) return { ok: false, error: '无效条目', list: getFavorites() }
  const next = [data, ...getFavorites().filter((entry) => String(entry.id) !== data.id)].slice(0, 200)
  return saveFavorites(next)
}

export function removeFavorite(id) {
  return saveFavorites(getFavorites().filter((item) => String(item.id) !== String(id))).list
}

export function clearFavorites() {
  return saveFavorites([]).list
}

export function toggleFavorite(item) {
  const id = item && (item.id ?? item.entityId)
  if (!id) return { ok: false, favorited: false, error: '无效条目' }
  if (isFavorite(id)) {
    const res = saveFavorites(getFavorites().filter((entry) => String(entry.id) !== String(id)))
    return { ok: res.ok, favorited: res.ok ? false : true, error: res.error }
  }
  const res = addFavorite(item)
  return { ok: res.ok, favorited: Boolean(res.ok), error: res.error }
}

export function getHistory() {
  if (!historyCache) historyCache = readAndMigrate(HISTORY_KEY, LEGACY_HISTORY_KEY, 300)
  return historyCache
}

function saveHistory(next) {
  const res = storageSet(HISTORY_KEY, next)
  if (!res.ok) return getHistory()
  historyCache = next
  libraryVersion.history += 1
  return next
}

export function addHistory(item) {
  const data = snapshot(item)
  if (!data || !data.id) return getHistory()
  const next = [data, ...getHistory().filter((entry) => String(entry.id) !== data.id)].slice(0, 300)
  return saveHistory(next)
}

export function removeHistory(id) {
  return saveHistory(getHistory().filter((item) => String(item.id) !== String(id)))
}

export function clearHistory() {
  return saveHistory([])
}

export function resetLibraryMemoryCache() {
  favoritesCache = null
  favoriteIds = null
  historyCache = null
}
