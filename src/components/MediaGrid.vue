<script setup>
import { computed } from 'vue'
import { normalizeImageUrl } from '../utils/links.js'
import { openImage } from '../stores/app.js'
import ProxiedImage from './ProxiedImage.vue'

const props = defineProps({
  urls: { type: Array, default: () => [] },
})

const list = computed(() => (props.urls || []).map(normalizeImageUrl).filter(Boolean).slice(0, 9))

function open(index) {
  openImage(list.value, index)
}
</script>

<template>
  <div v-if="list.length" class="media-grid" :class="'count-' + Math.min(list.length, 9)" @click.stop>
    <button v-for="(src, index) in list" :key="src + index" class="media-item" type="button" @click.stop="open(index)">
      <ProxiedImage :src="src" thumb />
    </button>
  </div>
</template>

<style scoped>
.media-grid {
  display: grid;
  gap: 6px;
  margin-top: 8px;
}

.media-grid.count-1 {
  grid-template-columns: 1fr;
}

.media-grid.count-2 {
  grid-template-columns: repeat(2, 1fr);
}

.media-grid.count-3,
.media-grid.count-4,
.media-grid.count-5,
.media-grid.count-6,
.media-grid.count-7,
.media-grid.count-8,
.media-grid.count-9 {
  grid-template-columns: repeat(3, 1fr);
}

.media-item {
  border: 0;
  padding: 0;
  background: var(--bg-muted);
  border-radius: var(--radius-sm);
  overflow: hidden;
  aspect-ratio: 4 / 3;
}

.media-grid.count-1 .media-item {
  aspect-ratio: auto;
  width: 100%;
  min-height: 160px;
  max-height: 360px;
}

.media-item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.2s ease;
}

.media-item:hover img {
  transform: scale(1.02);
}
</style>
