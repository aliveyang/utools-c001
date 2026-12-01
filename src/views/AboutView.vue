<script setup>
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api/client.js'
import { confirmDialog, showToast } from '../stores/app.js'

const router = useRouter()
const meta = ref(null)

async function loadMeta() {
  try {
    meta.value = await api.meta()
  } catch {
    meta.value = null
  }
}

async function openWeb() {
  if (!(await confirmDialog('在浏览器打开酷安网页版？'))) return
  try {
    await api.openExternal('https://www.coolapk.com/')
  } catch (error) {
    showToast(error.message || '打开失败', 'error')
  }
}

onMounted(loadMeta)
</script>

<template>
  <section class="view-column">
    <div class="view-head">
      <h2>关于 C001</h2>
      <span class="muted">模拟客户端 v{{ meta?.version || '13.4.1' }}</span>
    </div>
    <div class="view-scroll">
      <div class="about-body">
        <section class="panel about-card">
          <h3>C001 · 酷安浏览</h3>
          <p class="muted">
            uTools 内的非官方酷安纯浏览插件：支持首页信息流、动态详情与评论、搜索、
            用户、应用、话题与数码详情，以及收藏与浏览历史记录。
          </p>
        </section>

        <section class="panel about-card">
          <h3>非官方声明</h3>
          <p class="muted">
            本插件与酷安网无隶属关系，未获得官方授权。接口来自酷安 Android 客户端的公开行为，
            可能随时变更或失效；请勿用于商业用途、批量抓取或自动化互动。
          </p>
        </section>

        <section class="panel about-card">
          <h3>数据流向</h3>
          <p class="muted">
            请求由你的本机直接发往 api.coolapk.com / api2.coolapk.com；
            插件不自建服务器、不上传用户数据、不接入第三方统计。
            收藏、历史与偏好保存在 uTools 数据库（可随 uTools 账号同步），设备参数仅保存在本机。
          </p>
        </section>

        <section class="panel about-card">
          <h3>当前限制</h3>
          <ul class="muted">
            <li>评论列表与部分话题/数码列表需要酷安验证码，插件不绕过验证，仅提示在原文查看。</li>
            <li>本插件定位为匿名只读浏览，不提供账号登录、点赞、评论或发布等互动能力。</li>
            <li>「应用」频道依赖 Android 本地应用扫描，桌面端不移植。</li>
            <li>正文与图片版权归原作者与酷安所有。</li>
          </ul>
        </section>

        <div class="about-actions">
          <button class="btn" type="button" @click="router.push('/settings')">返回设置</button>
          <button class="btn primary" type="button" @click="openWeb">打开酷安网页版</button>
        </div>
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

.about-body {
  max-width: 720px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.about-card {
  padding: 14px 16px;
}

h3 {
  margin: 0 0 6px;
  font-size: 0.94em;
}

p,
li {
  font-size: 0.84em;
  line-height: 1.7;
}

ul {
  margin: 0;
  padding-left: 18px;
}

.about-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
