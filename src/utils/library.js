import { reactive } from 'vue'
import { storageGet, storageSet } from './storage.js'

const FAVORITES_KEY = 'c001.favorites.v1'
const HISTORY_KEY = 'c001.history.v1'

// 本机收藏/历史只在渲染层读写；内存副本避免列表逐卡同步读取 dbStorage。
let favoritesCache = null
let favoriteIds = null
let historyCache = null

export const libraryVersion = reactive({ favorites: 0, history: 0 })

function readList(key) {
  const list = storageGet(key, [])
  return Array.isArray(list) ? list : []
}

function syncFavoriteIds(list) {
  favoriteIds = new Set(list.map((item) => String(item.id)))
}

export function snapshot(item) {
  if (!item) return null
  const userInfo = item.userInfo || {}
  const pic = item.pic || (Array.isArray(item.picArr) && item.picArr[0]) || item.logo || ''
  return {
    id: String(item.id ?? item.entityId ?? ''),
    title: item.message_title || item.title || '',
    username: item.username || userInfo.username || '',
    userAvatar: item.userAvatar || userInfo.userAvatar || '',
    pic,
    dateline: item.dateline || 0,
    savedAt: Date.now(),
  }
}

export function getFavorites() {
  if (!favoritesCache) {
    favoritesCache = readList(FAVORITES_KEY)
    syncFavoriteIds(favoritesCache)
  }
  return favoritesCache
}

function saveFavorites(next) {
  favoritesCache = next
  syncFavoriteIds(next)
  storageSet(FAVORITES_KEY, next)
  libraryVersion.favorites += 1
  return next
}

export function isFavorite(id) {
  if (!favoriteIds) getFavorites()
  return favoriteIds.has(String(id))
}

export function addFavorite(item) {
  const data = snapshot(item)
  if (!data || !data.id) return getFavorites()
  const next = [data, ...getFavorites().filter((entry) => String(entry.id) !== data.id)].slice(0, 200)
  return saveFavorites(next)
}

export function removeFavorite(id) {
  return saveFavorites(getFavorites().filter((item) => String(item.id) !== String(id)))
}

export function clearFavorites() {
  return saveFavorites([])
}

export function toggleFavorite(item) {
  if (!item || !item.id) return false
  if (isFavorite(item.id)) {
    removeFavorite(item.id)
    return false
  }
  addFavorite(item)
  return true
}

export function getHistory() {
  if (!historyCache) historyCache = readList(HISTORY_KEY)
  return historyCache
}

function saveHistory(next) {
  historyCache = next
  storageSet(HISTORY_KEY, next)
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
