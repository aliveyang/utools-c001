<script setup>
defineProps({
  text: { type: String, default: '加载中…' },
})
</script>

<template>
  <div class="loading-row">
    <span class="spin"></span>
    <span>{{ text }}</span>
  </div>
</template>
