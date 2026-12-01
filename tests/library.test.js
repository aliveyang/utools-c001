// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  getFavorites,
  getHistory,
  isFavorite,
  resetLibraryMemoryCache,
  snapshot,
  toggleFavorite,
} from '../src/utils/library.js'
import { MAX_DOC_BYTES, storageGet, storageSet } from '../src/utils/storage.js'

describe('storage and library migration', () => {
  beforeEach(() => {
    localStorage.clear()
    resetLibraryMemoryCache()
  })

  it('migrates legacy double-prefixed favorites and removes legacy key', () => {
    const legacyList = [
      { id: '101', title: '旧收藏', username: 'alice', dateline: 1700000000, savedAt: 1700000000 },
    ]
    localStorage.setItem('c001.c001.favorites.v1', JSON.stringify(legacyList))

    const list = getFavorites()
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe('101')
    expect(localStorage.getItem('c001.c001.favorites.v1')).toBe(null)
    expect(storageGet('favorites.v1', [])).toHaveLength(1)
    expect(getHistory()).toEqual([])
  })

  it('clips oversized snapshot fields and supports entityId in toggleFavorite', () => {
    const longTitle = 'A'.repeat(300)
    const snap = snapshot({ entityId: '888', message_title: longTitle, username: 'B'.repeat(100) })
    expect(snap.id).toBe('888')
    expect(snap.title.length).toBe(160)
    expect(snap.username.length).toBe(60)

    const added = toggleFavorite({ entityId: '888', title: '测试' })
    expect(added).toEqual({ ok: true, favorited: true, error: undefined })
    expect(isFavorite('888')).toBe(true)

    const removed = toggleFavorite({ entityId: '888', title: '测试' })
    expect(removed).toEqual({ ok: true, favorited: false, error: undefined })
    expect(isFavorite('888')).toBe(false)
  })

  it('rejects documents exceeding MAX_DOC_BYTES instead of silently swallowing errors', () => {
    const huge = { text: 'x'.repeat(MAX_DOC_BYTES + 100) }
    const res = storageSet('huge.v1', huge)
    expect(res.ok).toBe(false)
    expect(res.error).toContain('上限')
  })
})
