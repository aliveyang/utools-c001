'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

function getUtools() {
  return typeof utools !== 'undefined' ? utools : null
}

function getLocalRoot() {
  const api = getUtools()
  try {
    if (api && typeof api.getPluginLocalDataPath === 'function') {
      const p = api.getPluginLocalDataPath()
      if (typeof p === 'string' && p.trim()) return p.trim()
    }
  } catch {
    // fall through
  }
  return path.join(os.homedir(), '.c001')
}

function getTempRoot() {
  const api = getUtools()
  try {
    if (api && typeof api.getPluginTempPath === 'function') {
      const p = api.getPluginTempPath()
      if (typeof p === 'string' && p.trim()) return p.trim()
    }
  } catch {
    // fall through
  }
  return path.join(os.tmpdir(), 'c001')
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJson(file, data) {
  ensureDir(path.dirname(file))
  const text = JSON.stringify(data, null, 2)
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  fs.writeFileSync(tmp, text, { mode: 0o600 })
  try {
    fs.renameSync(tmp, file)
  } catch {
    fs.writeFileSync(file, text, { mode: 0o600 })
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
    } catch {
      // ignore
    }
  }
}

function createStore({ createDevice } = {}) {
  const root = getLocalRoot()
  const tempRoot = getTempRoot()
  let deviceCache = null

  function deviceFile() {
    return path.join(root, 'device.json')
  }

  function loadDevice() {
    if (deviceCache) return deviceCache
    let data = readJson(deviceFile(), null)
    if (!data || !data.deviceCode) {
      if (typeof createDevice !== 'function') {
        throw new Error('设备参数未初始化')
      }
      data = createDevice()
      writeJson(deviceFile(), data)
    }
    if (!data.installTime) {
      data.installTime = String(Date.now())
      writeJson(deviceFile(), data)
    }
    deviceCache = data
    return data
  }

  function saveDevice(device) {
    deviceCache = device
    writeJson(deviceFile(), device)
  }

  function resetDevice() {
    if (typeof createDevice !== 'function') throw new Error('设备参数未初始化')
    const prev = readJson(deviceFile(), null) || deviceCache
    const device = createDevice()
    device.installTime = String(Date.now())
    if (prev && Array.isArray(prev.szlmAttempts)) {
      device.szlmAttempts = prev.szlmAttempts.filter((t) => Number.isFinite(t))
    }
    saveDevice(device)
    return device
  }

  function getInstallTime() {
    return String(loadDevice().installTime)
  }

  function clearCache() {
    const dirs = [
      path.join(tempRoot, 'cache'),
      path.join(tempRoot, 'cache', 'api'),
    ]
    for (const dir of dirs) {
      try {
        for (const name of fs.readdirSync(dir)) {
          if (!name.endsWith('.json') && !name.endsWith('.tmp')) continue
          try {
            fs.unlinkSync(path.join(dir, name))
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      }
    }
  }

  return {
    root,
    tempRoot,
    loadDevice,
    saveDevice,
    resetDevice,
    getInstallTime,
    clearCache,
  }
}

module.exports = {
  getLocalRoot,
  getTempRoot,
  createStore,
  readJson,
  writeJson,
}
