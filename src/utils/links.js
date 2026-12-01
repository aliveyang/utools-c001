export function safeDecodeURIComponent(raw) {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function normalizeImageUrl(raw) {
  let value = String(raw || '').trim().replace(/^["']+|["']+$/g, '').trim()
  if (!value) return null
  if (value.startsWith('//')) value = 'https:' + value
  if (/^http:\/\//i.test(value)) value = 'https://' + value.slice(7)
  if (/^https:\/\//i.test(value)) return value
  if (/^data:image\//i.test(value)) return value
  if (/^blob:/i.test(value)) return value
  return null
}

export function parseCoolapkTarget(input) {
  if (!input || typeof input !== 'string') return null
  const raw = input.trim()

  if (/^searchtab:\/\//i.test(raw)) {
    let url
    try {
      url = new URL(raw)
    } catch {
      return null
    }
    const keyword = (url.searchParams.get('keyword') || '').trim()
    return keyword ? { type: 'search', keyword } : null
  }

  if (/^coolmarket:\/\//i.test(raw)) {
    let url
    try {
      url = new URL(raw)
    } catch {
      return null
    }
    const host = url.hostname.toLowerCase()
    const parts = url.pathname.split('/').filter(Boolean)
    if (host === 'feed' && parts[0]) return { type: 'feed', id: safeDecodeURIComponent(parts[0]) }
    if (host === 'u' && parts[0]) return { type: 'user', id: safeDecodeURIComponent(parts[0]) }
    if (host === 'apk' && parts[0]) return { type: 'app', id: safeDecodeURIComponent(parts[0]) }
    if (host === 'product' && parts[0]) return { type: 'product', id: safeDecodeURIComponent(parts[0]) }
    if (host === 'coolapk.com' || host.endsWith('.coolapk.com')) return parseCoolapkPath(url.pathname)
    return null
  }

  let url
  try {
    url = new URL(raw, 'https://www.coolapk.com')
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  if (host !== 'coolapk.com' && host !== 'www.coolapk.com') return null
  return parseCoolapkPath(url.pathname)
}

function parseCoolapkPath(pathname) {
  const parts = pathname.split('/').filter(Boolean)
  const head = (parts[0] || '').toLowerCase()
  const id = parts[1] ? safeDecodeURIComponent(parts[1]) : ''
  if (head === 'feed' && id) return { type: 'feed', id }
  if (head === 'u' && id) return { type: 'user', id }
  if ((head === 'apk' || head === 'game') && id) return { type: 'app', id }
  if (head === 't' && id) return { type: 'topic', id }
  if (head === 'product' && id) return { type: 'product', id }
  return null
}

export function classifyLink(href) {
  const value = String(href || '').trim()
  if (!value) return { kind: 'blocked' }
  if (/^(javascript|data|file|vbscript):/i.test(value)) return { kind: 'blocked' }
  const target = parseCoolapkTarget(value)
  if (target) return { kind: 'internal', target }
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value)
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        return { kind: 'external', url: url.toString() }
      }
    } catch {
      return { kind: 'blocked' }
    }
  }
  return { kind: 'blocked' }
}

export function detailKey(detail) {
  if (!detail || !detail.type || detail.id === undefined || detail.id === null) return ''
  return detail.type + ':' + encodeURIComponent(String(detail.id))
}

export function parseDetailKey(key) {
  if (typeof key !== 'string' || !key) return null
  const index = key.indexOf(':')
  if (index <= 0) return null
  const type = key.slice(0, index)
  let id
  try {
    id = decodeURIComponent(key.slice(index + 1))
  } catch {
    return null
  }
  if (!['feed', 'user', 'app', 'topic', 'product', 'page'].includes(type) || !id) return null
  return { type, id }
}
