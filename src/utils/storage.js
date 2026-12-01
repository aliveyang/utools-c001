const PREFIX = 'c001.'

function hasUtoolsStorage() {
  return typeof utools !== 'undefined' && utools && utools.dbStorage
}

function readRaw(key) {
  if (hasUtoolsStorage()) return utools.dbStorage.getItem(PREFIX + key)
  try {
    return localStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
}

function writeRaw(key, value) {
  if (hasUtoolsStorage()) {
    utools.dbStorage.setItem(PREFIX + key, value)
    return
  }
  try {
    localStorage.setItem(PREFIX + key, value)
  } catch {
    // ignore quota errors
  }
}

export function storageGet(key, fallback) {
  try {
    const raw = readRaw(key)
    if (raw === null || raw === undefined || raw === '') return fallback
    return typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    return fallback
  }
}

export function storageSet(key, value) {
  try {
    writeRaw(key, JSON.stringify(value))
  } catch {
    // dbStorage 单文档超过 1MB 或空间不足时静默失败，由调用方决定是否提示
  }
}
