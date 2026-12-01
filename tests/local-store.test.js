import { afterAll, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const store = require('../shared/local-store.cjs')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c001-test-'))

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('local-store json helpers', () => {
  it('writes and reads json atomically', () => {
    const file = path.join(root, 'nested', 'data.json')
    store.writeJson(file, { a: 1, b: 'x' })
    expect(store.readJson(file, null)).toEqual({ a: 1, b: 'x' })
  })

  it('returns fallback for corrupted or missing json', () => {
    const file = path.join(root, 'broken.json')
    fs.writeFileSync(file, 'not-json')
    expect(store.readJson(file, { fallback: true })).toEqual({ fallback: true })
    expect(store.readJson(path.join(root, 'missing.json'), null)).toBe(null)
  })
})
