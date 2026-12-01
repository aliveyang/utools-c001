import { afterAll, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { createResponseCache } = require('../shared/response-cache.cjs')

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c001-resp-cache-'))

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('response-cache', () => {
  it('hits L1 memory cache, refreshes LRU and evicts oldest entry', async () => {
    let now = 1_000_000
    let calls = 0
    const cache = createResponseCache({
      maxMemoryEntries: 2,
      clock: () => now,
    })

    const fetchValue = (id) => async () => {
      calls += 1
      return { id, seq: calls }
    }

    expect(await cache.getOrFetch('a', fetchValue('a'), { ttlMs: 10_000, disk: false })).toEqual({ id: 'a', seq: 1 })
    expect(await cache.getOrFetch('b', fetchValue('b'), { ttlMs: 10_000, disk: false })).toEqual({ id: 'b', seq: 2 })
    // 命中 a，使 a 成为最近使用项，接下来写入 c 应淘汰 b。
    expect(await cache.getOrFetch('a', fetchValue('a'), { ttlMs: 10_000, disk: false })).toEqual({ id: 'a', seq: 1 })
    expect(calls).toBe(2)

    expect(await cache.getOrFetch('c', fetchValue('c'), { ttlMs: 10_000, disk: false })).toEqual({ id: 'c', seq: 3 })
    expect(await cache.getOrFetch('a', fetchValue('a'), { ttlMs: 10_000, disk: false })).toEqual({ id: 'a', seq: 1 })
    expect(calls).toBe(3)

    // b 已被淘汰，再次获取重新请求。
    expect(await cache.getOrFetch('b', fetchValue('b'), { ttlMs: 10_000, disk: false })).toEqual({ id: 'b', seq: 4 })
    expect(calls).toBe(4)

    // TTL 过期后自动失效。
    now += 15_000
    expect(await cache.getOrFetch('b', fetchValue('b'), { ttlMs: 10_000, disk: false })).toEqual({ id: 'b', seq: 5 })
    expect(calls).toBe(5)
  })

  it('deduplicates concurrent inflight requests (singleflight) and supports force overwrite', async () => {
    let now = 2_000_000
    let calls = 0
    let release
    const cache = createResponseCache({ clock: () => now })

    const slowFetcher = () => new Promise((resolve) => {
      calls += 1
      const seq = calls
      release = () => resolve({ seq })
    })

    const p1 = cache.getOrFetch('feed:1', slowFetcher, { ttlMs: 30_000, disk: false })
    const p2 = cache.getOrFetch('feed:1', slowFetcher, { ttlMs: 30_000, disk: false })
    expect(calls).toBe(1)
    release()
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1).toEqual({ seq: 1 })
    expect(r2).toEqual({ seq: 1 })

    // force=true 绕过并覆写缓存；若失败不破坏现有缓存。
    await expect(
      cache.getOrFetch('feed:1', async () => { throw new Error('network down') }, { ttlMs: 30_000, disk: false, force: true }),
    ).rejects.toThrow('network down')
    expect(await cache.getOrFetch('feed:1', async () => ({ seq: 99 }), { ttlMs: 30_000, disk: false })).toEqual({ seq: 1 })

    const updated = await cache.getOrFetch('feed:1', async () => ({ seq: 2 }), { ttlMs: 30_000, disk: false, force: true })
    expect(updated).toEqual({ seq: 2 })
    expect(await cache.getOrFetch('feed:1', async () => ({ seq: 99 }), { ttlMs: 30_000, disk: false })).toEqual({ seq: 2 })
  })

  it('persists to L2 disk cache across instances, skips uncacheable values and clears safely', async () => {
    const dir = path.join(tempDir, 'l2-case')
    let now = 3_000_000
    let calls = 0

    const cache1 = createResponseCache({ cacheDir: dir, clock: () => now })
    await cache1.getOrFetch('err', async () => ({ message: '风控拦截' }), {
      ttlMs: 60_000,
      shouldCache: (v) => Boolean(v && !v.message),
    })
    expect(cache1.stats().memoryEntries).toBe(0)

    const val = await cache1.getOrFetch('detail:42', async () => {
      calls += 1
      return { data: { id: 42 } }
    }, { ttlMs: 60_000 })
    expect(val).toEqual({ data: { id: 42 } })

    // 等待异步写盘完成后，新建实例应从磁盘命中且不发起网络请求。
    await new Promise((r) => setTimeout(r, 40))
    const cache2 = createResponseCache({ cacheDir: dir, clock: () => now })
    const diskVal = await cache2.getOrFetch('detail:42', async () => {
      calls += 1
      return { data: { id: 42, fresh: true } }
    }, { ttlMs: 60_000 })
    expect(diskVal).toEqual({ data: { id: 42 } })
    expect(calls).toBe(1)

    cache2.clear()
    expect(cache2.stats().memoryEntries).toBe(0)
    expect(fs.readdirSync(dir)).toEqual([])
  })

  it('prevents stale inflight write after clear() via generation token', async () => {
    let release
    const cache = createResponseCache()
    const p = cache.getOrFetch('race', () => new Promise((resolve) => {
      release = () => resolve({ stale: true })
    }), { ttlMs: 60_000, disk: false })

    cache.clear()
    release()
    await p
    expect(cache.stats().memoryEntries).toBe(0)
  })

  it('prevents slow non-force inflight request from overwriting newer force result', async () => {
    let releaseSlow
    const cache = createResponseCache()
    const slowP = cache.getOrFetch('k1', () => new Promise((resolve) => {
      releaseSlow = () => resolve({ seq: 'stale' })
    }), { ttlMs: 60_000, disk: false })

    const fastVal = await cache.getOrFetch('k1', async () => ({ seq: 'fresh' }), {
      ttlMs: 60_000,
      disk: false,
      force: true,
    })
    expect(fastVal).toEqual({ seq: 'fresh' })

    releaseSlow()
    await slowP
    expect(await cache.getOrFetch('k1', async () => ({ seq: 'miss' }), { ttlMs: 60_000, disk: false })).toEqual({ seq: 'fresh' })
  })
})
