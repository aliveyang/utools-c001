<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getCachedImage, loadImage, releaseImage, retainImage } from '../utils/image-cache.js'
import { whenNearViewport } from '../utils/lazy.js'
import { avatarPlaceholder, imagePlaceholder } from '../utils/placeholder.js'

const props = defineProps({
  src: { type: String, default: '' },
  thumb: { type: Boolean, default: false },
  kind: { type: String, default: 'image' },
  alt: { type: String, default: '' },
})

const imgRef = ref(null)
const status = ref('idle')
const resolved = ref(props.kind === 'avatar' ? avatarPlaceholder : imagePlaceholder)
let sequence = 0
let cancelWatch = null
let visible = false
let unmounted = false
let heldBlob = ''

const fallbackUrl = computed(() => (props.kind === 'avatar' ? avatarPlaceholder : imagePlaceholder))

function releaseHeld() {
  if (!heldBlob) return
  releaseImage(heldBlob)
  heldBlob = ''
}

async function load(src, { force = false } = {}) {
  const current = ++sequence
  releaseHeld()
  if (!src) {
    resolved.value = fallbackUrl.value
    status.value = 'idle'
    return
  }
  if (!force) {
    const cached = getCachedImage(src, props.thumb)
    if (cached) {
      retainImage(cached)
      heldBlob = cached
      resolved.value = cached
      status.value = 'loaded'
      return
    }
  }
  resolved.value = fallbackUrl.value
  status.value = 'loading'
  const value = await loadImage(src, props.thumb, { force })
  if (unmounted || current !== sequence) return
  if (value) {
    retainImage(value)
    heldBlob = value
    resolved.value = value
    status.value = 'loaded'
  } else {
    resolved.value = fallbackUrl.value
    status.value = 'error'
  }
}

function start() {
  if (cancelWatch) return
  cancelWatch = whenNearViewport(imgRef.value, () => {
    visible = true
    load(props.src)
  })
}

function onError() {
  releaseHeld()
  resolved.value = fallbackUrl.value
  status.value = props.src ? 'error' : 'idle'
}

function onClick(event) {
  if (status.value === 'error' && props.src) {
    event.stopPropagation()
    load(props.src, { force: true })
  }
}

onMounted(start)

onBeforeUnmount(() => {
  unmounted = true
  if (cancelWatch) cancelWatch()
  cancelWatch = null
  sequence += 1
  releaseHeld()
})

watch(() => [props.src, props.thumb], () => {
  if (visible) load(props.src)
})
</script>

<template>
  <img
    ref="imgRef"
    :src="resolved"
    :alt="alt"
    :title="status === 'error' ? '图片加载失败，点击重试' : alt"
    :class="{ 'is-loading': status === 'loading', 'is-error': status === 'error' }"
    referrerpolicy="no-referrer"
    @error="onError"
    @click="onClick"
  />
</template>

<style scoped>
img.is-loading {
  background: linear-gradient(90deg, var(--bg-muted) 25%, color-mix(in srgb, var(--border) 60%, var(--bg-muted)) 50%, var(--bg-muted) 75%);
  background-size: 200% 100%;
  animation: c001-shimmer 1.4s infinite linear;
}

img.is-error {
  cursor: pointer;
  opacity: 0.78;
}
</style>
