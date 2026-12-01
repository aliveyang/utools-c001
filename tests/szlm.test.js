import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import zlib from 'node:zlib'

const require = createRequire(import.meta.url)
const szlm = require('../shared/szlm.cjs')

const SEED = '0123456789abcdef0123456789abcdef'
const SYNTHETIC_ID = 'DUsynthetic0000000000000000000000000AB'

function encodeTestResponse(body, { compressed = true } = {}) {
  const bytes = Buffer.from(JSON.stringify(body), 'utf8')
  return szlm.xorBuffer(compressed ? zlib.deflateSync(bytes) : bytes)
}

function decodeTestReport(raw) {
  return JSON.parse(zlib.inflateSync(szlm.xorBuffer(raw)).toString('utf8'))
}

describe('szlm field codec', () => {
  it('matches upstream codec permutation vectors', () => {
    const vectors = {
      0: 'g8f7e6d5c4b3:291',
      168: 'r<q=p>o?n@mAEBDC',
      281: ' }{RPNLJ~|zQOMKI',
      399: '[]_ac-/1\\^`bd.02',
    }
    for (const [p, expected] of Object.entries(vectors)) {
      expect(szlm.SzlmFieldCodec.encode('0123456789abcdef', Number(p))).toBe(expected)
    }
  })

  it('derives parameter from unpadded fractional tail', () => {
    expect(szlm.SzlmFieldCodec.parameter('1700000004.7')).toBe(47)
    expect(szlm.SzlmFieldCodec.parameter('1700000000.1')).toBe(1)
    expect(szlm.SzlmFieldCodec.parameter('1700000000.123456281')).toBe(281)
  })

  it('computes anchor and checksum vectors', () => {
    const anchors = {
      0: '8f7e6d5c4b3:291',
      168: 'r<q=p>o?n@mAEBD',
      281: ' |zQOMKI}{RPNLJ',
      399: '[]_bd.02\\^`c-/1',
    }
    const checksums = {
      0: '3B712DE',
      168: '3FE78A8',
      281: '4A213D3',
      399: 'FE709C6',
    }
    for (const p of Object.keys(anchors)) {
      expect(szlm.SzlmFieldCodec.anchor('0123456789abcdef', Number(p))).toBe(anchors[p])
      expect(szlm.SzlmFieldCodec.checksum('0123456789abcdef', Number(p))).toBe(checksums[p])
    }
  })
})

describe('szlm decodeId', () => {
  it('accepts compressed and plain responses with string or numeric err', () => {
    for (const compressed of [false, true]) {
      for (const err of [0, '0']) {
        expect(szlm.decodeId(encodeTestResponse({ err, n_a: SYNTHETIC_ID }, { compressed }))).toBe(SYNTHETIC_ID)
        expect(szlm.decodeId(encodeTestResponse({ err, cdd: SYNTHETIC_ID }, { compressed }))).toBe(SYNTHETIC_ID)
      }
    }
  })

  it('rejects error receipts and explicit all-zero rejection without cdd fallback', () => {
    for (const body of [
      { err: '1', n_a: SYNTHETIC_ID },
      { n_a: SYNTHETIC_ID },
      { err: '0', n_a: '0000000000000000', cdd: SYNTHETIC_ID },
      { err: '0', n_a: 123 },
      { err: '0', cdd: 'short' },
    ]) {
      expect(szlm.decodeId(encodeTestResponse(body))).toBeNull()
    }
  })

  it('rejects malformed, empty, and oversized responses', () => {
    expect(szlm.decodeId(Buffer.from('<html>blocked</html>'))).toBeNull()
    expect(szlm.decodeId(Buffer.alloc(0))).toBeNull()
    expect(szlm.decodeId(encodeTestResponse({ err: '0', n_a: SYNTHETIC_ID, padding: 'x'.repeat(100000) }))).toBeNull()
  })
})

describe('szlm fetchDuid', () => {
  it('produces consistent anchors with fresh timestamps and request ids', async () => {
    const reports = []
    const urls = []
    let seq = 1
    const randomBytes = (n) => Buffer.alloc(n, seq++)
    for (let i = 0; i < 2; i++) {
      const id = await szlm.fetchDuid({
        seed: SEED,
        now: 1700000000000,
        randomBytes,
        post: async (url, body) => {
          urls.push(url)
          reports.push(decodeTestReport(body))
          return encodeTestResponse({ err: '0', n_a: SYNTHETIC_ID })
        },
      })
      expect(id).toBe(SYNTHETIC_ID)
    }
    expect(urls[0].searchParams.get('r')).not.toBe(urls[1].searchParams.get('r'))
    expect(reports[0]['2cO']).not.toBe(reports[1]['2cO'])
    expect(reports[0].P1J).toBe(reports[1].P1J)
    for (const report of reports) {
      const p = szlm.SzlmFieldCodec.parameter(report['2cO'])
      expect(report.foO).toBe(szlm.SzlmFieldCodec.anchor(SEED.slice(0, 16), p))
      expect(report.sfOo).toBe(szlm.SzlmFieldCodec.checksum(SEED.slice(0, 16), p))
      expect(report['6yY']).toBeUndefined()
      expect(report.Q23).toBeUndefined()
    }
  })

  it('falls back once on transport error reusing exact body', async () => {
    const sent = []
    const targets = []
    const id = await szlm.fetchDuid({
      seed: SEED,
      post: async (url, body) => {
        targets.push(url.hostname)
        sent.push(body)
        if (targets.length === 1) throw new Error('network error')
        return encodeTestResponse({ err: 0, cdd: SYNTHETIC_ID })
      },
    })
    expect(id).toBe(SYNTHETIC_ID)
    expect(targets).toEqual([szlm.PRIMARY_HOST, szlm.FALLBACK_HOST])
    expect(Buffer.compare(sent[0], sent[1])).toBe(0)
  })

  it('does not retry fallback host on explicit server rejection', async () => {
    let calls = 0
    await expect(
      szlm.fetchDuid({
        seed: SEED,
        post: async () => {
          calls += 1
          return encodeTestResponse({ err: '0', n_a: '0000000000000000' })
        },
      }),
    ).rejects.toThrow()
    expect(calls).toBe(1)
  })

  it('does not leak raw network error messages', async () => {
    let calls = 0
    await expect(
      szlm.fetchDuid({
        seed: SEED,
        post: async () => {
          calls += 1
          throw new Error('sensitive-diagnostic-secret')
        },
      }),
    ).rejects.toSatisfy((err) => !String(err.message).includes('secret'))
    expect(calls).toBe(2)
  })

  it('stops immediately without fallback when aborted', async () => {
    let calls = 0
    await expect(
      szlm.fetchDuid({
        seed: SEED,
        post: async () => {
          calls += 1
          throw Object.assign(new szlm.SzlmDuidError('设备标识请求已取消'), { code: 'E_ABORT' })
        },
      }),
    ).rejects.toMatchObject({ code: 'E_ABORT' })
    expect(calls).toBe(1)
  })
})

describe('parseOfficialIdentity', () => {
  it('extracts unique ShuzlmID from multi-line OAID copy text', () => {
    const raw = '\uFEFFOAID: 1234\n  ShuzlmID： ' + SYNTHETIC_ID + '  \nUUID: abcd'
    expect(szlm.parseOfficialIdentity(raw)).toBe(SYNTHETIC_ID)
  })

  it('rejects missing, duplicate or invalid ShuzlmID', () => {
    expect(() => szlm.parseOfficialIdentity('OAID: 12345678')).toThrow()
    expect(() => szlm.parseOfficialIdentity('ShuzlmID: null')).toThrow()
    expect(() => szlm.parseOfficialIdentity(`ShuzlmID: ${SYNTHETIC_ID}\nShuzlmID: ${SYNTHETIC_ID}`)).toThrow()
  })
})
