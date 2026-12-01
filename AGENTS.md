# C001 项目级开发规范（uTools 自用插件工程）

> 依据：uTools 官方开发文档（`.agents/skills/utools-plugin-dev/references/`）、`utools-api-types`（v8.0.0），以及 `demo/c001apk-main` 的接口实现。
> 本文是本仓库开发、重构与测试的工程规范；与 uTools 运行时行为冲突时，以 `utools-api-types` 与官方运行时文档为准。
>
> 配套文档：
> - `docs/coolapk-api.md`：酷安移动端接口参考（请求头、签名、端点、响应模型）。
> - `docs/execution-plan.md`：分阶段执行计划与验收标准。

---

## 0. 项目定位与红线

- **产品定位**：个人自用的 uTools **非官方**酷安只读浏览客户端，以「唤起即看」为核心：首页信息流、动态详情与评论、搜索、用户主页、应用详情、话题/数码、图片查看、链接解析。
- **纯自用约定**：本项目仅用于个人自用，**不再按 uTools 插件市场公开发布/审核标准做限制**；保留 `shared/szlm.cjs` 按需自动取号与 `shared/api.cjs` 7 天后验证码轮换能力。
- **数据来源**：本机直连 `api.coolapk.com` / `api2.coolapk.com`，并按需连接数盟设备标识服务获取本机 DUID，请求头与 `X-App-Token` 签名复刻酷安客户端实现。
- **不建中转服务**：插件不自建服务器、不上传用户数据、不接入第三方统计或广告 SDK。
- **禁止滥用**：禁止批量抓取、自动化刷互动、并发轰炸。所有 API 请求维持克制的并发与频率限制（并发 ≤ 2、同端点间隔 ≥ 300ms）。
- **非官方声明**：README 与插件内「关于」页需明示「非酷安官方客户端，与酷安网无隶属关系；仅限个人自用」。

---

## 1. 运行环境与架构约束

### 1.1 uTools Runtime

- 插件运行于官方管理的 **uTools Runtime**（PiDeck 记录的参考基线为 Electron `34.5.8` / Chromium `132` / Node.js `20.19.1`；实际以 uTools 官方当前发布为准）。
- 主界面运行在 `BrowserView`，可被用户分离为独立窗口（`onPluginDetach`）。
- 所有 uTools API 调用必须以官方文档与 `utools-api-types` 签名为准，禁止编造未文档化的 API、参数或行为。

### 1.2 三层职责

| 层 | 位置 | 职责 | 禁止 |
| --- | --- | --- | --- |
| 渲染层 | `src/`（Vue 3） | 界面、路由、交互、渲染已脱敏的业务数据 | 直接发起酷安 HTTP 请求；接触 Cookie / `X-App-Token` / 密码明文；使用 `eval` / 远程脚本 |
| 桥接层 | `public/preload.js` | 生命周期监听、入参校验、把 `shared/*.cjs` 封装为单一命名空间 `window.c001Bridge` | 暴露 `fs` / `child_process` / 通用 `request(url)` / 任意路径读写 |
| 本地能力层 | `shared/*.cjs` | HTTP、签名、Cookie、登录、API 封装、本地存储 | 编译/混淆；回传凭证原文；越界访问文件系统 |

**硬性要求：所有酷安网络请求必须在 preload/Node 侧完成。** 原因：`api.coolapk.com` 无浏览器 CORS 授权，且 Cookie/签名凭证不得进入渲染层。

---

## 2. 目录结构

```text
c001/
├─ public/
│  ├─ plugin.json          # uTools 插件清单（构建复制到 dist/）
│  ├─ preload.js           # 渲染层 ↔ Node/uTools 薄桥接层（保持明文、最小暴露）
│  └─ logo.png             # 原创插件图标（256×256 RGBA PNG）
├─ shared/                 # Preload 与 dev-server 共用 Node 模块（明文 .cjs）
│  ├─ constants.cjs        # 客户端固定常量、限速与分页参数
│  ├─ signer.cjs           # X-App-Device / X-App-Token v2/v3 生成（纯函数）
│  ├─ szlm.cjs             # 数盟 DUID 报文编解码、取号与请求取消
│  ├─ http.cjs             # 域名白名单、超时、重试、防爆解压、302、限速与穿透取消
│  ├─ api.cjs              # 端点封装（只暴露业务方法，不暴露通用请求）
│  ├─ images.cjs           # 图片代理：域名/MIME 白名单、Referer、两级缓存（内存+磁盘 LRU）
│  └─ local-store.cjs      # 本机设备参数原子落盘与临时缓存清理
├─ src/                    # Vue 3 + Vite 前端界面层
│  ├─ App.vue              # 主框架、路由出口、全局状态协调
│  ├─ main.js              # 应用入口（挂载 router）
│  ├─ router.js            # hash 路由（home/search/favorites/history/settings/about）
│  ├─ dev-bridge.js        # 无 uTools 时的浏览器预览 mock/联调桥（与 preload 契约一致）
│  ├─ api/                 # 渲染层对 window.c001Bridge 的薄封装与错误归一化
│  ├─ stores/              # 组合式共享状态（appState、prefs、feed-cache）
│  ├─ components/          # FeedCard / ReplyItem / MediaGrid / ProxiedImage / RichText / 弹层等
│  ├─ views/               # Home / FeedDetail / Search / User / App / Topic / Product / Page / Favorites / History / Settings / About
│  └─ utils/               # 富文本清洗（带微缓存）、统一导航调度（navigation.js）、链接分类、收藏/历史存储与迁移
├─ tests/                  # Vitest 单元测试
├─ docs/                   # 接口文档与执行计划
├─ .agents/skills/         # 项目级 AI 开发 Skills
├─ scripts/dev-api.cjs     # dev-only 真实接口代理（/__c001/api，仅绑定 127.0.0.1）
├─ vite.config.mjs         # 生产构建（IIFE + 复制 shared/*.cjs 与完整 bcryptjs + HTML/CSP 改写）
└─ dist/                   # 最终本地安装的 uTools 插件目录（不纳入 Git）
```

- `shared/*.cjs` 保持明文可读，便于排查与调试。
- `preload.js` 引用的第三方包 `bcryptjs` 为纯 JS 实现，构建时完整复制到 `dist/node_modules/bcryptjs`；禁止引入原生二进制依赖（`.node`/`.exe`/`.dll`/`.so`/`.dylib`）。

---

## 3. `plugin.json` 与入口规范

### 3.1 基础字段

- `main`：相对路径 `index.html`，生产包禁止指向远程 URL。
- `logo`：相对路径 `logo.png`；**禁止 uTools 默认图标**（SHA-256 `c4a8ac6e06310f40e2512d44f5eace46376351f769ac689519a8ff486c18fe62`，来源：PiDeck 规范）及框架默认占位图；必须原创 256×256 RGBA PNG。
- `preload`：`preload.js`。
- `pluginSetting`：可选；默认 `single: true`、`height: 544`，可通过 `utools.setExpandHeight()` 动态调整。
- `development`：仅开发期配置；生产构建必须从 `dist/plugin.json` 中剥离。

### 3.2 `features` 与 `cmds`

- 字段名使用官方 `description`（**不要**沿用脚手架里的 `explain`）。
- `features` 至少 1 个有效功能，每个功能保持独立职责与唯一 `code`。
- 每个 `feature` 最多 5 个功能指令；名称 1~80 字符（推荐 ≤ 20），禁止控制字符、`\ / : * ? " < > |`、纯 Emoji/空白。

建议的首期入口：

| code | description | cmds |
| --- | --- | --- |
| `home` | C001 酷安首页（非官方） | 功能指令：`酷安`、`c001` |
| `search` | 搜索酷安动态 / 应用 / 用户 / 话题 | 功能指令：`酷安搜索`；`over` 可选（需合理 `maxLength`） |
| `open-link` | 识别并打开酷安链接 | 匹配指令 `regex`：仅匹配 `https?://(www\.)?coolapk\.com/(feed\|apk\|game\|t\|u)/...` 与 `coolmarket://...` |

约束：

- `regex` 禁止宽泛匹配（`/\.*/`、`/(.)+/`、`/[\s\S]*/` 会被忽略且审核不通过）；JSON 中反斜杠需双重转义。
- `open-link` 的 regex 应锚定整串纯链接（`^...$`）；分享文案中夹带的链接由插件内粘贴解析处理，不通过放宽 regex 匹配任意文本。
- `over` 必须设置合理的 `minLength` / `maxLength`（默认上限 10000，业务上应更小）。
- `features` 声明必须与实际实现严格一致，不得声明未实现的能力。

### 3.3 进入参数处理

- `preload.js` 顶层尽早注册 `utools.onPluginEnter`，事件入队并派发（如 `window.__c001EnterQueue` + `c001:enter`），避免 Vue 挂载晚于事件导致丢失；渲染层 `onMounted` 后补放队列。
- 区分 `action.type`：`text` 的 `payload` 是触发词本身；`over` / `regex` 的 `payload` 是用户输入文本；`img` 为 Base64 Data URL；`files` 为 `MatchFile[]`。
- `onPluginOut(isKill)`：`false` 时保存草稿/滚动位置；`true` 时取消在途请求并释放定时器。

---

## 4. Preload 架构与安全边界

### 4.1 工程安全原则

1. `preload.js` 及其 `require()` 的本地模块保持明文可读，禁止压缩、混淆或二进制依赖。
2. 禁止向 `window` 暴露 `fs`、`child_process`、`os`、`ipcRenderer` 或「任意路径读写 / 任意命令执行 / 任意 URL 请求」的通用方法。
3. 禁止远程代码执行：无远程 `<script>`、无 `eval()` / `new Function()`、无动态 `import(外部 URL)`。

### 4.2 桥接契约

- `preload.js` 仅做三件事：生命周期监听、单一命名空间 `window.c001Bridge` 暴露、跨进程入参白名单/安全字符集校验。
- `window.c001Bridge` 只暴露**业务语义方法**（如 `home.feed({tab, page, lastItem})`、`feed.detail({id})`），不暴露通用 `get(url, headers)`。
- 桥接方法的入参必须逐字段校验类型、长度、枚举或安全字符集；不接受渲染层传入的任意 URL、Host、Header、Cookie。
- `src/dev-bridge.js` 与 `preload.js` 的方法签名、返回结构、错误结构（`{ ok: false, error }`）保持一致。

### 4.3 网络与凭证边界

- 酷安业务域名白名单固定为 `api.coolapk.com`、`api2.coolapk.com`；`shared/szlm.cjs` 按需直连数盟服务获取本机 DUID；禁止把响应中的任意 `url` 字段直接透传给 `http.cjs` 执行。
- 图片仅允许 `*.coolapk.com`、`coolapk.com` 与 `pp.myapp.com`，响应 MIME 仅允许位图格式（排除 SVG），必须由 `shared/images.cjs` 代理：携带 `Referer: https://www.coolapk.com/` 与浏览器 UA；采用「内存 LRU（32MB/120 张）+ 临时目录磁盘 LRU（100MB/7 天）」两级缓存，经二进制传递至渲染层转 Blob URL。
- 评论接口返回 `messageStatus: err_request_captcha_v2` 时，按冷却与 7 天策略按需自动续签数盟 DUID，同时支持用户在页面点击「刷新设备标识并重试」或「查看原文」。
- Cookie（`SESSID`）、`X-App-Token`、设备码等**只存在于 Node 侧**；仅 `captureSetCookie` 精确捕获 `SESSID=`，不写入 `dbStorage`。
- 外链打开统一走 `utools.shellOpenExternal()`，且经 `new URL()` 校验只允许 `http:` / `https:`；拒绝 `file:`、`javascript:`、`data:`、`cmd:` 等协议。前端被拒后不得回退 `window.open`。

### 4.4 日志规范

- 允许记录：时间、方法、路径、HTTP 状态、耗时、业务 `status`/`message`、错误类型。
- 禁止记录：`Cookie`、`X-App-Token`、`X-App-Device`、`Authorization`、密码、手机号、完整响应体。
- 日志落盘仅在本机 `getPluginLocalDataPath()/logs`，按天分片、30 天保留，可一键清空。

---

## 5. 数据存储分级（核心红线）

依据官方 `storage.md` 与 `db.md`：

| 数据类别 | 存储机制 | 生命周期 | 云同步 | C001 示例 |
| --- | --- | --- | --- | --- |
| **用户数据** | `utools.db` / `utools.dbStorage` | 长期 | **是** | 本地收藏、浏览历史、搜索历史、黑白名单、界面偏好、首页 Tab 配置 |
| **应用本地数据** | `utools.getPluginLocalDataPath()` | 长期（本机） | **否** | **登录态（uid/username/token）**、`X-App-Device`、设备随机参数与 UA、操作日志、图片缓存索引 |
| **临时 / 可重建缓存** | `utools.getPluginTempPath()` | 运行期 / 短期 | **否** | 首页/详情接口短缓存、图片临时文件、调试导出 |
| **用户导出** | `utools.showSaveDialog()` | 用户管理 | **否** | 收藏导出 JSON/Markdown、设置备份 |

强制规则：

1. **登录凭证严禁写入 `dbStorage`**（会云端同步并可能被其它设备/插件读取）。登录态仅存本机 `auth.json`，退出登录立即删除。
2. **严禁向同步库写入缓存、日志、临时数据、Base64 大图、搜索索引**。
3. 向 `dbStorage.setItem` 写入前先 `JSON.stringify`，避免 Vue Reactive Proxy 经 IPC 克隆失败；读取兼容旧对象与 JSON 字符串。
4. `utools.db` 单文档最大 **1 MB**；集合型数据（收藏/历史）按条目分 key 并维护轻量索引，单文档控制在 850 KB 以内。
5. 本地目录需自行做版本兼容、配额与清理（缓存上限、过期时间）；临时目录数据不得视为持久化。
6. 敏感文件（`auth.json`）写入时使用 `fs.writeFileSync(path, data, { mode: 0o600 })`（Windows 尽力而为），并在备份/导出中排除。

---

## 6. 网络与签名规范

### 6.1 请求链路

```text
Vue 组件 → src/api/* → window.c001Bridge.* → preload.js 校验 → shared/api.cjs
        → shared/http.cjs（域名白名单/限速/解压/超时）→ 酷安域名
```

### 6.2 API / API2 公共请求头（由 `shared/api.cjs` 统一注入）

- `User-Agent`：`Dalvik/2.1.0 (Linux; U; Android <版本>; <机型> <构建号>) (#Build; <品牌>; <机型>; <构建号>; <版本>) +CoolMarket/<版本名>-<版本号>-universal`
- `X-Requested-With: XMLHttpRequest`
- `X-Sdk-Int` / `X-Sdk-Locale: zh-CN` / `X-App-Id: com.coolapk.market`
- `X-App-Token`：按 §6.3 每次（或短 TTL）生成（v3 签名）
- `X-App-Version` / `X-App-Code` / `X-Api-Version`：默认 `16.2.0` / `2604201` / `16`
- `X-App-Device`：按 §6.3 生成并本地持久化
- `X-Dark-Mode` / `X-App-Channel: coolapk` / `X-App-Mode: universal` / `X-App-Supported`
- `Content-Type: application/x-www-form-urlencoded`
- `Cookie`：内存中的 `SESSID` 原值（形如 `SESSID=...`）；尚未取得时为空字符串，不主动生成匿名会话。

### 6.3 签名模块（`shared/signer.cjs`）

- 必须实现为**纯函数 + 可注入熵源/时间源**，便于 Vitest 固定向量测试。
- `X-App-Device` 首次生成后持久化，非用户主动「重置机型」或更换设备标识不得变化。
- 签名支持 v2/v3，默认使用 v3（`buildAppTokenV3`）；bcrypt 使用纯 JS `bcryptjs`，异步执行，避免阻塞 Node 事件循环。
- Token 缓存 TTL ≤ 30 秒（同一进程内），过期或设备参数变化立即重算；不得持久化 token。

### 6.4 压缩、超时与重试

- `Accept-Encoding: gzip, deflate, br`；响应按 `Content-Encoding` 解压（`zlib`），并限制 `maxOutputLength: MAX_RESPONSE_BYTES` 防止 Zip Bomb。
- 连接/响应超时 15 秒；取消请求使用统一取消信号穿透 `throttle` / `acquire` / `delay` / `https.request`（`abortAll()`）。
- 仅对 GET 的网络错误、超时、5xx 做最多 1 次退避重试（300ms）；4xx、403/429 与业务 `message` 错误不重试。
- 跟随重定向时仍校验目标须为标准 `https:` 且无自定义端口、Host 在白名单内。

### 6.5 字符编码

- Query 与表单统一 `encodeURIComponent` / `URLSearchParams`，UTF-8；不得手工拼接未编码参数。

### 6.6 频率与反滥用

- 同一时刻并发请求 ≤ 2；同一端点最小间隔 ≥ 300 ms。
- 页面滚动加载必须节流，禁止预取用户未接近的页面。
- 不实现批量循环抓取、自动翻页到底、自动点赞/关注等行为。
- 收到 403/429/风控提示时立即停止重试并提示用户稍后再试。

### 6.7 错误归一化

- 统一错误结构：`{ code, message, httpStatus?, bizStatus?, retryable }`。
- `status`/`message` 为业务错误时透传可读文案（截断、去 HTML）。
- 登录态失效（未登录/`token` 过期）时清除本地登录态并提示重新登录，不自动重试。

---

## 7. 内容渲染与交互安全

1. **富文本**：动态/评论的 `message` 是服务端 HTML，渲染前必须经 `src/utils/rich-text.js` 的 DOMParser 白名单清洗（内置 LRU 微缓存）：仅保留 `b/strong/i/em/u/s/br/p/span/a/img/code/pre/blockquote` 等安全标签，剥离全部 `on*` 事件、`style`、`srcdoc`、`javascript:` 与协议相对 `//` 链接；渲染层只对清洗后的结果使用 `v-html`，并同时拦截左键与中键点击。
2. **链接分类与统一调度**：`coolmarket://`、`searchtab://` 与 `coolapk.com` 站内路径统一经 `src/utils/navigation.js` 调度为内部路由或详情面板；其它 `http(s)` 链接弹确认后 `shellOpenExternal`；未知或畸形协议一律拒绝。
3. **图片**：酷安图片有防盗链（缺少 `Referer: https://www.coolapk.com/` 或使用本地 Referer 会返回 567）。所有图片必须通过 `misc.image` / `ProxiedImage` / `loadImage` 代理为 Blob URL；禁止直接渲染服务端 http(s) 原图。代理只允许 `*.coolapk.com`、`coolapk.com` 与 `pp.myapp.com`，MIME 白名单仅允许位图（排除 SVG），缩略图使用 `.s.jpg` + OSS `x-oss-process=image/resize,w_480`；单图上限 5MB、内存缓存 32MB + 磁盘缓存 100MB/7 天；CSP `img-src` 允许 `data:` 与 `blob:`。
4. **表情**：`[xxx]` 表情码首期降级为原文展示；后续如引入表情资源，必须使用可授权素材，不得直接拷贝酷安客户端内置图片资源。
5. **剪贴板**：只在用户主动点击/粘贴时读取；禁止后台定时器轮询。
6. **不渲染远程脚本/iframe**：正文中的 `<iframe>`、`<script>`、`<object>`、`<embed>` 一律剥离。

---

## 8. 前端工程与构建

1. **技术栈**：Vue 3（`<script setup>`）+ Vite 8 + `vue-router`（`createWebHashHistory`，兼容 `file://`）。不引入 UI 框架重量级依赖；样式以本地 CSS 变量实现明暗主题。
2. **禁止远程资源**：所有 JS/CSS/字体/图标打包进 `dist/`；不得从 CDN 加载。
3. **`file://` 与 CSP 兼容（`vite.config.mjs`）**：
   - `base: './'`、`cssCodeSplit: false`、`rolldownOptions.output.format: 'iife'`、`modulePreload: false`。
   - 构建后钩子：剥离 `<script>` 的 `type="module"`/`crossorigin` 并移至 `</body>` 前；剥离 CSS `<link>` 的 `crossorigin`；复制 `shared/*.cjs` 到 `dist/shared/`；完整复制 `node_modules/bcryptjs` 到 `dist/node_modules/bcryptjs`；剥离 `dist/plugin.json` 的 `development`。
   - 注入 CSP：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'`。
4. **性能**：界面骨架与输入区目标 < 100 ms 可交互；信息流分页渲染（`PAGE_SIZE = 30`），长列表使用 `IntersectionObserver` 触底加载；详情页评论分页独立；单列表内存上限 300 条。
5. **Dev 预览**：
   - 浏览器预览：`src/dev-bridge.js` 注入 mock `window.c001Bridge`（固定 fixture，覆盖加载/空/错误三态）。
   - 真实数据联调：`node scripts/dev-api.cjs` 启动本机代理（`127.0.0.1:8787`），提供 `/__c001/api`，复用 `shared/http.cjs` + `shared/signer.cjs`；必须校验 `Origin` / `Host` 仅允许 `localhost` / `127.0.0.1` / `[::1]`，禁止暴露到公网。
6. **uTools 真机调试**：`npm run dev` 后用 `plugin.json` 的 `development.main` 指向 `http://localhost:5173`；生产构建会剥离该字段。

---

## 9. 测试与验证

### 9.1 本地验证

```bash
npm test       # Vitest 单元测试，须 100% 通过
npm run build  # 构建 dist/，须无报错
```

### 9.2 必测纯函数

- `signer.cjs`：设备码生成（Base64 → 反转 → 去 `=`/换行）、token v2/v3 各中间值、浮点时间戳格式化。
- `szlm.cjs`：设备报文编解码、XOR 加解密、DUID 校验与解析。
- `http.cjs`：域名白名单、查询拼接、防爆解压上限、取消中止。
- `src/utils/rich-text.js`：XSS 用例（`onerror`、`javascript:`、`//` 协议相对链接、`<script>`、`<iframe>`、属性注入）全部被剥离（Vitest 使用 `happy-dom` 环境）。
- `local-store.cjs`：原子写入、损坏 JSON 恢复。
- `images.cjs`：图片域名白名单、MIME 白名单、缩略图 URL 与两级缓存。
- `utils`：链接分类与防崩解码、收藏/历史迁移与字节预算、时间格式化、分页器（`page` / `lastItem` 推进与去重）。

---

## 10. 编码与协作规范

- **语言**：JavaScript（无 TypeScript 编译链），Node 侧 `.cjs`，浏览器侧 ES Module；公共类型用 JSDoc 注释。
- **风格**：2 空格缩进、单引号、语句末尾不加分号、对象/数组尾随逗号；Vue 组件文件 PascalCase，组合式函数 `useXxx`。
- **注释**：只解释“为什么”，不复述代码；安全相关分支必须写明拒绝原因。
- **错误处理**：禁止吞异常；禁止用假数据冒充成功；UI 必须区分「加载中 / 空 / 失败 / 需登录」。
- **改动纪律**：修改前先读相关文件；最小改动；不顺手重构、不格式化无关文件；不引入未使用依赖。
- **依赖新增**：必须说明用途、体积、许可证与是否纯 JS；禁止原生模块。
- **提交**：功能变更与构建产物分离，`dist/` 不入库；提交信息说明变更范围与验证方式。

---

## 11. 规范说明

- `preload.js` 及其依赖全部保持明文且在 Node 侧完成所有外部网络请求，保证浏览器渲染层零 CORS 问题与安全隔离。
- `utools.dbStorage` 仅用于同步收藏、浏览历史、搜索历史与偏好设置（单文档控制 ≤ 850 KB）；设备参数、Duid 冷却记录、图片缓存仅存本机。
