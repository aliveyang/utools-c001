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

let sharedParser = null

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
  if (/^coolmarket:/i.test(value)) return value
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
  const doc = parseSanitizedDoc(html, options)
  return doc ? doc.body.innerHTML : ''
}

export function plainText(html, max = 300) {
  const doc = parseSanitizedDoc(html)
  if (!doc) return ''
  const text = (doc.body.textContent || '').replace(/\s+/g, ' ').trim()
  return text.length > max ? text.slice(0, max) + '…' : text
}
