export function humanError(error) {
  if (!error) return '请求失败'
  const code = error.code || ''
  if (code === 'E_HOST') return '请求域名未授权'
  if (code === 'E_TIMEOUT') return '请求超时，请稍后重试'
  if (code === 'E_PARSE') return '服务返回了无法解析的数据'
  if (code === 'E_CORE') return '插件核心模块未就绪，请重新打开插件'
  if (code === 'E_HTTP_STATUS') return '服务返回 HTTP ' + (error.httpStatus || '')
  if (code === 'E_NETWORK') return '网络连接失败'
  if (error.message) return String(error.message).slice(0, 200)
  return '请求失败'
}

export function isCaptchaError(errorOrResponse) {
  if (!errorOrResponse) return false
  const status = String(errorOrResponse.messageStatus || errorOrResponse.code || '')
  const message = String(errorOrResponse.message || '')
  return /captcha/i.test(status) || /验证码/.test(message)
}

export function businessError(response) {
  const error = new Error(response && response.message ? String(response.message) : '请求失败')
  error.code = (response && (response.messageStatus || response.code)) || 'E_BIZ'
  error.messageStatus = response && response.messageStatus
  error.retryable = false
  return error
}
