const callbacks = new Map()
let observer = null
let listening = false
let frame = 0

function nearViewport(element) {
  if (!element || !element.isConnected) return false
  const rect = element.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return false
  const margin = 320
  const height = window.innerHeight || document.documentElement.clientHeight || 0
  return rect.bottom >= -margin && rect.top <= height + margin
}

function run(element) {
  const callback = callbacks.get(element)
  if (!callback) return
  callbacks.delete(element)
  if (observer) observer.unobserve(element)
  callback()
}

function flush() {
  frame = 0
  for (const element of [...callbacks.keys()]) {
    if (!element.isConnected) {
      callbacks.delete(element)
      continue
    }
    if (nearViewport(element)) run(element)
  }
  if (!callbacks.size) stopFallback()
}

function schedule() {
  if (frame) return
  frame = requestAnimationFrame(flush)
}

function startFallback() {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('scroll', schedule, { capture: true, passive: true })
  window.addEventListener('resize', schedule, { capture: true, passive: true })
}

function stopFallback() {
  if (!listening) return
  listening = false
  window.removeEventListener('scroll', schedule, { capture: true, passive: true })
  window.removeEventListener('resize', schedule, { capture: true, passive: true })
  if (frame) cancelAnimationFrame(frame)
  frame = 0
}

function ensureObserver() {
  if (observer || typeof IntersectionObserver === 'undefined') return observer
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) run(entry.target)
    }
  }, { rootMargin: '320px 0px' })
  return observer
}

export function whenNearViewport(element, callback) {
  if (!element || typeof window === 'undefined') {
    callback()
    return () => {}
  }

  const io = ensureObserver()
  if (io) {
    callbacks.set(element, callback)
    io.observe(element)
    return () => {
      callbacks.delete(element)
      io.unobserve(element)
    }
  }

  callbacks.set(element, callback)
  startFallback()
  schedule()
  return () => {
    callbacks.delete(element)
    if (!callbacks.size) stopFallback()
  }
}
