<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { appState, closeImage, showToast } from '../stores/app.js'
import { getCachedImage, loadImage, preloadImage, releaseImage, retainImage } from '../utils/image-cache.js'
import { api } from '../api/client.js'

const viewer = computed(() => appState.imageViewer)
const current = computed(() => {
  if (!viewer.value) return ''
  return viewer.value.urls[viewer.value.index] || ''
})

const imageUrl = ref('')
const status = ref('idle')
const scale = ref(1)
const offsetX = ref(0)
const offsetY = ref(0)
const dragging = ref(false)

let sequence = 0
let heldBlob = ''
let dragStartX = 0
let dragStartY = 0
let originX = 0
let originY = 0
let lastDirection = 1
let preloadTimer = null

function releaseHeld() {
  if (!heldBlob) return
  releaseImage(heldBlob)
  heldBlob = ''
}

function resetTransform() {
  scale.value = 1
  offsetX.value = 0
  offsetY.value = 0
}

function clampScale(next) {
  return Math.max(0.5, Math.min(4, Math.round(next * 100) / 100))
}

function zoom(delta) {
  const next = clampScale(scale.value + delta)
  scale.value = next
  if (next <= 1) {
    offsetX.value = 0
    offsetY.value = 0
  }
}

function toggleDoubleZoom() {
  if (scale.value > 1.05) {
    resetTransform()
  } else {
    scale.value = 2
  }
}

function onWheel(event) {
  const delta = event.deltaY < 0 ? 0.25 : -0.25
  zoom(delta)
}

function onPointerDown(event) {
  if (scale.value <= 1) return
  dragging.value = true
  dragStartX = event.clientX
  dragStartY = event.clientY
  originX = offsetX.value
  originY = offsetY.value
  if (event.currentTarget && event.currentTarget.setPointerCapture) {
    event.currentTarget.setPointerCapture(event.pointerId)
  }
}

function onPointerMove(event) {
  if (!dragging.value) return
  offsetX.value = originX + (event.clientX - dragStartX)
  offsetY.value = originY + (event.clientY - dragStartY)
}

function onPointerUp() {
  dragging.value = false
}

function clearPreloadTimer() {
  if (!preloadTimer) return
  clearTimeout(preloadTimer)
  preloadTimer = null
}

function preloadNeighbors() {
  clearPreloadTimer()
  if (!viewer.value || viewer.value.urls.length <= 1) return
  const { urls, index } = viewer.value
  const total = urls.length
  const targetUrl = urls[(index + lastDirection + total) % total]
  if (!targetUrl) return
  preloadTimer = setTimeout(() => {
    preloadTimer = null
    if (!viewer.value || current.value !== urls[index]) return
    preloadImage(targetUrl, false)
  }, 250)
}

async function loadCurrent({ force = false } = {}) {
  const src = current.value
  const currentSeq = ++sequence
  clearPreloadTimer()
  releaseHeld()
  resetTransform()
  if (!src) {
    imageUrl.value = ''
    status.value = 'idle'
    return
  }

  if (!force) {
    const cachedOrigin = getCachedImage(src, false)
    if (cachedOrigin) {
      retainImage(cachedOrigin)
      heldBlob = cachedOrigin
      imageUrl.value = cachedOrigin
      status.value = 'loaded'
      preloadNeighbors()
      return
    }
    const cachedThumb = getCachedImage(src, true)
    if (cachedThumb) {
      retainImage(cachedThumb)
      heldBlob = cachedThumb
      imageUrl.value = cachedThumb
      status.value = 'loaded'
    } else {
      imageUrl.value = ''
      status.value = 'loading'
    }
  } else {
    imageUrl.value = ''
    status.value = 'loading'
  }

  const url = await loadImage(src, false, { force })
  if (currentSeq !== sequence) return
  if (url) {
    if (heldBlob !== url) {
      releaseHeld()
      retainImage(url)
      heldBlob = url
    }
    imageUrl.value = url
    status.value = 'loaded'
    preloadNeighbors()
  } else if (!heldBlob) {
    status.value = 'error'
  }
}

watch(current, () => loadCurrent(), { immediate: true })

function step(delta) {
  if (!viewer.value) return
  lastDirection = delta >= 0 ? 1 : -1
  const total = viewer.value.urls.length
  viewer.value.index = (viewer.value.index + delta + total) % total
}

async function copyCurrentUrl() {
  if (!current.value) return
  try {
    await api.copyText(current.value)
    showToast('已复制图片链接')
  } catch (error) {
    showToast(error.message || '复制失败', 'error')
  }
}

function onKeydown(event) {
  if (!viewer.value) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    step(-1)
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    step(1)
    return
  }
  if (event.key === '+' || event.key === '=') {
    event.preventDefault()
    zoom(0.25)
    return
  }
  if (event.key === '-') {
    event.preventDefault()
    zoom(-0.25)
    return
  }
  if (event.key === '0') {
    event.preventDefault()
    resetTransform()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  sequence += 1
  clearPreloadTimer()
  releaseHeld()
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div v-if="viewer" class="viewer" role="dialog" aria-modal="true" aria-label="图片查看器" @click.self="closeImage" @wheel.prevent="onWheel">
    <button class="close" type="button" title="关闭 (Esc)" aria-label="关闭" @click="closeImage">×</button>
    <button v-if="viewer.urls.length > 1" class="nav prev" type="button" title="上一张 (←)" aria-label="上一张" @click.stop="step(-1)">‹</button>

    <div v-if="status === 'loading'" class="viewer-status">
      <span class="spin"></span>
      <span>加载原图中…</span>
    </div>
    <div v-else-if="status === 'error'" class="viewer-status">
      <span>图片加载失败</span>
      <button class="btn" type="button" @click.stop="loadCurrent({ force: true })">重试</button>
    </div>
    <img
      v-else-if="imageUrl"
      :src="imageUrl"
      alt="预览图片"
      class="viewer-image"
      :class="{ zoomable: scale > 1, dragging }"
      :style="{ transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})` }"
      draggable="false"
      @click.stop
      @dblclick.stop="toggleDoubleZoom"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    />

    <button v-if="viewer.urls.length > 1" class="nav next" type="button" title="下一张 (→)" aria-label="下一张" @click.stop="step(1)">›</button>

    <div class="toolbar" @click.stop>
      <span class="counter">{{ viewer.index + 1 }} / {{ viewer.urls.length }}</span>
      <button class="tool-btn" type="button" title="缩小" aria-label="缩小" @click="zoom(-0.25)">−</button>
      <span class="zoom-val">{{ Math.round(scale * 100) }}%</span>
      <button class="tool-btn" type="button" title="放大" aria-label="放大" @click="zoom(0.25)">+</button>
      <button class="tool-btn" type="button" title="还原比例" aria-label="重置缩放" @click="resetTransform">重置</button>
      <button class="tool-btn" type="button" title="复制图片地址" aria-label="复制图片链接" @click="copyCurrentUrl">复制链接</button>
    </div>
  </div>
</template>

<style scoped>
.viewer {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(3, 6, 12, 0.92);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 56px 68px;
  user-select: none;
  overflow: hidden;
}

.viewer-image {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 6px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
  transition: transform 0.12s ease-out;
  cursor: zoom-in;
}

.viewer-image.zoomable {
  cursor: grab;
}

.viewer-image.dragging {
  cursor: grabbing;
  transition: none;
}

.viewer-status {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: rgba(255, 255, 255, 0.85);
  font-size: 0.9em;
}

.close {
  position: absolute;
  top: 14px;
  right: 18px;
  border: 0;
  background: transparent;
  color: #fff;
  font-size: 30px;
  line-height: 1;
  z-index: 2;
}

.nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  border: 0;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  width: 40px;
  height: 64px;
  border-radius: 8px;
  font-size: 30px;
  z-index: 2;
}

.nav:hover {
  background: rgba(255, 255, 255, 0.22);
}

.nav.prev {
  left: 10px;
}

.nav.next {
  right: 10px;
}

.toolbar {
  position: absolute;
  bottom: 14px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(15, 20, 30, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: rgba(255, 255, 255, 0.9);
  font-size: 0.82em;
  z-index: 2;
}

.counter {
  padding-right: 4px;
  color: rgba(255, 255, 255, 0.72);
}

.zoom-val {
  min-width: 42px;
  text-align: center;
}

.tool-btn {
  border: 0;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  border-radius: 6px;
  padding: 2px 8px;
  line-height: 1.5;
}

.tool-btn:hover {
  background: rgba(255, 255, 255, 0.24);
}
</style>
