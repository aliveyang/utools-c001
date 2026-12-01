import { describe, expect, it } from 'vitest'
import { createPaginator } from '../src/utils/paginator.js'
import { isCaptchaError } from '../src/utils/errors.js'

describe('paginator', () => {
  it('accumulates pages, dedupes and stops on empty page', async () => {
    const pages = {
      1: [{ id: 1 }, { id: 2 }],
      2: [{ id: 2 }, { id: 3 }],
      3: [],
    }
    const paginator = createPaginator({
      fetchPage: async ({ page }) => ({ data: pages[page] || [] }),
      getId: (item) => item.id,
    })

    await paginator.refresh()
    expect(paginator.state.items.map((item) => item.id)).toEqual([1, 2])
    expect(paginator.state.lastItem).toBe('2')
    expect(paginator.state.page).toBe(2)
    expect(paginator.state.end).toBe(false)

    await paginator.loadMore()
    expect(paginator.state.items.map((item) => item.id)).toEqual([1, 2, 3])
    expect(paginator.state.lastItem).toBe('3')

    await paginator.loadMore()
    expect(paginator.state.end).toBe(true)
  })

  it('captures first item and normalizes numeric cursors to strings', async () => {
    const paginator = createPaginator({
      fetchPage: async () => ({ data: [{ id: 1001 }, { id: 1002 }] }),
      getId: (item) => item.id,
      captureFirstItem: true,
    })
    await paginator.refresh()
    expect(paginator.state.firstItem).toBe('1001')
    expect(paginator.state.lastItem).toBe('1002')
  })

  it('keeps items without ids instead of collapsing them', async () => {
    const paginator = createPaginator({
      fetchPage: async () => ({ data: [{ title: 'card a' }, { title: 'card b' }] }),
      getId: (item) => item.id,
    })
    await paginator.refresh()
    expect(paginator.state.items.map((item) => item.title)).toEqual(['card a', 'card b'])
    expect(paginator.state.lastItem).toBe(null)
  })

  it('stores business errors and detects captcha', async () => {
    const paginator = createPaginator({
      fetchPage: async () => ({ message: '当前访问需要验证码', messageStatus: 'err_request_captcha_v2' }),
      getId: (item) => item.id,
    })
    await paginator.refresh()
    expect(paginator.state.error.message).toContain('验证码')
    expect(isCaptchaError(paginator.state.error.raw)).toBe(true)
  })

  it('stops at maxItems without trimming head items', async () => {
    const paginator = createPaginator({
      maxItems: 3,
      fetchPage: async ({ page }) => ({
        data: page === 1
          ? [{ id: 1 }, { id: 2 }]
          : [{ id: 3 }, { id: 4 }, { id: 5 }],
      }),
      getId: (item) => item.id,
    })

    await paginator.refresh()
    await paginator.loadMore()
    expect(paginator.state.items.map((item) => item.id)).toEqual([1, 2, 3])
    expect(paginator.state.capped).toBe(true)
    expect(paginator.state.end).toBe(true)
  })
})
