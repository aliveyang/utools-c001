# C001 项目级开发规范（uTools 插件工程）

> 依据：uTools 官方开发文档（`.agents/skills/utools-plugin-dev/references/`）、`utools-api-types`（v8.0.0）、PiDeck 工程规范（`../PiDeck/AGENTS.md`），以及 `demo/c001apk-main` 的接口实现。
> 本文是本仓库开发、重构、测试与提审自检的强制规范；与官方文档冲突时，一律以官方文档为准。
>
> 配套文档：
> - `docs/coolapk-api.md`：酷安移动端接口参考（请求头、签名、端点、响应模型）。
> - `docs/execution-plan.md`：分阶段执行计划与验收标准。

---

## 0. 项目定位与红线

- **产品定位**：uTools 内的**非官方**酷安浏览客户端，以「唤起即看」为核心：首页信息流、动态详情与评论、搜索、用户主页、应用详情、话题/数码、图片查看、链接解析；消息中心（P1，需登录）。后续阶段再引入登录后的互动能力（点赞、关注、回复、发布）。
- **数据来源**：用户本机直连 `api.coolapk.com` / `api2.coolapk.com` / `account.coolapk.com`，请求头与 `X-App-Token` 签名复刻 `demo/c001apk-main` 的实现。
- **不建中转服务**：插件不自建服务器、不上传用户数据、不接入第三方统计或广告 SDK。
- **禁止滥用**：禁止批量抓取、自动化刷互动、并发轰炸、绕过风控/付费内容、把接口用于商业分发。所有请求必须具备克制的频率限制（见 §6.6）。
- **非官方声明**：README、商店描述、插件内「关于」页必须明示「非酷安官方客户端，与酷安网无隶属关系；接口来自客户端公开行为，可能随时失效」。
- **风险提示**：使用登录能力存在账号被风控/封禁的风险，需在登录页与 README 中提示，由用户自行决定并承担。
- **命名**：产品暂定名 **C001**；不得使用酷安官方 Logo、名称暗示官方身份；图标必须原创（见 §3）。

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
│  ├─ signer.cjs           # X-App-Device / X-App-Token v2 生成（纯函数）
│  ├─ http.cjs             # 域名白名单、超时、重试、gzip/br 解压、302、限速
│  ├─ auth.cjs             # 登录流程、Cookie Jar、登录态本地读写、凭证脱敏
│  ├─ api.cjs              # 端点封装（只暴露业务方法，不暴露通用请求）
│  ├─ images.cjs           # 图片代理：域名白名单、Referer、OSS 缩略图、内存缓存
│  └─ local-store.cjs      # 本机配置/缓存/登录态落盘、路径与配额校验
├─ src/                    # Vue 3 + Vite 前端界面层
│  ├─ App.vue              # 主框架、路由出口、全局状态协调
│  ├─ main.js              # 应用入口（挂载 router）
│  ├─ router.js            # hash 路由（home/feed/user/app/topic/product/search/favorites/history/settings/about）
│  ├─ dev-bridge.js        # 无 uTools 时的浏览器预览 mock 桥（与 preload 对齐）
│  ├─ api/                 # 渲染层对 window.c001Bridge 的薄封装与错误归一化
│  ├─ stores/              # 组合式共享状态（登录态、偏好、临时筛选条件）
│  ├─ components/          # FeedCard / ReplyItem / MediaGrid / ProxiedImage / RichText / 弹层等
│  ├─ views/               # Home / FeedDetail / Search / User / App / Topic / Product / Favorites / History / Settings / About；Message（P1）
│  └─ utils/               # 富文本清洗（DOMParser 白名单）、链接分类、时间格式化、分页器、错误文案
├─ tests/                  # Vitest 单元测试
├─ docs/                   # 接口文档与执行计划
├─ .agents/skills/         # 项目级 AI 开发与审核自检 Skills
├─ scripts/dev-api.cjs     # dev-only 真实接口代理（/__c001/api，仅绑定 127.0.0.1）
├─ vite.config.mjs         # 生产构建（IIFE + 复制 shared/*.cjs 与 bcryptjs + HTML/CSP 改写）
└─ dist/                   # 最终打包提交到 uTools 的产物目录（不纳入 Git）
```

- `shared/*.cjs` 必须是逐行可读的明文源码；不得被压缩、混淆、编译或打包成单文件。
- 若 `preload.js` 引用第三方 npm 包（本项目为纯 JS 的 `bcryptjs`），必须在 `dist/node_modules` 中提交运行时必需文件与许可证（`package.json`、`umd/index.js`、`umd/package.json`、`LICENSE`），`umd` 子包保持 `"type": "commonjs"`；禁止任何原生二进制（`.node`/`.exe`/`.dll`/`.so`/`.dylib`）。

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

### 4.1 审核红线（绝对禁止）

1. `preload.js` 及其 `require()` 的本地模块**明文可读**，禁止编译、打包、单行压缩、混淆或 `.jsc`。
2. 发行包禁止包含无法核对的原生二进制；第三方依赖必须完整提交源码与许可证。
3. 禁止向 `window` 暴露 `fs`、`child_process`、`os`、`ipcRenderer` 或「任意路径读写 / 任意命令执行 / 任意 URL 请求」的通用方法。
4. 禁止远程代码执行：无远程 `<script>`、无 `eval()` / `new Function()`、无动态 `import(外部 URL)`。

### 4.2 桥接契约

- `preload.js` 仅做三件事：生命周期监听、单一命名空间 `window.c001Bridge` 暴露、跨进程入参白名单校验。
- `window.c001Bridge` 只暴露**业务语义方法**（如 `home.feed({tab, page, lastItem})`、`feed.detail({id})`、`auth.login({account, password, captcha})`），不暴露通用 `get(url, headers)`。
- 桥接方法的入参必须逐字段校验类型、长度、枚举与范围；不接受渲染层传入的任意 URL、Host、Header、Cookie、设备参数。
- `preload.js` 的 `!utools` 降级分支与 `src/dev-bridge.js` 的方法签名、返回结构、错误结构必须完全一致。

### 4.3 网络与凭证边界

- 域名白名单固定为 `api.coolapk.com`、`api2.coolapk.com`、`account.coolapk.com`；禁止把响应中的任意 `url` 字段直接透传给 `http.cjs` 执行。动态端点必须由 `api.cjs` 按「操作 → 路径模板」映射后构造。
- 图片仅允许 `*.coolapk.com` 与 `pp.myapp.com`，必须由 `shared/images.cjs` 代理：携带 `Referer: https://www.coolapk.com/` 与浏览器 UA，禁止直接 `<img>` 请求原图（会被防盗链拦截）。图片以 data URL 返回渲染层并转为 Blob URL，不落盘。
- 评论接口可能返回业务 `status:403`（升级提示）或 `messageStatus: err_request_captcha_v2`；**禁止绕过验证码**，UI 只做降级提示并引导「原文」查看。
- 应用下载的 302 `Location` 只允许 `https:`，且仅用于「复制链接 / 外部浏览器下载」，不得在插件内静默下载并执行。
- Cookie、`X-App-Token`、用户 `token`、密码**只存在于 Node 侧**；任何桥接返回值、日志、错误对象、页面状态中不得包含原文。
- 密码只在登录调用的参数中出现，不写入磁盘、不进日志、不缓存在渲染层 store。
- 外链打开统一走 `utools.shellOpenExternal()`，且经 `new URL()` 校验只允许 `http:` / `https:`；拒绝 `file:`、`javascript:`、`data:`、`cmd:` 等协议。前端被拒后不得回退 `window.open`。
- 不主动打开本地文件；不调用 `shellOpenPath` 处理远程下载物。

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

### 6.2 API / API2 公共请求头（由 `shared/http.cjs` 统一注入）

- `User-Agent`：`Dalvik/2.1.0 (Linux; U; Android <版本>; <机型> <构建号>) (#Build; <品牌>; <机型>; <构建号>; <版本>) +CoolMarket/<版本名>-<版本号>-universal`
- `X-Requested-With: XMLHttpRequest`
- `X-Sdk-Int` / `X-Sdk-Locale: zh-CN` / `X-App-Id: com.coolapk.market`
- `X-App-Token`：按 §6.3 每次（或短 TTL）生成
- `X-App-Version` / `X-App-Code` / `X-Api-Version`：默认 `13.4.1` / `2312121` / `13`；启动后可调用 `/v6/apk/detail`（`com.coolapk.market`）刷新版本名与版本号，`X-Api-Version` 固定 `13`
- `X-App-Device`：按 §6.3 生成并本地持久化
- `X-Dark-Mode` / `X-App-Channel: coolapk` / `X-App-Mode: universal` / `X-App-Supported`
- `Content-Type: application/x-www-form-urlencoded`
- 登录后：`Cookie: uid=<uid>; username=<URL 编码后的 username>; token=<token>`；未登录：`Cookie` 头为内存中的 `SESSID` 原值（形如 `SESSID=...`）；尚未取得时为空字符串，不主动生成匿名会话。

**账号域名例外**：`account.coolapk.com` 的登录/验证码请求使用 `LoginCookiesInterceptor` 的独立请求头集（不使用 `X-App-Token`/`X-App-Device`），具体见 `docs/coolapk-api.md` §3.2 与 §4。

具体取值与算法见 `docs/coolapk-api.md` §2。

### 6.3 签名模块（`shared/signer.cjs`）

- 必须实现为**纯函数 + 可注入熵源/时间源**，便于 Vitest 固定向量测试。
- `X-App-Device` 首次生成后持久化，非用户主动「重置机型」不得变化。
- `X-App-Token` 的生成必须严格复刻：`timestamp → base64 → MD5 → token 拼装 → base64 → bcrypt → "$2y" 替换 → base64`。
- 时间戳使用与 Android `Float.toString()` 一致的浮点秒字符串（科学计数法形态），不得用 `Date.now()/1000` 的 JS 默认格式替代。
- bcrypt 使用纯 JS `bcryptjs`，成本因子 10；异步执行，避免阻塞 Node 事件循环。
- Token 缓存 TTL ≤ 30 秒（同一进程内），过期或设备参数变化立即重算；不得持久化 token。

### 6.4 压缩、超时与重试

- `Accept-Encoding: gzip, deflate, br`；响应必须按 `Content-Encoding` 解压（`zlib`）。
- 连接/响应超时 15 秒；取消请求使用 `AbortController`/`req.destroy()`。
- 仅对 GET 的网络错误、超时、5xx 做最多 1 次退避重试（300ms）；4xx、403/429 与业务 `message` 错误不重试。
- 仅应用下载端点使用 `followRedirects: false` 读取 `Location`；其余跟随重定向但最终 Host 仍须在白名单内。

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

1. **富文本**：动态/评论的 `message` 是服务端 HTML，渲染前必须经 `src/utils/rich-text.js` 的 DOMParser 白名单清洗：仅保留 `b/strong/i/em/u/s/br/p/span/a/img/code/pre/blockquote` 等安全标签，剥离全部 `on*` 事件、`style`、`srcdoc`、`javascript:`；渲染层只对清洗后的结果使用 `v-html`，禁止直接渲染原始响应。
2. **链接分类**：`coolmarket://`（客户端注册的 scheme）与 `coolapk.com` 站内路径（`/feed /u /apk /game /t`）映射为插件内部路由；其它 `http(s)` 链接弹确认后 `shellOpenExternal`；未知协议一律拒绝。
3. **图片**：酷安图片有防盗链（缺少 `Referer: https://www.coolapk.com/` 或使用本地 Referer 会返回 567）。所有图片必须通过 `misc.image` / `ProxiedImage` / `loadImage` 代理为 Blob URL；禁止直接渲染服务端 http(s) 原图。代理只允许 `*.coolapk.com` 与 `pp.myapp.com`，缩略图使用 `.s.jpg` + OSS `x-oss-process=image/resize,w_480`；单图上限 5MB、Node 缓存总上限 32MB；CSP `img-src` 允许 `data:` 与 `blob:`。
4. **表情**：`[xxx]` 表情码首期降级为原文展示；后续如引入表情资源，必须使用可授权素材，不得直接拷贝酷安客户端内置图片资源。
5. **剪贴板**：只在用户主动点击/粘贴时读取；禁止后台定时器轮询。
6. **不渲染远程脚本/iframe**：正文中的 `<iframe>`、`<script>`、`<object>`、`<embed>` 一律剥离。

---

## 8. 前端工程与构建

1. **技术栈**：Vue 3（`<script setup>`）+ Vite 8 + `vue-router`（`createWebHashHistory`，兼容 `file://`）。不引入 UI 框架重量级依赖；样式以本地 CSS 变量实现明暗主题。
2. **禁止远程资源**：所有 JS/CSS/字体/图标打包进 `dist/`；不得从 CDN 加载。
3. **`file://` 与 CSP 兼容（`vite.config.mjs`）**：
   - `base: './'`、`cssCodeSplit: false`、`rolldownOptions.output.format: 'iife'`、`modulePreload: false`。
   - 构建后钩子：剥离 `<script>` 的 `type="module"`/`crossorigin` 并移至 `</body>` 前；剥离 CSS `<link>` 的 `crossorigin`；复制 `shared/*.cjs` 到 `dist/shared/`；复制 `node_modules/bcryptjs` 到 `dist/node_modules/`；剥离 `dist/plugin.json` 的 `development`。
   - 注入 CSP：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'`。
4. **性能**：界面骨架与输入区目标 < 100 ms 可交互；信息流分页渲染（`PAGE_SIZE = 30`），长列表使用 `IntersectionObserver` 触底加载；详情页评论分页独立；单列表内存上限 300 条。
5. **Dev 预览**：
   - 浏览器预览：`src/dev-bridge.js` 注入 mock `window.c001Bridge`（固定 fixture，覆盖加载/空/错误三态）。
   - 真实数据联调：`node scripts/dev-api.cjs` 启动本机代理（`127.0.0.1:8787`），提供 `/__c001/api`，复用 `shared/http.cjs` + `shared/signer.cjs`；必须校验 `Origin` / `Host` 仅允许 `localhost` / `127.0.0.1` / `[::1]`，禁止暴露到公网。
6. **uTools 真机调试**：`npm run dev` 后用 `plugin.json` 的 `development.main` 指向 `http://localhost:5173`；生产构建会剥离该字段。

---

## 9. 测试、自检与提审

### 9.1 本地验证

```bash
npm test       # Vitest 单元测试，须 100% 通过
npm run build  # 构建 dist/，须无报错
```

### 9.2 必测纯函数

- `signer.cjs`：设备码生成（Base64 → 反转 → 去 `=`/换行）、token v2 各中间值、浮点时间戳格式化。
- `src/utils/rich-text.js`：XSS 用例（`onerror`、`javascript:`、`<script>`、`<iframe>`、属性注入）全部被剥离（Vitest 使用 `happy-dom` 环境）。
- `local-store.cjs`：路径穿越、配额、损坏 JSON 恢复。
- `images.cjs`：图片域名白名单、http→https、缩略图 URL 与 MIME 归一化。
- `utils`：链接分类、时间格式化、分页器（`page` / `lastItem` 推进与去重）、富文本 XSS 清洗。

### 9.3 提审前自检清单（以 `dist/` 为对象）

- [ ] `dist/logo.png` 为原创设计，SHA-256 ≠ 默认图标哈希。
- [ ] `dist/preload.js`、`dist/shared/*.cjs` 明文可读，无压缩/混淆/`.jsc`；`dist/node_modules/bcryptjs` 完整且纯 JS。
- [ ] `dist/` 无 `.git`、`.agents`、`tests/`、`*.map`、`.exe/.dll/.so/.dylib/.node` 等残留或未核验二进制。
- [ ] `dist/plugin.json` 无 `development` 字段，`main` 指向本地 `index.html`。
- [ ] `dist/` 无远程 `<script>`、`eval`、`new Function`、远程字体/图片依赖、剪贴板轮询。
- [ ] 网络请求仅来自 `dist/shared/*.cjs`，域名白名单固定，无通用 URL 代理能力；图片仅走 `images.cjs` 白名单代理。
- [ ] 评论接口返回验证码/升级提示时，界面只提示并可跳原文，无验证码绕过逻辑。
- [ ] `utools.dbStorage` 仅存用户数据，无缓存/日志/凭证/大图。
- [ ] 界面与商店描述含「非官方、学习用途、账号风险」声明；无夸大功能描述。
- [ ] 未使用酷安官方 Logo/素材；图标与截图原创或已获授权。
- [ ] 登录/退出/清除数据路径可用，退出登录后本机无残留 token。
- [ ] `npm test` 与 `npm run build` 结果真实记录，未验证项不得声称通过。

### 9.4 提审风险与应对

- 第三方服务类插件可能被要求补充说明或拒绝上架：提前准备「数据流向说明」「非官方声明」「权限用途说明」，不承诺上架成功。
- 审核问询时明确：`APP_LABEL` 是客户端固定签名常量（不是用户凭证、不涉及用户数据）；插件不收集、不上传用户数据，请求由用户本机直连酷安域名。
- 若审核要求移除登录或互动能力，应能通过构建开关降级为纯浏览模式（功能开关集中管理）。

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

## 11. 与 PiDeck 规范的差异说明

本规范沿用 PiDeck 的 uTools 工程红线（preload 明文、存储分级、构建兼容、提审自检），差异点：

1. **网络必须在 preload**：PiDeck 通过子进程调用本地 CLI；C001 直接由 Node 侧发起 HTTPS 请求，因此额外规定域名/路径白名单、限速、解压与凭证边界。
2. **登录凭证本地隔离**：PiDeck 保存模型 API Key 于本机配置；C001 的酷安账号 Cookie/token 同样只存本机，且**明确禁止**写入 `dbStorage`。
3. **第三方内容渲染**：新增 HTML 清洗、链接分类与图片协议限制，防止服务端内容注入。
4. **合规风险更前置**：非官方客户端需在提审前完成声明、素材原创性与能力降级预案。
