import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const apiMod = require('../shared/api.cjs')
const signerMod = require('../shared/signer.cjs')

function makeMemoryStore(initialDevice) {
  let device = initialDevice
  return {
    loadDevice: () => device,
    saveDevice: (next) => { device = next },
    resetDevice: () => {
      device = signerMod.createDevice(() => 0.5, 1704067200123)
      return device
    },
    getInstallTime: () => String(device.installTime),
    clearCache: () => {},
  }
}

describe('api internal page url whitelist', () => {
  it('allows safe coolapk internal page paths', () => {
    expect(apiMod.isSafeInternalPageUrl('/page?url=V8_JINRI_NEWS')).toBe(true)
    expect(apiMod.isSafeInternalPageUrl('#/feed/digestList?type=16&message_status=all')).toBe(true)
  })

  it('rejects external urls, protocol-relative paths, traversal and control chars', () => {
    expect(apiMod.isSafeInternalPageUrl('https://evil.com/page?url=x')).toBe(false)
    expect(apiMod.isSafeInternalPageUrl('//evil.com/x')).toBe(false)
    expect(apiMod.isSafeInternalPageUrl('/page?url=https://evil.com')).toBe(false)
    expect(apiMod.isSafeInternalPageUrl('/page?url=../secret')).toBe(false)
    expect(apiMod.isSafeInternalPageUrl('/page?url=V8\r\nX')).toBe(false)
    expect(apiMod.isSafeInternalPageUrl('/v6/feed/detail?id=1')).toBe(false)
  })
})

describe('api auto szlm duid and captcha rotation', () => {
  it('acquires duid, updates deviceCode and clears signer cache', async () => {
    let now = 1704067200123
    const store = makeMemoryStore(signerMod.createDevice(() => 0.5, now))
    const initialCode = store.loadDevice().deviceCode
    let cleared = 0
    const mockSigner = {
      getToken: async () => 'v3mocktoken',
      clear: () => { cleared += 1 },
    }
    const mockSzlm = {
      createSeed: () => '0123456789abcdef0123456789abcdef',
      fetchDuid: async () => 'DUsynthetic0000000000000000000000000AB',
    }
    const api = apiMod.createApi({
      store,
      signer: mockSigner,
      szlm: mockSzlm,
      clock: () => now,
      requestFn: async () => ({ headers: {}, data: { data: [] } }),
    })

    const meta = await api.acquireDuid()
    expect(meta.identityMode).toBe('auto-szlm')
    expect(meta.szlmAcquiredAt).toBe(now)
    expect(store.loadDevice().deviceCode).not.toBe(initialCode)
    expect(store.loadDevice().szlmId).toBe('DUsynthetic0000000000000000000000000AB')
    expect(cleared).toBe(1)
  })

  it('keeps auto-szlm DUID within 7 days on captcha, renews after 7 days reusing seed, and persists cooldown across restarts', async () => {
    let now = 1_700_000_000_000
    const DAY = 24 * 60 * 60 * 1000
    const MIN = 60 * 1000
    let duidSeq = 0
    let seedSeq = 0
    const usedSeeds = []
    const store = makeMemoryStore({
      ...signerMod.createDevice(() => 0.5, now),
      identityMode: 'auto-szlm',
      szlmId: 'DUinitial00000000000000000000000001',
      szlmSeed: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      szlmAcquiredAt: now,
    })
    const mockSigner = {
      getToken: async () => 'v3mocktoken',
      clear: () => {},
    }
    const mockSzlm = {
      createSeed: () => String(++seedSeq).padStart(32, 'b'),
      fetchDuid: async ({ seed }) => {
        usedSeeds.push(seed)
        return `DUsynthetic000000000000000000000000${String(++duidSeq).padStart(2, '0')}`
      },
    }

    const createClient = () => apiMod.createApi({
      store,
      signer: mockSigner,
      szlm: mockSzlm,
      clock: () => now,
      requestFn: async () => ({
        headers: {},
        data: { messageStatus: 'err_request_captcha_v2', message: '当前访问需要验证码' },
      }),
    })

    const api1 = createClient()
    // 7 天内遇到验证码不自动换号
    now += 3 * DAY
    await api1.feedReplies({ id: '123' })
    expect(duidSeq).toBe(0)
    expect(store.loadDevice().szlmId).toBe('DUinitial00000000000000000000000001')

    // 超过 7 天后自动续签一次，且复用持久化 szlmSeed
    now += 5 * DAY
    await api1.feedReplies({ id: '123' })
    expect(duidSeq).toBe(1)
    expect(usedSeeds[0]).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')

    // 模拟重启（新建 api2 共享同一持久化 store）：5 分钟冷却期内手动获取会被拒绝
    const api2 = createClient()
    now += 2 * MIN
    await expect(api2.acquireDuid()).rejects.toThrow(/可再次获取时间/)
    expect(duidSeq).toBe(1)

    // 超过 5 分钟冷却后可再次手动获取（第 2 次）
    now += 4 * MIN
    await api2.acquireDuid()
    expect(duidSeq).toBe(2)

    // 第 3 次手动获取成功，达到 24 小时 3 次上限
    now += 6 * MIN
    await api2.acquireDuid()
    expect(duidSeq).toBe(3)

    // 第 4 次即便超过 5 分钟冷却且重新实例化进程，仍受 24h 上限拦截
    const api3 = createClient()
    now += 10 * MIN
    await expect(api3.acquireDuid()).rejects.toThrow(/可再次获取时间/)
    expect(duidSeq).toBe(3)
  })

  it('captures only SESSID from multiple set-cookie headers and encodes pageDataList id', async () => {
    const capturedHeaders = []
    const capturedQueries = []
    const store = makeMemoryStore({
      ...signerMod.createDevice(() => 0.5, 1704067200000),
      identityMode: 'custom-szlm',
      szlmId: 'DUcustom00000000000000000000000001',
    })
    const mockSigner = { getToken: async () => 'v3mocktoken', clear: () => {} }
    const api = apiMod.createApi({
      store,
      signer: mockSigner,
      requestFn: async (opts) => {
        capturedHeaders.push(opts.headers)
        capturedQueries.push(opts.query)
        return {
          headers: {
            'set-cookie': [
              'uid=999; Path=/',
              'SESSID=abc123; Path=/; HttpOnly',
              'other=ignored; Path=/',
            ],
          },
          data: { data: [] },
        }
      },
    })

    await api.pageDataList({ preset: 'apkComments', id: '12&evil=1', sort: 'popular' })
    expect(capturedQueries[0].url).toBe('/page?url=/feed/apkCommentList?id=12%26evil%3D1&sort=popular')

    await api.feedDetail({ id: '100' })
    expect(capturedHeaders[1].Cookie).toBe('SESSID=abc123')
  })

  it('caches read endpoints, deduplicates concurrent calls, respects force and registers page links on cache hit', async () => {
    let now = 1_704_067_200_000
    let seq = 0
    const store = makeMemoryStore({
      ...signerMod.createDevice(() => 0.5, now),
      identityMode: 'custom-szlm',
      szlmId: 'DUcustom00000000000000000000000001',
    })
    const mockSigner = { getToken: async () => 'v3mocktoken', clear: () => {} }
    const api = apiMod.createApi({
      store,
      signer: mockSigner,
      clock: () => now,
      requestFn: async ({ path, query }) => {
        seq += 1
        if (path === '/v6/feed/detail') {
          return {
            headers: {},
            data: {
              data: {
                id: query.id,
                seq,
                relationRows: [{ title: '专题', url: '/page?url=V8_CACHE_TEST' }],
              },
            },
          }
        }
        return { headers: {}, data: { data: [{ seq, path }] } }
      },
    })

    // 并发同参调用合并为 1 次底层请求
    const [d1, d2] = await Promise.all([api.feedDetail({ id: '777' }), api.feedDetail({ id: '777' })])
    expect(seq).toBe(1)
    expect(d1.data.seq).toBe(1)
    expect(d2.data.seq).toBe(1)
    const pageKey = d1.data.relationRows[0]._pageKey
    expect(pageKey).toMatch(/^p:[a-f0-9]{12}$/)

    // 命中缓存不发新请求，且可通过注册好的 pageKey 打开专题页
    const d3 = await api.feedDetail({ id: '777' })
    expect(seq).toBe(1)
    expect(d3.data.seq).toBe(1)
    const pageRes = await api.pageByKey({ key: pageKey })
    expect(pageRes.data[0].seq).toBe(2)
    expect(seq).toBe(2)

    // force=true 强制绕过缓存并更新内容
    const d4 = await api.feedDetail({ id: '777', force: true })
    expect(seq).toBe(3)
    expect(d4.data.seq).toBe(3)

    // 清理缓存后，pageLinks 一并清空；重置设备也会清缓存
    api.resetDevice()
    expect(() => api.pageByKey({ key: pageKey })).toThrow(/过期/)
    const d5 = await api.feedDetail({ id: '777' })
    expect(seq).toBe(4)
    expect(d5.data.seq).toBe(4)
  })

  it('never caches business error or captcha responses', async () => {
    let calls = 0
    const store = makeMemoryStore({
      ...signerMod.createDevice(() => 0.5, 1_704_067_200_000),
      identityMode: 'custom-szlm',
      szlmId: 'DUcustom00000000000000000000000001',
    })
    const mockSigner = { getToken: async () => 'v3mocktoken', clear: () => {} }
    const api = apiMod.createApi({
      store,
      signer: mockSigner,
      requestFn: async () => {
        calls += 1
        if (calls === 1) {
          return { headers: {}, data: { messageStatus: 'err_request_captcha_v2', message: '需要验证码' } }
        }
        return { headers: {}, data: { data: [{ id: 'r1' }] } }
      },
    })

    const r1 = await api.feedReplies({ id: '555' })
    expect(r1.messageStatus).toBe('err_request_captcha_v2')
    const r2 = await api.feedReplies({ id: '555' })
    expect(r2.data).toEqual([{ id: 'r1' }])
    expect(calls).toBe(2)
  })

  it('skips caching null data / empty tab lists and avoids duplicate topicDetail fetch on force discussions', async () => {
    const store = makeMemoryStore({
      ...signerMod.createDevice(() => 0.5, 1_704_067_200_000),
      identityMode: 'custom-szlm',
      szlmId: 'DUcustom00000000000000000000000001',
    })
    const mockSigner = { getToken: async () => 'v3mocktoken', clear: () => {} }
    let detailCalls = 0
    let tabCalls = 0
    const api = apiMod.createApi({
      store,
      signer: mockSigner,
      requestFn: async ({ path }) => {
        if (path === '/v6/topic/newTagDetail') {
          detailCalls += 1
          return {
            headers: {},
            data: { data: { tabList: [{ title: '讨论', url: '/page?url=TOPIC_DISC' }] } },
          }
        }
        if (path === '/v6/product/categoryList') {
          tabCalls += 1
          return {
            headers: {},
            data: { data: tabCalls === 1 ? [] : [{ title: '手机', url: '/page?url=PHONE' }] },
          }
        }
        return { headers: {}, data: { data: [{ id: 'x' }] } }
      },
    })

    // 空分类结果不入缓存，第二次可拉到真实分类
    expect(await api.productCategories()).toEqual([])
    expect(await api.productCategories()).toEqual([{ key: 'product:0', title: '手机' }])
    expect(tabCalls).toBe(2)

    // 先强刷话题详情，紧接着强刷话题讨论不应再次请求话题详情
    await api.topicDetail({ tag: '数码', force: true })
    await api.topicDiscussions({ tag: '数码', tabKey: 'topic:0', force: true })
    expect(detailCalls).toBe(1)
  })
})
