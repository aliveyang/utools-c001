// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { plainText, sanitizeHtml } from '../src/utils/rich-text.js'

describe('rich-text sanitizer', () => {
  it('removes scripts, event handlers and unsafe hrefs', () => {
    const html = '<p onclick="alert(1)">hello <script>alert(1)</script>' +
      '<a href="javascript:alert(1)">bad</a><img src="x" onerror="alert(1)"></p>'
    const safe = sanitizeHtml(html)
    expect(safe).not.toMatch(/script/i)
    expect(safe).not.toMatch(/onerror/i)
    expect(safe).not.toMatch(/onclick/i)
    expect(safe).not.toMatch(/javascript:/i)
    expect(safe).toContain('hello')
  })

  it('keeps safe links and data images', () => {
    const safe = sanitizeHtml('<a href="https://www.coolapk.com/feed/1">ok</a>' +
      '<img src="data:image/svg+xml,%3Csvg%3E%3C/svg%3E">')
    expect(safe).toContain('https://www.coolapk.com/feed/1')
    expect(safe).toContain('data:image/svg+xml')
    expect(safe).toContain('referrerpolicy="no-referrer"')
  })

  it('unwraps unknown tags but keeps text and drops dangerous containers', () => {
    const safe = sanitizeHtml('<div>text <b>bold</b></div><script>alert(1)</script>')
    expect(safe).toContain('text')
    expect(safe).toContain('<b>bold</b>')
    expect(safe).not.toContain('script')
    expect(safe).not.toContain('div')
  })

  it('produces plain text for excerpts', () => {
    expect(plainText('<p>hello <b>world</b></p>', 100)).toBe('hello world')
  })

  it('defers safe images in a single sanitize pass when requested', () => {
    const safe = sanitizeHtml('<p>pic <img src="http://image.coolapk.com/a.jpg" alt="demo"></p>', {
      deferImages: true,
      placeholder: 'data:image/svg+xml,ok',
    })
    expect(safe).toContain('data-origin="https://image.coolapk.com/a.jpg"')
    expect(safe).toContain('src="data:image/svg+xml,ok"')
    expect(safe).not.toContain('loading=')
  })

  it('strips protocol-relative links while keeping searchtab and internal paths', () => {
    const safe = sanitizeHtml(
      '<a href="//evil.com/phish">bad</a>' +
      '<a href="searchTab://all?keyword=test">search</a>' +
      '<a href="/feed/123">ok</a>',
    )
    expect(safe).not.toContain('//evil.com')
    expect(safe).toContain('searchTab://all?keyword=test')
    expect(safe).toContain('href="/feed/123"')
  })
})
