import { api } from '../api/client.js'
import { normalizeImageUrl } from './links.js'

const cache = new Map()
const refCounts = new Map()
const MAX_ENTRIES = 200

function dataUrlToBlob(dataUrl) {
  const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(dataUrl)
  if (!match) return null
  const mime = match[1] || 'image/jpeg'
  if (match[2]) {
    const binary = atob(match[3])
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new Blob([bytes], { type: mime })
  }
  return new Blob([decodeURIComponent(match[3])], { type: mime })
}

function responseToBlobUrl(res) {
  if (!res) return null
  if (res.bytes) {
    const blob = new Blob([res.bytes], { type: res.mime || 'image/jpeg' })
    return URL.createObjectURL(blob)
  }
  if (res.dataUrl) {
    const blob = dataUrlToBlob(res.dataUrl)
    return blob ? URL.createObjectURL(blob) : null
  }
  return null
}

function tryRevoke(url) {
  if (!url || !url.startsWith('blob:')) return
  const rec = refCounts.get(url)
  if (rec && rec.count > 0) {
    rec.evicted = true
    return
  }
  refCounts.delete(url)
  URL.revokeObjectURL(url)
}

function evict(key, entry) {
  cache.delete(key)
  if (entry && entry.url) tryRevoke(entry.url)
}

export function retainImage(url) {
  if (!url || !url.startsWith('blob:')) return
  const rec = refCounts.get(url) || { count: 0, evicted: false }
  rec.count += 1
  refCounts.set(url, rec)
}

export function releaseImage(url) {
  if (!url || !url.startsWith('blob:')) return
  const rec = refCounts.get(url)
  if (!rec) return
  rec.count = Math.max(0, rec.count - 1)
  if (rec.count === 0 && rec.evicted) {
    refCounts.delete(url)
    URL.revokeObjectURL(url)
  }
}

export function loadImage(rawUrl, thumb = false) {
  const url = normalizeImageUrl(rawUrl)
  if (!url) return Promise.resolve(null)
  // blob/data 是已就绪结果，直接展示，不再送回 preload。
  if (url.startsWith('blob:')) return Promise.resolve(url)
  if (url.startsWith('data:')) return Promise.resolve(url)

  const key = (thumb ? 't:' : 'f:') + url
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit.promise
  }

  const entry = { url: '', promise: null }
  entry.promise = api.image(url, thumb)
    .then((res) => {
      const blobUrl = responseToBlobUrl(res)
      if (!blobUrl) return null
      if (cache.get(key) !== entry) {
        tryRevoke(blobUrl)
        return null
      }
      entry.url = blobUrl
      return blobUrl
    })
    .catch(() => null)

  cache.set(key, entry)
  // 失败结果不驻留，避免一次网络抖动让图片永久停留在占位图。
  entry.promise.then((value) => {
    if (!value && cache.get(key) === entry) cache.delete(key)
  })
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.entries().next().value
    if (!oldest) break
    evict(oldest[0], oldest[1])
  }
  return entry.promise
}

export function preloadImage(rawUrl, thumb = false) {
  return loadImage(rawUrl, thumb)
}

export function clearImageCache() {
  for (const [key, entry] of [...cache]) evict(key, entry)
}
