import { reactive } from 'vue'
import { storageGet, storageSet } from '../utils/storage.js'

const DEFAULTS = {
  theme: 'auto',
  fontSize: 14,
  defaultTab: 'top',
}

export const prefs = reactive({ ...DEFAULTS, ...(storageGet('prefs.v1', {}) || {}) })

let mediaQuery = null

function resolveTheme() {
  if (prefs.theme === 'light' || prefs.theme === 'dark') return prefs.theme
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'light'
}

export function applyPrefs() {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolveTheme()
    document.documentElement.style.setProperty('--font-size-base', Number(prefs.fontSize || 14) + 'px')
  }
  if (typeof window !== 'undefined' && window.matchMedia && !mediaQuery) {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    mediaQuery.addEventListener('change', () => {
      if (prefs.theme === 'auto') applyPrefs()
    })
  }
}

export function savePrefs() {
  storageSet('prefs.v1', { ...prefs })
}

export function setPref(key, value) {
  prefs[key] = value
  savePrefs()
  applyPrefs()
}
