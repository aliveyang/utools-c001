'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_MAX_MEMORY_ENTRIES = 250
const DEFAULT_MAX_MEMORY_BYTES = 24 * 1024 * 1024
const DEFAULT_MAX_DISK_BYTES = 30 * 1024 * 1024
const DEFAULT_MAX_DISK_ENTRIES = 400
const DEFAULT_TOUCH_THROTTLE_MS = 10 * 60 * 1000

function defaultShouldCache(value) {
  return value !== undefined && value !== null
}

function estimateBytes(value) {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8')
  } catch {
    return 1024
  }
}

function hashKey(key) {
  return crypto.createHash('sha256').update(String(key)).digest('hex')
}

async function writeAtomic(filePath, content) {
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try {
    await fs.promises.writeFile(tmp, content, 'utf8')
    await fs.promises.rename(tmp, filePath)
  } finally {
    await fs.promises.unlink(tmp).catch(() => {})
  }
}

/**
 * Node 侧响应缓存（L1 内存 LRU + L2 磁盘临时 LRU + Singleflight 并发合并）。
 * 仅用于临时可重建数据，避免重复请求酷安服务器并提升二次进入流畅度。
 */
function createResponseCache({
  cacheDir = '',
  maxMemoryEntries = DEFAULT_MAX_MEMORY_ENTRIES,
  maxMemoryBytes = DEFAULT_MAX_MEMORY_BYTES,
  maxDiskBytes = DEFAULT_MAX_DISK_BYTES,
  maxDiskEntries = DEFAULT_MAX_DISK_ENTRIES,
  touchThrottleMs = DEFAULT_TOUCH_THROTTLE_MS,
  clock = Date.now,
} = {}) {
  const dir = typeof cacheDir === 'string' ? cacheDir.trim() : ''
  const memory = new Map()
  const inflight = new Map()
  const keyVersions = new Map()
  let memoryBytes = 0
  let generation = 0
  let pruneScheduled = false
  let pruneRunning = false

  function bumpKeyVersion(key) {
    const next = (keyVersions.get(key) || 0) + 1
    keyVersions.delete(key)
    keyVersions.set(key, next)
    while (keyVersions.size > Math.max(maxMemoryEntries * 4, 1000)) {
      const oldest = keyVersions.keys().next().value
      if (oldest === undefined) break
      keyVersions.delete(oldest)
    }
    return next
  }

  function isCurrent(key, startGen, startVer) {
    return startGen === generation && (keyVersions.get(key) || 0) === startVer
  }

  function diskEnabled() {
    return Boolean(dir) && maxDiskBytes > 0 && maxDiskEntries > 0
  }

  function diskPath(key) {
    return path.join(dir, hashKey(key) + '.json')
  }

  function deleteMemory(key) {
    const prev = memory.get(key)
    if (!prev) return
    memory.delete(key)
    memoryBytes = Math.max(0, memoryBytes - (prev.bytes || 0))
  }

  function setMemory(key, value, expiresAt) {
    if (maxMemoryEntries <= 0 || maxMemoryBytes <= 0) return
    const bytes = estimateBytes(value)
    if (bytes > maxMemoryBytes) return
    deleteMemory(key)
    memory.set(key, { value, bytes, expiresAt })
    memoryBytes += bytes
    while ((memory.size > maxMemoryEntries || memoryBytes > maxMemoryBytes) && memory.size > 0) {
      const oldest = memory.keys().next().value
      if (oldest === undefined) break
      deleteMemory(oldest)
    }
  }

  function getMemory(key, now) {
    const entry = memory.get(key)
    if (!entry) return undefined
    if (entry.expiresAt <= now) {
      deleteMemory(key)
      return undefined
    }
    memory.delete(key)
    memory.set(key, entry)
    return entry.value
  }

  async function pruneDisk() {
    if (pruneRunning || !diskEnabled()) return
    pruneRunning = true
    try {
      const names = await fs.promises.readdir(dir)
      const now = clock()
      const entries = []
      let totalBytes = 0

      for (const name of names) {
        const full = path.join(dir, name)
        if (name.endsWith('.tmp')) {
          await fs.promises.unlink(full).catch(() => {})
          continue
        }
        if (!name.endsWith('.json')) continue
        try {
          const [raw, stat] = await Promise.all([
            fs.promises.readFile(full, 'utf8'),
            fs.promises.stat(full),
          ])
          const info = JSON.parse(raw)
          if (!info || !info.expiresAt || info.expiresAt <= now || info.value === undefined) {
            await fs.promises.unlink(full).catch(() => {})
            continue
          }
          const size = stat.size || 0
          totalBytes += size
          entries.push({
            filePath: full,
            size,
            touchedAt: Number(info.touchedAt || stat.mtimeMs || 0),
          })
        } catch {
          await fs.promises.unlink(full).catch(() => {})
        }
      }

      if (totalBytes <= maxDiskBytes && entries.length <= maxDiskEntries) return
      const targetBytes = Math.floor(maxDiskBytes * 0.8)
      const targetEntries = Math.floor(maxDiskEntries * 0.8)
      entries.sort((a, b) => a.touchedAt - b.touchedAt)
      let remaining = entries.length
      for (const item of entries) {
        if (totalBytes <= targetBytes && remaining <= targetEntries) break
        await fs.promises.unlink(item.filePath).catch(() => {})
        totalBytes = Math.max(0, totalBytes - item.size)
        remaining -= 1
      }
    } catch {
      // 磁盘缓存清理失败时静默降级，不影响内存与业务请求。
    } finally {
      pruneRunning = false
    }
  }

  function schedulePrune() {
    if (pruneScheduled || !diskEnabled()) return
    pruneScheduled = true
    const timer = setTimeout(() => {
      pruneScheduled = false
      pruneDisk()
    }, 500)
    if (typeof timer.unref === 'function') timer.unref()
  }

  async function readDisk(key, gen) {
    if (!diskEnabled()) return undefined
    const filePath = diskPath(key)
    try {
      const raw = await fs.promises.readFile(filePath, 'utf8')
      if (gen !== generation) return undefined
      const info = JSON.parse(raw)
      const now = clock()
      if (!info || !info.expiresAt || info.expiresAt <= now || info.value === undefined) {
        await fs.promises.unlink(filePath).catch(() => {})
        return undefined
      }
      // 读命中仅在超过节流窗口后更新 touchedAt，避免每次读取都重写 JSON 文件。
      if (gen === generation && now - Number(info.touchedAt || 0) >= touchThrottleMs) {
        writeAtomic(filePath, JSON.stringify({
          expiresAt: info.expiresAt,
          touchedAt: now,
          value: info.value,
        })).then(() => {
          if (gen !== generation) return fs.promises.unlink(filePath).catch(() => {})
        }).catch(() => {})
      }
      return { value: info.value, expiresAt: info.expiresAt }
    } catch {
      return undefined
    }
  }

  async function writeDisk(key, value, expiresAt, gen, startVer) {
    if (!diskEnabled() || !isCurrent(key, gen, startVer)) return
    const payload = JSON.stringify({
      expiresAt,
      touchedAt: clock(),
      value,
    })
    if (Buffer.byteLength(payload, 'utf8') > maxDiskBytes) return
    const filePath = diskPath(key)
    try {
      await fs.promises.mkdir(dir, { recursive: true })
      if (!isCurrent(key, gen, startVer)) return
      await writeAtomic(filePath, payload)
      if (!isCurrent(key, gen, startVer)) {
        await fs.promises.unlink(filePath).catch(() => {})
        return
      }
      schedulePrune()
    } catch {
      // 写盘失败不影响本次内存返回。
    }
  }

  async function getOrFetch(
    key,
    fetcher,
    { ttlMs = 0, disk = true, force = false, shouldCache = defaultShouldCache } = {},
  ) {
    if (typeof fetcher !== 'function') {
      throw new TypeError('fetcher must be a function')
    }
    if (!ttlMs || ttlMs <= 0) {
      return fetcher()
    }

    if (force) {
      const startGen = generation
      const startVer = bumpKeyVersion(key)
      inflight.delete(key)
      const value = await fetcher()
      if (isCurrent(key, startGen, startVer) && shouldCache(value)) {
        const expiresAt = clock() + ttlMs
        setMemory(key, value, expiresAt)
        if (disk) writeDisk(key, value, expiresAt, startGen, startVer)
      }
      return value
    }

    const memHit = getMemory(key, clock())
    if (memHit !== undefined) return memHit

    const existing = inflight.get(key)
    if (existing) return existing

    const startGen = generation
    const startVer = keyVersions.get(key) || 0
    const task = (async () => {
      if (disk) {
        const diskHit = await readDisk(key, startGen)
        if (diskHit !== undefined) {
          if (isCurrent(key, startGen, startVer)) {
            setMemory(key, diskHit.value, diskHit.expiresAt)
          }
          return diskHit.value
        }
      }

      const value = await fetcher()
      if (isCurrent(key, startGen, startVer) && shouldCache(value)) {
        const expiresAt = clock() + ttlMs
        setMemory(key, value, expiresAt)
        if (disk) writeDisk(key, value, expiresAt, startGen, startVer)
      }
      return value
    })().finally(() => {
      if (inflight.get(key) === task) inflight.delete(key)
    })

    inflight.set(key, task)
    return task
  }

  function clear() {
    generation += 1
    memory.clear()
    memoryBytes = 0
    inflight.clear()
    keyVersions.clear()
    if (!dir) return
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
      // 目录不存在时忽略
    }
  }

  function stats() {
    return {
      memoryEntries: memory.size,
      memoryBytes,
    }
  }

  return {
    getOrFetch,
    clear,
    stats,
  }
}

module.exports = {
  createResponseCache,
}
