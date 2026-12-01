<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api/client.js'
import { prefs, setPref } from '../stores/prefs.js'
import { confirmDialog, showToast } from '../stores/app.js'
import { clearFeedCache } from '../stores/feed-cache.js'
import { clearFavorites, clearHistory } from '../utils/library.js'
import { clearImageCache } from '../utils/image-cache.js'

const router = useRouter()
const meta = ref(null)
const identityMode = ref('szlm')
const identityValue = ref('')
const savingIdentity = ref(false)
const acquiringDuid = ref(false)

const identityStatusLabel = computed(() => {
  const mode = meta.value && meta.value.identityMode
  if (mode === 'auto-szlm') return '自动获取 (数盟 DUID)'
  if (mode === 'custom-szlm') return '自定义 szlmId'
  if (mode === 'custom-device') return '自定义 X-App-Device'
  return '随机生成'
})

const acquiredAtLabel = computed(() => {
  const ts = meta.value && meta.value.szlmAcquiredAt
  if (!ts) return ''
  const d = new Date(Number(ts))
  if (Number.isNaN(d.getTime())) return ''
  const two = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
})

const tabs = [
  { key: 'top', label: '头条' },
  { key: 'rank', label: '热榜' },
  { key: 'topic', label: '话题' },
  { key: 'product', label: '数码' },
  { key: 'coolPic', label: '酷图' },
]

async function loadMeta() {
  try {
    meta.value = await api.meta()
  } catch {
    meta.value = null
  }
}

async function clearCache() {
  try {
    await api.clearCache()
    clearImageCache()
    clearFeedCache()
    showToast('缓存已清理')
  } catch (error) {
    showToast(error.message || '清理失败', 'error')
  }
}

async function resetDevice() {
  if (!(await confirmDialog('重置设备指纹？将重新生成 X-App-Device 与请求签名。'))) return
  try {
    meta.value = await api.resetDevice()
    identityValue.value = ''
    clearFeedCache()
    showToast('设备参数已重置')
  } catch (error) {
    showToast(error.message || '重置失败', 'error')
  }
}

async function saveIdentity() {
  const value = identityValue.value.trim()
  if (!value || savingIdentity.value) return
  savingIdentity.value = true
  try {
    meta.value = await api.setDeviceIdentity({ mode: identityMode.value, value })
    identityValue.value = ''
    clearFeedCache()
    showToast('自定义设备标识已生效，请刷新动态评论查看')
  } catch (error) {
    showToast(error.message || '保存失败', 'error')
  } finally {
    savingIdentity.value = false
  }
}

async function autoAcquireDuid() {
  if (acquiringDuid.value) return
  acquiringDuid.value = true
  try {
    meta.value = await api.acquireDuid()
    clearFeedCache()
    showToast('已自动获取设备标识，请刷新动态评论查看')
  } catch (error) {
    showToast(error.message || '获取失败', 'error')
  } finally {
    acquiringDuid.value = false
  }
}

async function wipeFavorites() {
  if (!(await confirmDialog('清空全部本地收藏？'))) return
  clearFavorites()
  showToast('已清空收藏')
}

async function wipeHistory() {
  if (!(await confirmDialog('清空全部浏览历史？'))) return
  clearHistory()
  showToast('已清空历史')
}

onMounted(loadMeta)
</script>

<template>
  <section class="view-column">
    <div class="view-head">
      <h2>设置</h2>
      <span class="muted">模拟客户端 {{ meta?.version || '16.2.0' }}</span>
    </div>

    <div class="view-scroll">
      <div class="settings-body">
        <section class="settings-section panel">
          <h3>外观</h3>
          <label class="row">
            <span>主题</span>
            <select class="input" :value="prefs.theme" @change="setPref('theme', $event.target.value)">
              <option value="auto">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </label>
          <label class="row">
            <span>字号 {{ prefs.fontSize }}px</span>
            <input
              class="range"
              type="range"
              min="12"
              max="18"
              step="1"
              :value="prefs.fontSize"
              @input="setPref('fontSize', Number($event.target.value))"
            />
          </label>
          <label class="row">
            <span>默认首页</span>
            <select class="input" :value="prefs.defaultTab" @change="setPref('defaultTab', $event.target.value)">
              <option v-for="tab in tabs" :key="tab.key" :value="tab.key">{{ tab.label }}</option>
            </select>
          </label>
        </section>

        <section class="settings-section panel">
          <h3>数据与隐私</h3>
          <div class="row">
            <div>
              <strong>清理临时缓存</strong>
              <p class="muted">清理本地接口、图片、列表与频道临时缓存，不影响收藏与历史。</p>
            </div>
            <button class="btn" type="button" @click="clearCache">清理</button>
          </div>
          <div class="row identity-row">
            <div class="identity-head">
              <div>
                <strong>自定义设备标识（可选）</strong>
                <p class="muted">
                  仅保存在本机且不回显原文，保存后自动清除旧会话缓存。
                  <template v-if="acquiredAtLabel">（上次获取：{{ acquiredAtLabel }}，已持久化在本机）</template>
                </p>
              </div>
              <span class="chip">{{ identityStatusLabel }}</span>
            </div>
            <div class="identity-form">
              <select v-model="identityMode" class="input" aria-label="设备标识类型">
                <option value="szlm">szlmId</option>
                <option value="deviceCode">完整 X-App-Device</option>
              </select>
              <input
                v-model="identityValue"
                class="input identity-input"
                type="password"
                autocomplete="off"
                :placeholder="identityMode === 'szlm' ? '粘贴 szlmId 或官方酷安复制的 OAID 文本' : '粘贴完整 X-App-Device'"
                aria-label="设备标识内容"
                @keydown.enter.prevent="saveIdentity"
              />
              <button
                class="btn primary"
                type="button"
                :disabled="savingIdentity || !identityValue.trim()"
                @click="saveIdentity"
              >
                保存
              </button>
              <button
                class="btn"
                type="button"
                :disabled="acquiringDuid"
                @click="autoAcquireDuid"
              >
                {{ acquiringDuid ? '获取中…' : '自动获取' }}
              </button>
            </div>
          </div>
          <div class="row">
            <div>
              <strong>重置设备参数</strong>
              <p class="muted">重新生成设备码与签名，用于接口异常时排查。</p>
            </div>
            <button class="btn" type="button" @click="resetDevice">重置</button>
          </div>
          <div class="row">
            <div>
              <strong>收藏与浏览历史</strong>
              <p class="muted">保存在 uTools 数据库（可随 uTools 账号云同步），不会上传至第三方。</p>
            </div>
            <div class="actions">
              <button class="btn" type="button" @click="wipeFavorites">清空收藏</button>
              <button class="btn" type="button" @click="wipeHistory">清空历史</button>
            </div>
          </div>
        </section>

        <section class="settings-section panel">
          <h3>关于</h3>
          <div class="row">
            <div>
              <strong>非官方客户端</strong>
              <p class="muted">C001 与酷安网无隶属关系；接口来自客户端行为，可能随时失效。</p>
            </div>
            <button class="btn" type="button" @click="router.push('/about')">详情</button>
          </div>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.view-column {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.view-head {
  flex: 0 0 54px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border);
}

h2 {
  margin: 0;
  font-size: 1em;
}

.view-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.settings-body {
  max-width: 720px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.settings-section {
  padding: 14px 16px;
}

h3 {
  margin: 0 0 10px;
  font-size: 0.92em;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 9px 0;
  border-bottom: 1px solid var(--border);
}

.row:last-child {
  border-bottom: 0;
}

.row > div {
  min-width: 0;
}

.row strong {
  font-size: 0.9em;
}

.row p {
  margin: 2px 0 0;
  font-size: 0.78em;
}

.range {
  width: 180px;
}

.actions {
  display: flex;
  gap: 6px;
}

.identity-row {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

.identity-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.identity-form {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.identity-input {
  flex: 1;
  min-width: 180px;
}
</style>
