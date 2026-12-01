const PREFIX = 'c001.'
export const MAX_DOC_BYTES = 850 * 1024

function hasUtoolsStorage() {
  return typeof utools !== 'undefined' && utools && utools.dbStorage
}

function readRawFull(fullKey) {
  if (hasUtoolsStorage()) return utools.dbStorage.getItem(fullKey)
  try {
    return localStorage.getItem(fullKey)
  } catch {
    return null
  }
}

function writeRawFull(fullKey, value) {
  if (hasUtoolsStorage()) {
    utools.dbStorage.setItem(fullKey, value)
    return
  }
  localStorage.setItem(fullKey, value)
}

function removeRawFull(fullKey) {
  if (hasUtoolsStorage()) {
    utools.dbStorage.removeItem(fullKey)
    return
  }
  try {
    localStorage.removeItem(fullKey)
  } catch {
    // ignore
  }
}

function parseStored(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback
  return typeof raw === 'string' ? JSON.parse(raw) : raw
}

function utf8ByteLength(text) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length
  if (typeof Blob !== 'undefined') return new Blob([text]).size
  return text.length * 2
}

export function storageGet(key, fallback) {
  try {
    return parseStored(readRawFull(PREFIX + key), fallback)
  } catch {
    return fallback
  }
}

export function storageGetRawKey(fullKey, fallback) {
  try {
    return parseStored(readRawFull(fullKey), fallback)
  } catch {
    return fallback
  }
}

export function storageSet(key, value) {
  let text
  try {
    text = JSON.stringify(value)
  } catch {
    return { ok: false, error: '数据序列化失败' }
  }
  if (utf8ByteLength(text) > MAX_DOC_BYTES) {
    return { ok: false, error: '数据超出单条存储上限' }
  }
  try {
    writeRawFull(PREFIX + key, text)
    return { ok: true }
  } catch {
    return { ok: false, error: '本地存储写入失败' }
  }
}

export function storageRemove(key) {
  removeRawFull(PREFIX + key)
}

export function storageRemoveRawKey(fullKey) {
  removeRawFull(fullKey)
}
