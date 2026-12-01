import { describe, expect, it } from 'vitest'
import { businessError, humanError, isCaptchaError } from '../src/utils/errors.js'

describe('errors', () => {
  it('maps common error codes to readable messages', () => {
    expect(humanError({ code: 'E_TIMEOUT' })).toContain('超时')
    expect(humanError({ code: 'E_HOST' })).toContain('域名')
    expect(humanError({ code: 'E_HTTP_STATUS', httpStatus: 502 })).toContain('502')
    expect(humanError({ message: '业务失败' })).toBe('业务失败')
  })

  it('detects captcha by message status or text', () => {
    expect(isCaptchaError({ messageStatus: 'err_request_captcha_v2' })).toBe(true)
    expect(isCaptchaError({ message: '当前访问需要验证码' })).toBe(true)
    expect(isCaptchaError({ message: '普通错误' })).toBe(false)
  })

  it('turns business responses into errors with metadata', () => {
    const error = businessError({ message: '失败了', messageStatus: 'err_x' })
    expect(error.message).toBe('失败了')
    expect(error.code).toBe('err_x')
    expect(error.messageStatus).toBe('err_x')
  })
})
