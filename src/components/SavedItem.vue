<script setup>
import { relativeTime } from '../utils/time.js'
import ProxiedImage from './ProxiedImage.vue'

defineProps({
  item: { type: Object, required: true },
})

defineEmits(['open', 'remove'])
</script>

<template>
  <div class="saved-item" @click="$emit('open', item)">
    <ProxiedImage class="avatar" kind="avatar" :src="item.userAvatar" />
    <div class="main">
      <strong>{{ item.title || '动态 ' + item.id }}</strong>
      <div class="muted meta">
        <span v-if="item.username">{{ item.username }}</span>
        <span v-if="item.dateline">{{ relativeTime(item.dateline) }}</span>
      </div>
    </div>
    <ProxiedImage v-if="item.pic" class="thumb" :src="item.pic" thumb />
    <button class="btn ghost" type="button" @click.stop="$emit('remove', item)">移除</button>
  </div>
</template>

<style scoped>
.saved-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  margin-bottom: 8px;
  cursor: pointer;
}

.saved-item:hover {
  border-color: color-mix(in srgb, var(--accent) 26%, var(--border));
}

.avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
  background: var(--bg-muted);
}

.main {
  flex: 1;
  min-width: 0;
}

.main strong {
  display: block;
  font-size: 0.88em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta {
  display: flex;
  gap: 8px;
  font-size: 0.76em;
  margin-top: 2px;
}

.thumb {
  width: 52px;
  height: 38px;
  border-radius: 6px;
  object-fit: cover;
  background: var(--bg-muted);
}
</style>
