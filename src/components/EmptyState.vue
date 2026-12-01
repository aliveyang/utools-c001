<script setup>
defineProps({
  text: { type: String, default: '这里什么也没有' },
})
</script>

<template>
  <div class="empty-state">
    <div class="empty-mark">∅</div>
    <div>{{ text }}</div>
  </div>
</template>

<style scoped>
.empty-mark {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: var(--bg-muted);
  display: grid;
  place-items: center;
  font-size: 20px;
}
</style>
