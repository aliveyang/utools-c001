<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { sanitizeHtml } from '../utils/rich-text.js'
import { classifyLink, detailKey } from '../utils/links.js'
import { loadImage, releaseImage, retainImage } from '../utils/image-cache.js'
import { whenNearViewport } from '../utils/lazy.js'
import { imagePlaceholder } from '../utils/placeholder.js'
import { confirmDialog, openImage, showToast } from '../stores/app.js'
import { api } from '../api/client.js'

const props = defineProps({
  html: { type: String, default: '' },
  maxLines: { type: Number, default: 0 },
})

const route = useRoute()
const router = useRouter()

const root = ref(null)
const rendered = ref('')
let renderSequence = 0
let unmounted = false
let cancelImages = []
const heldUrls = []

function releaseHeld() {
  for (const url of heldUrls) releaseImage(url)
  heldUrls.length = 0
}

function cancelPending() {
  for (const cancel of cancelImages) cancel()
  cancelImages = []
  releaseHeld()
}

function fetchInlineImage(image, src, seq) {
  if (image.hasAttribute('data-loading')) return
  image.setAttribute('data-loading', '1')
  image.removeAttribute('data-failed-src')
  loadImage(src, true).then((url) => {
    image.removeAttribute('data-loading')
    if (unmounted || seq !== renderSequence || !image.isConnected) return
    if (url) {
      retainImage(url)
      heldUrls.push(url)
      image.setAttribute('src', url)
      // 列表内用缩略图，查看器仍取原图。
      image.setAttribute('data-full', src)
      image.classList.remove('img-error')
    } else {
      image.setAttribute('data-failed-src', src)
      image.classList.add('img-error')
    }
  })
}

function loadImages() {
  const images = [...(root.value?.querySelectorAll('img[data-origin]') || [])]
  if (!images.length) return

  const seq = renderSequence
  const start = (image) => {
    const src = image.getAttribute('data-origin')
    image.removeAttribute('data-origin')
    if (!src) {
      image.remove()
      return
    }
    fetchInlineImage(image, src, seq)
  }

  // 图片只在接近视口时走代理，避免长列表/长文一次性拉取全部图片。
  cancelImages = images.map((image) => whenNearViewport(image, () => start(image)))
}

async function renderHtml(html) {
  const current = ++renderSequence
  cancelPending()

  const safe = sanitizeHtml(html || '', {
    deferImages: true,
    placeholder: imagePlaceholder,
  })
  if (current !== renderSequence) return
  rendered.value = safe
  if (!safe || !safe.includes('data-origin')) return

  await nextTick()
  if (!unmounted && current === renderSequence) loadImages()
}

watch(() => props.html, (html) => renderHtml(html), { immediate: true })

onBeforeUnmount(() => {
  unmounted = true
  renderSequence += 1
  cancelPending()
})

const clampStyle = computed(() => {
  if (!props.maxLines) return null
  return {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: String(props.maxLines),
    overflow: 'hidden',
  }
})

async function onClick(event) {
  const image = event.target.closest('img')
  if (image) {
    event.preventDefault()
    event.stopPropagation()
    const failedSrc = image.getAttribute('data-failed-src')
    if (failedSrc) {
      fetchInlineImage(image, failedSrc, renderSequence)
      return
    }
    if (!image.getAttribute('src') || image.hasAttribute('data-origin')) return

    const images = [...(root.value?.querySelectorAll('img') || [])]
      .filter((item) => item.getAttribute('src') && !item.hasAttribute('data-origin') && !item.hasAttribute('data-failed-src'))
    const urls = images.map((item) => item.getAttribute('data-full') || item.getAttribute('src'))
    const index = images.indexOf(image)
    openImage(urls, index >= 0 ? index : 0)
    return
  }

  const anchor = event.target.closest('a')
  if (!anchor) return
  event.preventDefault()
  event.stopPropagation()
  const href = anchor.getAttribute('href')
  const info = classifyLink(href)

  if (info.kind === 'internal') {
    if (info.target.type === 'search') {
      router.push({ path: '/search', query: { q: info.target.keyword } })
      return
    }
    const key = detailKey(info.target)
    // 站内链接优先留在当前列表上下文（首页/搜索），其它页面回首页。
    const base = route.path.startsWith('/home') || route.path.startsWith('/search')
      ? route.path
      : '/home/top'
    router.push({ path: base, query: { ...route.query, detail: key } })
    return
  }

  if (info.kind === 'external') {
    if (!(await confirmDialog('在浏览器打开该链接？\n' + info.url))) return
    try {
      await api.openExternal(info.url)
    } catch (error) {
      showToast(error.message || '打开失败', 'error')
    }
    return
  }

  showToast('不支持的链接')
}
</script>

<template>
  <div ref="root" class="rich-text" :style="clampStyle" v-html="rendered" @click="onClick"></div>
</template>

<style scoped>
.rich-text :deep(img.img-error) {
  cursor: pointer;
  opacity: 0.78;
}
</style>
