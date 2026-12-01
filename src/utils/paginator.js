import { markRaw, reactive } from 'vue'
import { businessError, humanError } from './errors.js'

function defaultId(item) {
  if (!item) return undefined
  return item.id ?? item.entityId ?? item.uid
}

function rawItem(item) {
  return item && typeof item === 'object' ? markRaw(item) : item
}

export function createPaginator({
  fetchPage,
  getId = defaultId,
  maxItems = 300,
  captureFirstItem = false,
  initialFirstLaunch = 1,
}) {
  const state = reactive({
    items: [],
    page: 1,
    lastItem: null,
    firstItem: null,
    firstLaunch: initialFirstLaunch,
    loading: false,
    error: null,
    end: false,
    capped: false,
  })

  let pending = false
  let resetQueued = false
  let queuedForce = false
  let generation = 0

  async function load(reset = false, { force = false } = {}) {
    if (pending) {
      if (reset) {
        resetQueued = true
        queuedForce = queuedForce || Boolean(force)
      }
      return
    }
    if (!reset && (state.end || state.capped)) return
    const currentGen = ++generation
    pending = true
    state.loading = true
    state.error = null

    if (reset) {
      state.items = []
      state.page = 1
      state.lastItem = null
      state.firstItem = null
      state.firstLaunch = initialFirstLaunch
      state.end = false
      state.capped = false
    }

    try {
      const res = await fetchPage({
        page: state.page,
        lastItem: state.lastItem,
        firstItem: state.firstItem,
        firstLaunch: state.firstLaunch,
        force: Boolean(reset && force),
      })
      if (currentGen !== generation) return
      if (res && res.message) throw businessError(res)
      const list = Array.isArray(res && res.data) ? res.data : []

      if (!list.length) {
        state.end = true
      } else {
        const seen = new Set()
        for (const item of state.items) {
          const id = getId(item)
          if (id !== undefined && id !== null) seen.add(String(id))
        }
        for (const item of list) {
          if (state.items.length >= maxItems) {
            state.capped = true
            state.end = true
            break
          }
          const id = getId(item)
          // 卡片类条目可能没有 id；此时不能把它们都当成同一条丢弃。
          if (id !== undefined && id !== null) {
            const key = String(id)
            if (seen.has(key)) continue
            seen.add(key)
          }
          state.items.push(rawItem(item))
        }
        for (let i = list.length - 1; i >= 0; i--) {
          const lastId = getId(list[i])
          if (lastId !== undefined && lastId !== null) {
            state.lastItem = String(lastId)
            break
          }
        }
        if (captureFirstItem && state.firstItem === null) {
          for (const item of list) {
            const firstId = getId(item)
            if (firstId !== undefined && firstId !== null) {
              state.firstItem = String(firstId)
              break
            }
          }
        }
        state.page += 1
        state.firstLaunch = 0
      }
    } catch (error) {
      if (currentGen !== generation) return
      state.error = {
        message: humanError(error),
        code: error && error.code,
        messageStatus: error && error.messageStatus,
        raw: error,
      }
    } finally {
      if (currentGen === generation) {
        pending = false
        state.loading = false
        // 加载中用户点击刷新时，不丢弃这次刷新意图。
        if (resetQueued) {
          const nextForce = queuedForce
          resetQueued = false
          queuedForce = false
          load(true, { force: nextForce })
        }
      }
    }
  }

  function snapshot() {
    return {
      items: state.items.slice(),
      page: state.page,
      lastItem: state.lastItem,
      firstItem: state.firstItem,
      firstLaunch: state.firstLaunch,
      end: state.end,
      capped: state.capped,
    }
  }

  function restore(snap) {
    if (!snap || !Array.isArray(snap.items)) return false
    generation += 1
    pending = false
    resetQueued = false
    queuedForce = false
    state.loading = false
    state.error = null
    state.items = snap.items.map(rawItem)
    state.page = snap.page || 1
    state.lastItem = snap.lastItem !== undefined && snap.lastItem !== null && snap.lastItem !== ''
      ? String(snap.lastItem)
      : null
    state.firstItem = snap.firstItem !== undefined && snap.firstItem !== null && snap.firstItem !== ''
      ? String(snap.firstItem)
      : null
    state.firstLaunch = snap.firstLaunch ?? initialFirstLaunch
    state.end = Boolean(snap.end)
    state.capped = Boolean(snap.capped)
    return true
  }

  return {
    state,
    refresh: (opts) => load(true, opts),
    loadMore: () => load(false),
    snapshot,
    restore,
  }
}
