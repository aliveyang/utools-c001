const ALLOWED_TAGS = new Set([
  'A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'BR', 'P', 'SPAN',
  'IMG', 'CODE', 'PRE', 'BLOCKQUOTE',
])

const DROP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'SVG', 'MATH',
  'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION',
])

const ALLOWED_ATTRS = {
  A: new Set(['href']),
  IMG: new Set(['src', 'alt']),
}

const MAX_TEXT_CACHE = 200
const htmlCache = new Map()
const textCache = new Map()
let sharedParser = null

function getCached(map, key) {
  if (!map.has(key)) return undefined
  const value = map.get(key)
  map.delete(key)
  map.set(key, value)
  return value
}

function setCached(map, key, value) {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > MAX_TEXT_CACHE) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

function getParser() {
  if (!sharedParser && typeof DOMParser !== 'undefined') {
    sharedParser = new DOMParser()
  }
  return sharedParser
}

function safeHref(raw) {
  const value = String(raw || '').trim()
  if (!value) return null
  if (/^(javascript|data|file|vbscript):/i.test(value)) return null
  // 拒绝协议相对链接（//evil.com），仅放行站内单斜杠路径。
  if (value.startsWith('//')) return null
  if (/^(?:coolmarket|searchtab):/i.test(value)) return value
  if (/^https?:\/\//i.test(value)) return value
  if (value.startsWith('/')) return value
  return null
}

function safeImageSrc(raw) {
  let value = String(raw || '').trim()
  if (!value) return null
  if (value.startsWith('//')) value = 'https:' + value
  if (/^http:\/\//i.test(value)) value = 'https://' + value.slice(7)
  if (/^https:\/\//i.test(value)) return value
  if (/^data:image\//i.test(value)) return value
  return null
}

function sanitizeElement(node, doc, options) {
  const tag = node.tagName
  if (DROP_TAGS.has(tag)) {
    node.remove()
    return
  }

  // 先清洗子树，再决定是否解包未知标签
  for (const child of [...node.childNodes]) {
    if (child.nodeType === 1) sanitizeElement(child, doc, options)
    else if (child.nodeType !== 3) child.remove()
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const fragment = doc.createDocumentFragment()
    while (node.firstChild) fragment.appendChild(node.firstChild)
    node.replaceWith(fragment)
    return
  }

  const allowed = ALLOWED_ATTRS[tag] || new Set()
  for (const attr of [...node.attributes]) {
    const name = attr.name.toLowerCase()
    if (!allowed.has(name)) {
      node.removeAttribute(attr.name)
      continue
    }
    if (name === 'href') {
      const href = safeHref(attr.value)
      if (!href) node.removeAttribute('href')
      else node.setAttribute('href', href)
    }
    if (name === 'src') {
      const src = safeImageSrc(attr.value)
      if (!src) node.remove()
      else if (options && options.deferImages) {
        node.setAttribute('data-origin', src)
        node.setAttribute('src', options.placeholder || '')
        node.removeAttribute('loading')
        node.setAttribute('referrerpolicy', 'no-referrer')
      } else {
        node.setAttribute('src', src)
        node.setAttribute('loading', 'lazy')
        node.setAttribute('referrerpolicy', 'no-referrer')
      }
    }
  }

  if (tag === 'IMG' && !node.getAttribute('src') && !node.getAttribute('data-origin')) {
    node.remove()
    return
  }

  if (tag === 'A') {
    node.setAttribute('rel', 'noopener noreferrer')
  }
}

function parseSanitizedDoc(html, options = {}) {
  if (html === undefined || html === null || html === '') return null
  const parser = getParser()
  if (!parser) return null
  const doc = parser.parseFromString(String(html), 'text/html')
  for (const child of [...doc.body.childNodes]) {
    if (child.nodeType === 1) sanitizeElement(child, doc, options)
    else if (child.nodeType !== 3) child.remove()
  }
  return doc
}

export function sanitizeHtml(html, options = {}) {
  if (html === undefined || html === null || html === '') return ''
  const raw = String(html)
  const defer = Boolean(options && options.deferImages)
  const placeholder = defer ? String(options.placeholder || '') : ''
  const cacheKey = `${defer ? 1 : 0}:${placeholder}\x00${raw}`
  const hit = getCached(htmlCache, cacheKey)
  if (hit !== undefined) return hit
  const doc = parseSanitizedDoc(raw, options)
  const out = doc ? doc.body.innerHTML : ''
  if (raw.length <= 20000) setCached(htmlCache, cacheKey, out)
  return out
}

export function plainText(html, max = 300) {
  if (html === undefined || html === null || html === '') return ''
  const raw = String(html)
  const cacheKey = `${max}\x00${raw}`
  const hit = getCached(textCache, cacheKey)
  if (hit !== undefined) return hit
  const doc = parseSanitizedDoc(raw)
  if (!doc) return ''
  const text = (doc.body.textContent || '').replace(/\s+/g, ' ').trim()
  const out = text.length > max ? text.slice(0, max) + '…' : text
  if (raw.length <= 20000) setCached(textCache, cacheKey, out)
  return out
}
