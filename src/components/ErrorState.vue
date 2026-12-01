<script setup>
defineProps({
  message: { type: String, default: '请求失败' },
})
defineEmits(['retry'])
</script>

<template>
  <div class="error-state">
    <div class="error-mark">!</div>
    <div>{{ message }}</div>
    <button class="btn" @click="$emit('retry')">重试</button>
  </div>
</template>

<style scoped>
.error-mark {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: var(--danger-weak);
  color: var(--danger);
  display: grid;
  place-items: center;
  font-size: 20px;
  font-weight: 700;
}
</style>
