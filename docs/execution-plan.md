# C001 执行计划：把 c001apk-main 复刻为 uTools 三栏浏览器

> 状态：**方案文档阶段**（本次不写业务代码）。
> 已确认的决策：
> 1. 首期（MVP）**只读浏览**，不做登录与写操作；
> 2. 发布目标 **先本地安装验证，再择机提交 uTools 商店**；
> 3. 界面采用 **桌面三栏**；
> 4. 开发阶段 **允许匿名只读联调**（不登录、不写操作、限速）。
>
> 配套文档：[`AGENTS.md`](../AGENTS.md)（工程规范）、[`docs/coolapk-api.md`](./coolapk-api.md)（接口参考）。

---

## 0. 实施进度与验证记录（2026-12-01）

### 已完成

- **M0 工程基线**：脚手架示例已移入回收站；`package.json`、`vite.config.mjs`、`vitest.config.mjs`、`plugin.json`、`preload.js`、三栏 AppShell 全部落地；构建产物复制 `shared/*.cjs` 与 `bcryptjs`，并剥离 `development`、注入 CSP。
- **M1 网络与签名**：`signer.cjs`、`http.cjs`、`local-store.cjs`、`auth.cjs`、`api.cjs`、`images.cjs` 完成；真实匿名只读请求验证 token 被服务端接受。
- **M2 首页与动态**：头条/热榜/话题/数码/酷图、二级 Tab、动态详情、投票、评论降级提示、图片代理与查看器、Blob 渲染。
- **M3 搜索与实体页**：搜索（动态/应用/游戏/数码/用户/话题）、用户详情、应用详情与应用评论、话题/数码详情与 `tabList → dataList` 讨论列表。
- **M4 本地能力**：本地收藏/历史、设置（主题/字号/默认首页/清缓存/重置设备）、深色主题、免责声明。
- **M5 构建与自检**：`npm test` 8 个文件 29 个用例全部通过；`npm run build` 成功；`dist/` 自检通过（原创图标、无原生二进制、无开发 fixture、CSP 含 Blob、图片模块与 bcryptjs 完整）。

### 审计清理（2026-12-01）

- **移除不可达 / 未实现入口**：动态号文章详情（无稳定入口，`type: 'all'` 为试探值）、首页「关注」占位与 `LoginPrompt`。
- **移除无用代码**：`src/main.css`、未使用的偏好 `imageQuality` / `openLinkOutside`、preload 中无调用方的 `picture.list` / `feed.voteComments` / `feed.answers` / `search.tags` / `user.profile` / `settings.getPrefs` / `settings.setPrefs` 桥接，以及 `shared/api.cjs` 中对应的无调用方端点封装（`picture/list`、`vote/commentList`、`question/answerList`、`feed/searchTag`、`user/profile`、`dyhArticle/list`、`loadShareUrl`、`apk/download`）。
- **性能**：图片按视口懒代理（列表头像/媒体与正文内图），失败结果不永久缓存；Blob URL 在淘汰/清缓存后延迟且安全释放；话题/数码讨论复用详情 `tabList`，翻页不再重复拉详情；收藏/历史改为内存缓存；GET 网络错误/5xx 单次退避重试（重试同样走限速链）。
- **体验**：评论验证码/403 时保留详情自带回复预览，其它分页错误显示行内重试；顶栏刷新同时刷新右侧详情；首页切换频道保留详情；详情 A→B 重置滚动位置；正文图片查看器使用原图并支持整篇图集；首页频道失败/空态可重试；收藏/历史跨组件实时更新；主题文案跟随系统深浅色；清理缓存会实际清空 Node 图片缓存索引。
- **链接声明**：`plugin.json` regex 仅保留已支持的 `feed|apk|game|t|u`，不再宣称未实现的 `n` / `web` / `faxian` / `album`。
- **只读审查后修复**：正文图集 blob URL 归一化、无 id 分页条目误去重、首页频道错误/空态、收藏/历史响应式、Blob URL 延迟释放、图片重定向域名校验、重试限速链、详情切换滚动复位、数码 Tab 无 `url` 过滤。

### 真实接口证据（匿名只读，已授权）

| 验证项 | 结果 |
| --- | --- |
| `indexV8` | HTTP 200，`data` 11 条 |
| `feed/detail` | 成功，正文 4350 字符，含真实图片与统计 |
| `feed/replyList` | 业务 `status:403` / “评论接口异常，请尝试升级到新版酷安”（预期降级场景） |
| `search`（feed） | 20 条 |
| `user/space` | 成功（uid/username/头像/统计） |
| `apk/detail` | 成功（微信 8.0.80） |
| 话题二级 Tab | 24 个 |
| 话题信息流 | 21 条 |
| 话题讨论（`tabList → dataList`） | 22 条 |
| 数码分类 | 14 个 |
| 数码讨论（`tabList → dataList`） | 23 条 |
| 图片代理 | 缩略图返回 `image/*`；直接裸链返回 HTTP 567，代理后正常 |

### UI 验证

- 三栏布局、真实首页（含图片）、话题二级 Tab、话题详情与讨论列表、动态详情、评论降级提示、收藏/历史、设置、深色主题均已通过浏览器预览验证。
- 图片以 Blob URL 渲染，无大面积破图；评论验证码场景显示“评论暂不可用”提示。

### 审计后 UI 回归（2026-12-01）

- 首页保留 5 个频道（「关注」占位已移除），30 张卡片正常渲染；首屏仅加载视口附近图片，滚动后继续加载，未出现占位图卡死。
- 动态详情：评论接口返回升级/验证码提示时，提示与详情自带回复预览同时显示（实测 6 条回复）。
- 话题详情讨论 Tab 可切换，加载更多 21 → 42 条；数码详情按「讨论」Tab 自动定位；应用详情 19 条评论；用户主页、搜索六类、设置与主题切换均通过。
- 顶栏「刷新」会同时重载右侧详情；首页切换频道保留当前详情；产品详情不再显示无直达地址的「原文」入口。
- 浏览器自动化对真实鼠标/键盘注入受限（Playwright click/press 无事件），交互以页面事件与合成键盘事件验证；核心数据路径均通过。

### 未完成 / 未验证

- **uTools 客户端内加载 `dist/plugin.json` 测试已按用户要求跳过（2026-12-01）**；接口、构建、浏览器预览与 `dist` 自检均已完成。
- 用户/应用详情的“真实数据 UI”未逐项点测（接口层已通过真实桥接联调；UI 结构与 mock 预览一致）。
- 登录、消息、点赞/关注/回复为 P1；发帖/OSS 上传/应用下载为 P2。
- 独立评论列表受服务端验证码/版本限制，C001 不绕过，仅降级提示；详情自带的 `replyRows` 预览仍可展示。
- 动态号文章、投票评论、问答回答、话题搜索、`user/profile` 未接入 MVP；`docs/coolapk-api.md` 保留为后续参考。
- 关注频道已从 MVP 界面移除，P1 登录能力就绪后再恢复。

---

## 1. 目标与范围

### 1.1 产品目标

在 uTools 中按 `Alt+空格` 唤起「C001」，用一个桌面三栏界面快速浏览酷安：

- 左栏：导航（首页各频道、搜索、本地收藏/历史、设置）。
- 中栏：信息流列表 / 搜索结果 / 用户动态等。
- 右栏：动态详情、评论、用户/应用/话题信息。

核心体验：**打开即看、列表与详情不丢上下文、链接一键识别**。

### 1.2 MVP（P0）功能清单

| 模块 | 功能 | 依赖接口 | 备注 |
| --- | --- | --- | --- |
| 启动 | 功能指令 `酷安` / `c001` 打开首页 | — | `onPluginEnter` 防丢队列 |
| 启动 | 识别酷安链接直接打开详情 | 路由解析 | `regex` 匹配 `coolapk.com` / `coolmarket://` |
| 首页 | 头条 | `indexV8`（api2） | 默认 Tab |
| 首页 | 热榜 | `dataList?url=/page?url=V9_HOME_TAB_RANKING` | — |
| 首页 | 话题 | `dataList?url=/page?url=V11_VERTICAL_TOPIC` + 二级 Tab | — |
| 首页 | 数码 | `product/categoryList` + 二级 `dataList` | — |
| 首页 | 酷图 | `dataList?url=/page?url=V11_FIND_COOLPIC` | — |
| 首页 | 关注 | `dataList?url=/page?url=V9_HOME_TAB_FOLLOW` | **P1**；MVP 不展示入口 |
| 首页 | 应用 | 本地已安装应用 + `apk/checkUpdate` | **不实现**（桌面端不可移植） |
| 动态 | 详情正文、图片、投票 | `feed/detail`（api2） | — |
| 动态 | 评论列表、排序、楼中楼 | `feed/replyList`（api2）、`replyList` 固定查询 | 独立评论接口可能要求新版/验证码；详情内嵌 `replyRows` 可展示，独立列表降级提示 |
| 动态 | 投票评论、问答回答 | `vote/commentList`、`question/answerList` | **P1**；MVP 不接入 |
| 搜索 | 动态/应用/游戏/数码/用户/话题 + 排序 | `search` | — |
| 搜索 | 话题搜索 | `feed/searchTag` | **P1**；MVP 未接入 |
| 用户 | 主页信息 + 动态列表 | `user/space`、`user/feedList` | — |
| 应用 | 应用详情 | `apk/detail` | 下载链接 P2 |
| 话题/数码 | 详情 + 讨论/点评列表 | `topic/newTagDetail` + `tabList → dataList`；`product/detail` + `tabList → dataList` | 实测 dataList 可匿名读取 |
| 文章 | 动态号文章 | `dyhArticle/list` | **P1**；无稳定入口，MVP 不接入 |
| 本地 | 收藏 / 浏览历史 | 纯本地 | 不依赖服务端 |
| 通用 | 图片查看、复制链接、外部浏览器打开 | 图片经 `shared/images.cjs` 代理 | 酷安图片有防盗链，必须带 Referer 代理 |
| 设置 | 主题、字号、缓存清理、机型重置、关于/声明 | — | — |

> 实测（2026-12）：评论接口在匿名/旧版本下返回“评论接口异常，请尝试升级到新版酷安”，新版下返回 `err_request_captcha_v2`；C001 不绕过验证码，只降级提示并可跳原文。话题/数码讨论列表走 `dataList`，不受该限制。

### 1.3 P1（MVP 之后）

- 登录（账号密码 + 图形验证码）、`checkLoginInfo` 恢复、退出。
- 消息中心、未读数、关注/粉丝列表。
- 点赞/取消、关注/取消、删除（自己的内容）、举报（外部浏览器）。
- 收藏单（`collection/list`）。

### 1.4 P2（按需）

- 回复（文本 + 图片）、发布动态、阿里云 OSS 直传、风控验证码。
- 应用下载直链（复制/外部浏览器）、应用更新检查（桌面端意义有限）。
- 表情本地渲染、更多卡片模板。

### 1.5 明确不做

- 短信登录（源码未实现，接口不可达）。
- 自动签到、批量点赞/关注、爬虫、自动翻页到底。
- 任何形式的验证码绕过、风控绕过、付费内容绕过。
- 自建中转服务器、数据上报、第三方统计。
- 复制酷安官方 Logo、内置表情图片、UI 素材。

---

## 2. 关键决策（ADR）

| 编号 | 决策 | 理由 | 代价/风险 |
| --- | --- | --- | --- |
| D1 | **所有酷安请求走 preload/Node** | 浏览器 CORS 不允许；Cookie/token 不能进渲染层 | Node 侧需实现签名、解压、限速 |
| D2 | 签名用 **纯 JS `bcryptjs`** | 无原生二进制，满足审核与跨平台 | CPU 开销；token 缓存 ≤ 30s + 异步计算 |
| D3 | **只读优先** | 不碰账号风控与写操作验证码，提审风险最低 | 首期无互动，粘性稍弱 |
| D4 | **Vue 3 + vue-router（hash）+ 无 Pinia** | 轻量、与现有脚手架一致、`file://` 兼容 | 复杂状态需自行组织 composable |
| D5 | **登录态只存本机** | 避免 `dbStorage` 云同步凭证 | 换机需重新登录 |
| D6 | 富文本在渲染层 **DOMParser 白名单清洗** | 无需引入 jsdom；DOMParser 解析惰性、可控 | 必须严格测试 XSS |
| D7 | Dev 双模式：mock + 本地代理 | 浏览器可预览；真实接口可联调 | 多维护一个 dev 中间件 |
| D8 | 数据按「万能实体」建模 | 服务端 `HomeFeedResponse.Data` 就是这一形状 | TS/JSDoc 类型较宽，需 `entityType` 判别 |
| D9 | 「应用」首页 Tab 不做 | 依赖 Android `PackageManager`，桌面端无对应概念 | 应用详情仍可从搜索/链接进入 |
| D10 | 动态路径使用 **操作/预设枚举**，不接受任意 URL | 防止桥接层变成通用代理 | 新增入口需改 `api.cjs` 映射 |

---

## 3. 技术架构

### 3.1 分层

```text
┌───────────────────────────── uTools BrowserView ─────────────────────────────┐
│ Vue 3 视图层                                                                  │
│  AppShell / 三栏布局 / router / stores / components / utils(rich-text, links) │
│  window.c001Bridge（只含业务语义方法，不含 token/cookie/通用请求）             │
└───────────────────────────────────┬───────────────────────────────────────────┘
                                    │ 入参校验 + 业务方法
┌───────────────────────────────────▼───────────────────────────────────────────┐
│ preload.js（CommonJS，明文）                                                   │
│  生命周期：onPluginEnter 队列 / onPluginOut / onPluginDetach                   │
│  桥接：window.c001Bridge = { app, home, feed, search, user, app, topic, ... }  │
└───────────────────────────────────┬───────────────────────────────────────────┘
                                    │ require
┌───────────────────────────────────▼───────────────────────────────────────────┐
│ shared/*.cjs                                                                  │
│  api.cjs         端点/预设映射、响应裁剪、错误归一化                          │
│  http.cjs        域名白名单、https.request、gzip/br、超时、限速、302           │
│  signer.cjs      X-App-Device / X-App-Token v2                                │
│  auth.cjs        Cookie Jar、登录流程（P1）、登录态文件                        │
│  local-store.cjs 本机配置/缓存/日志、路径与配额校验                            │
└───────────────────────────────────┬───────────────────────────────────────────┘
                                    │ HTTPS
                    api.coolapk.com / api2.coolapk.com / account.coolapk.com
```

### 3.2 桥接契约（MVP）

统一返回 `{ ok: true, data }` / `{ ok: false, error: { code, message, retryable } }`；渲染层只认这一层，不接触 HTTP 细节。

| 命名空间.方法 | 入参 | 返回 | 对应接口 |
| --- | --- | --- | --- |
| `app.meta()` | — | `{ version, loggedIn, uid, username, avatar }` | 本地 |
| `home.feed({ tab, page, firstItem, lastItem, firstLaunch })` | `tab` ∈ `top`/`rank`/`coolPic` | `HomeFeedResponse` | `indexV8` / `dataList` |
| `home.topicTabs()` | — | 二级 Tab 列表（含不透明 `tabKey`） | `dataList?url=V11_VERTICAL_TOPIC` |
| `home.topicFeed({ preset, tabKey, page, lastItem })` | `preset` ∈ `topic`/`product`；`tabKey` 由 `home.topicTabs()` 返回，Node 侧解析为已缓存 URL | `HomeFeedResponse` | `dataList` |
| `product.categories()` | — | 分类列表 | `product/categoryList` |
| `feed.detail({ id, rid })` | — | `FeedContentResponse` | `feed/detail` |
| `feed.replies({ id, listType, page, firstItem, lastItem, discussMode, feedType, blockStatus, fromFeedAuthor })` | — | `TotalReplyResponse` | `feed/replyList` |
| `feed.reply2reply({ id, page, lastItem })` | — | `TotalReplyResponse` | `feed/replyList` 固定查询 |
| `search.query({ type, feedType, sort, keyword, pageType, pageParam, page, lastItem })` | — | `HomeFeedResponse` | `search` |
| `user.space({ uid })` | — | `UserProfileResponse` | `user/space` |
| `user.feeds({ uid, page, lastItem })` | — | `HomeFeedResponse` | `user/feedList` |
| `apk.detail({ id })` | — | `FeedContentResponse` | `apk/detail` |
| `topic.detail({ tag })` | — | `FeedContentResponse` | `topic/newTagDetail` |
| `product.detail({ id })` | — | `FeedContentResponse` | `product/detail` |
| `page.dataList({ preset, id, sort, page, lastItem })` | `preset` ∈ `apkComments`/`topicFollow`/… | `HomeFeedResponse` | `page/dataList` |
| `topic.discussions({ tag, tabKey, page, lastItem })` | `tabKey` 来自 `topic.detail` 的 `tabList` | `HomeFeedResponse` | `dataList(tab.url)` |
| `product.discussions({ id, tabKey, page, lastItem })` | `tabKey` 来自 `product.detail` 的 `tabList` | `HomeFeedResponse` | `dataList(tab.url)` |
| `misc.image({ url, thumb })` | 仅酷安图片域名 / `pp.myapp.com` | `{ dataUrl, mime, bytes }` | `images.cjs` 代理 |
| `misc.openExternal({ url })` | 仅 `http(s)` | `{ ok }` | `shellOpenExternal` |
| `misc.copyText({ text })` | — | `{ ok }` | `utools.copyText` |

> P1 桥接扩展（MVP 不实现）：`auth.*`、`message.*`、`action.*`、`misc.resolveShareUrl`。
> 所有 `url` 入参在桥接层做 `new URL()` 解析、域名/协议/路径白名单校验；`api.cjs` 内部再按操作映射，不把用户输入直接拼进请求。

### 3.3 渲染层结构

- `AppShell`：顶栏（搜索、刷新、登录状态、设置）+ 左导航 + 中列表 + 右详情。
- 布局断点：
  - `≥ 1000px`：三栏（左 220px / 中弹性 / 右 420px）。
  - `760–1000px`：两栏（左栏折叠为图标，右详情为覆盖层）。
  - `< 760px`：单栏 + 抽屉。
- 路由（hash）：
  - `#/home/:tab?`
  - `#/feed/:id?rid=`
  - `#/user/:uid`
  - `#/app/:id`
  - `#/topic/:tag`
  - `#/product/:id`
  - `#/search?q=&type=`
  - `#/favorites`、`#/history`、`#/settings`、`#/about`
- 列表状态：每个列表维护 `{ items, page, lastItem, firstItem, loading, error, end }`；用一个可复用的 `createPaginator()`。
- 错误状态：`loading / empty / error / login-required` 四态，禁止用假数据填充。
- 主题：CSS 变量 + `prefers-color-scheme` + 手动切换；字号 3 档。

### 3.4 数据流示例（首页头条）

```text
HomeView onMounted
  → api.home.feed({tab:'top', page:1, firstLaunch:1})
  → bridge 校验 → shared/api.cjs → shared/http.cjs
      → signer.buildAppToken(deviceCode, now)
      → GET api2 /v6/main/indexV8?...
  → 解压/JSON 解析 → 返回 { ok, data }
  → paginator.append(data.data)
  → FeedCard 按 entityType/entityTemplate 渲染
```

### 3.5 存储设计

| 存储 | key/路径 | 内容 | 上限/清理 |
| --- | --- | --- | --- |
| `dbStorage` | `c001.prefs.v1` | 主题、字号、默认 Tab | 单文档 |
| `dbStorage` | `c001.tabs.v1` | 首页 Tab 顺序/启用 | 单文档 |
| `dbStorage` | `c001.favorites.index.v1` + `c001.favorite.<id>` | 本地收藏（按条目分 key） | 单条 ≤ 850 KB |
| `dbStorage` | `c001.history.index.v1` + `c001.history.<id>` | 浏览历史 | 最多 300 条，超限裁剪 |
| `dbStorage` | `c001.searchHistory.v1` | 搜索历史 | 最多 50 条 |
| `dbStorage` | `c001.blacklist.index.v1` + `c001.blacklist.<type>.<id>` | 用户/话题本地黑名单 | 最多 500 条，纯前端过滤（P2） |
| 本机 | `auth.json` | P1 登录态 `{uid, username, token, avatar}` | 退出即删；`mode 0o600` |
| 本机 | `device.json` | 设备码、机型参数、UA、installTime | 用户可重置 |
| 本机 | `logs/` | 脱敏操作日志（方法/路径/状态/耗时） | 30 天，可清空 |
| 临时 | `cache/*.json` | 接口短缓存（首页/详情） | TTL 5 分钟，启动清理 |
| 内存 | 图片 Blob 缓存 | 图片代理结果（data URL → Blob URL） | 最多 200 条，页面生命周期内 |
| 用户导出 | `showSaveDialog` | 收藏/设置导出 | 用户管理 |

> 登录态 **禁止** 写 `dbStorage`；缓存/日志 **禁止** 写 `dbStorage`；大图/Base64 **禁止** 写同步库。

---

## 4. 目录与文件清单（实施时创建）

```text
c001/
├─ public/
│  ├─ plugin.json
│  ├─ preload.js
│  └─ logo.png                  # 原创，M0 先出草稿，M5 定稿
├─ shared/
│  ├─ constants.cjs             # 版本、域名白名单、限速/并发常量
│  ├─ signer.cjs
│  ├─ http.cjs
│  ├─ api.cjs
│  ├─ auth.cjs                  # 登录态 P1；MVP 只读 Cookie 状态
│  ├─ images.cjs                # 图片代理：白名单/Referer/OSS 缩略图/缓存
│  └─ local-store.cjs
├─ src/
│  ├─ main.js
│  ├─ App.vue
│  ├─ router.js
│  ├─ dev-bridge.js
│  ├─ styles/
│  │  ├─ tokens.css
│  │  └─ base.css
│  ├─ api/
│  │  └─ client.js              # 调 bridge + 错误归一化
│  ├─ stores/
│  │  ├─ app.js                 # 详情/图片查看/确认框/Toast
│  │  ├─ auth.js
│  │  └─ prefs.js
│  ├─ components/
│  │  ├─ NavRail.vue
│  │  ├─ TopBar.vue
│  │  ├─ DetailPanel.vue
│  │  ├─ FeedList.vue
│  │  ├─ FeedCard.vue
│  │  ├─ MediaGrid.vue
│  │  ├─ ProxiedImage.vue       # 视口懒加载 + Blob 渲染
│  │  ├─ RichText.vue           # 清洗 + 图片按视口代理
│  │  ├─ ReplyItem.vue
│  │  ├─ VoteCard.vue
│  │  ├─ SavedItem.vue
│  │  ├─ ImageViewer.vue
│  │  ├─ ConfirmDialog.vue
│  │  ├─ Toast.vue
│  │  ├─ EmptyState.vue
│  │  ├─ ErrorState.vue
│  │  └─ LoadingState.vue
│  ├─ views/
│  │  ├─ HomeView.vue
│  │  ├─ FeedDetailView.vue
│  │  ├─ SearchView.vue
│  │  ├─ UserDetailView.vue
│  │  ├─ AppDetailView.vue
│  │  ├─ TopicDetailView.vue
│  │  ├─ ProductDetailView.vue
│  │  ├─ FavoritesView.vue
│  │  ├─ HistoryView.vue
│  │  ├─ SettingsView.vue
│  │  └─ AboutView.vue
│  ├─ utils/
│  │  ├─ rich-text.js           # DOMParser 白名单
│  │  ├─ links.js               # 链接分类/路由映射
│  │  ├─ time.js
│  │  ├─ paginator.js
│  │  ├─ lazy.js                # 视口懒加载（观察器 + 滚动兜底）
│  │  ├─ image-cache.js         # data URL → Blob URL 缓存
│  │  ├─ storage.js
│  │  ├─ library.js             # 本地收藏/历史
│  │  ├─ placeholder.js
│  │  └─ errors.js
│  └─ mock/
│     └─ fixtures.js            # 仅 dev-bridge 使用
├─ tests/
│  ├─ signer.test.js
│  ├─ paginator.test.js
│  ├─ links.test.js
│  ├─ rich-text.test.js
│  ├─ errors.test.js
│  ├─ http.test.js
│  ├─ images.test.js
│  └─ local-store.test.js
├─ docs/
│  ├─ coolapk-api.md
│  └─ execution-plan.md
├─ AGENTS.md
├─ scripts/dev-api.cjs
├─ vite.config.mjs
└─ package.json
```

依赖计划：

- `dependencies`：`vue`、`vue-router`、`bcryptjs`（纯 JS，构建时复制到 `dist/node_modules`）。
- `devDependencies`：`@vitejs/plugin-vue`、`vite`、`utools-api-types`、`vitest`、`happy-dom`。
- 不引入 axios、Pinia、UI 框架、原生模块。

---

## 5. 里程碑与任务分解

> 估算基于单人开发、接口稳定、无大规模返工；含缓冲后 MVP 约 **3–4 周**。

### M0 工程基线（1–2 天）

任务：

1. 清理脚手架示例（`Hello`、`ReadText` 移入回收站，不直接删除）。
2. 配置 `package.json` 依赖与脚本（`dev/build/test`）。
3. 编写 `public/plugin.json`：
   - `home`（`酷安`、`c001`）、`search`（`酷安搜索`）、`open-link`（regex 匹配酷安链接）。
4. 编写 `preload.js` 骨架与 `src/dev-bridge.js`（方法签名对齐）。
5. 配置 `vite.config.mjs`：IIFE、单 CSS、HTML 改写、CSP、复制 `shared/*.cjs` 与 `bcryptjs`、剥离 `development`。
6. 建立 `vitest` + `happy-dom` 与首个纯函数测试。

验收：

- `npm run build` 成功，`dist/` 含 `plugin.json`、`preload.js`、`shared/*.cjs`、`node_modules/bcryptjs`、`index.html`。
- `dist/plugin.json` 无 `development`；`dist/` 无源码残留与原生二进制。
- uTools 本地加载 `dist/plugin.json` 能看到空壳三栏布局（当前按用户要求跳过该真机验证）。
- `npm test` 通过。

### M1 网络、签名与接口层（2–3 天）

任务：

1. `shared/signer.cjs`：设备码、时间戳、token v2、可注入时间/随机源。
2. `shared/http.cjs`：`https.request`、gzip/deflate/br、15s 超时、限速队列、域名白名单、302 模式、错误归一化。
3. `shared/local-store.cjs`：`device.json` 读写、原子写入、路径校验。
4. `shared/api.cjs`：P0 端点映射（见 API 文档 §6），响应只保留渲染需要的字段（可选裁剪）。
5. `shared/images.cjs`：图片域名白名单、`Referer: https://www.coolapk.com/`、OSS 缩略图、MIME 归一化、内存缓存。
6. 单元测试：固定时间/设备码的 token 中间值、UA、设备码反转 Base64、图片白名单/缩略图 URL。
7. **匿名只读联调**（已授权）：
   - 请求 1 次 `indexV8`，确认 HTTP 200、`data` 非空、无风控。
   - 请求 1 次 `feed/detail`（取上一步任意 `id`）。
   - 请求 1 张图片，确认代理返回 `image/*`。
   - 记录状态码与耗时；不记录 headers/body 中的敏感字段。

验收：

- 真实接口返回数据，token 被服务端接受（不是 401/403）。
- 图片代理可正常返回缩略图；直接裸链返回 567 时不得作为失败。
- 单元测试覆盖签名关键步骤；失败时错误信息可定位（但不含 token）。
- 无 Cookie/token 进入日志或渲染层。

> **风险门禁**：若 token 不被接受，先排查时间戳格式、salt 截断、`$2y` 替换与 Base64 去 `=`；未通过不得进入 M2。

### M2 首页与动态详情（4–6 天）

任务：

1. 三栏 `AppShell`、导航、顶栏、路由骨架。
2. 首页频道：头条（`indexV8`）、热榜、话题、数码、酷图；关注频道 P1。
3. `FeedCard` 渲染：
   - `entityType=feed`：头像、用户名、时间、正文摘要、图片九宫格、计数。
   - `entityType=card`：至少支持 `iconLinkGridCard`、`imageSquareScrollCard`、`imageCarouselCard_1`、`refreshCard`；其它模板降级为通用卡片。
4. `FeedDetailView`：正文、图片、投票、评论列表、排序、楼中楼展开；独立评论接口返回验证码/升级提示时降级为“原文查看”，并保留详情自带回复预览。
5. 分页器：滚动触底、去重、结束态、刷新。
6. 图片代理 + 查看器：`ProxiedImage`/`loadImage` → Blob URL；全图查看按需代理。
7. 三态 UI（加载/空/失败）与骨架屏；登录提示随 P1 恢复。

验收：

- 从首页进入详情再返回，列表位置与数据保留。
- 连续加载 5 页无重复、无内存暴涨（列表上限 300 条）。
- 评论排序与楼中楼可展开；投票正常渲染；验证码场景提示可读。
- 所有图片经 `misc.image` 代理显示，无直接裸链与破图。

### M3 搜索、用户、应用、话题（3–4 天）

任务：

1. 搜索页：类型切换（动态/应用/游戏/数码/用户/话题）、排序、搜索历史。
2. 用户页：资料头、动态列表、关注状态展示（只读）。
3. 应用页：图标、名称、版本、包大小、更新日志、应用评论列表（经 `dataList` 预设 `apkComments`）；下载入口 P2 占位/隐藏。
4. 话题/数码页：详情 + `tabList → dataList` 讨论/点评列表（`topic.discussions` / `product.discussions`）。
5. 链接入口：`regex` 命中后直接路由到对应页面；无法识别时回首页并提示。
6. `misc.resolveShareUrl` 仅用于酷安分享链接（P1 可选）。

验收：

- 六类搜索结果均可打开详情。
- 用户/应用/话题从列表与搜索两条路径进入结果一致。
- 话题/数码讨论 Tab 可切换并加载真实列表。
- 非法链接不会发起请求，提示可读。

### M4 本地能力与体验（2–3 天）

任务：

1. 本地收藏/历史（`dbStorage` 分 key + 索引 + 裁剪）。
2. 设置：主题、字号、默认 Tab、缓存清理、设备指纹重置、关于/免责声明。
3. 频率限制提示（失败提示“稍后再试”），禁止自动重试风暴；GET 仅单次退避重试。
4. 键盘操作：`Esc` 关闭详情/弹层，`Enter` 搜索；`/` 聚焦与列表键盘导航 P1。
5. 空态引导与首次使用说明。

验收：

- 收藏/历史重启 uTools 后仍在；清除数据后彻底消失。
- 设备重置后 token 重算，旧缓存不串用。
- 日志无敏感字段；缓存 TTL 生效。

### M5 联调、构建与提审准备（2–3 天）

任务：

1. 真实接口回归（只读）：首页各频道、详情、评论、搜索、用户、应用、话题、酷图。
2. 性能与内存：首屏骨架、长列表、图片懒加载、路由切换。
3. 安全自检：XSS 用例、外链协议、路径穿越、CSP、远程资源。
4. `dist/` 自检（按 `AGENTS.md` §9.3 清单逐项）。
5. 本地 uTools 安装验证；准备商店描述、截图、隐私说明、非官方声明。
6. 记录未验证项与已知限制。

验收：

- 自检清单全部通过；`npm test` 100%；`npm run build` 无错误。
- 本地安装可完成 MVP 全部主路径。
- 商店材料不含官方 Logo/素材，声明完整。

### P1（MVP 后，6–10 天）

- 登录三步流程 + 图形验证码 + `checkLoginInfo` + 退出。
- 登录态本机存储；启动恢复；失效清理。
- 消息中心（6 类列表 + 未读数）；关注/粉丝列表。
- 点赞/取消、关注/取消、删除自己的内容、举报外链。
- 收藏单。

### P2（按需，8–12 天）

- 回复（文本 + OSS 图片）。
- 发布动态（文本 + 图片 + 链接卡片）。
- 风控验证码（`requestValidate`）。
- 应用下载直链（复制/外部浏览器）。
- 图片保存到本地（`showSaveDialog` + Node 下载，仅 `https`）。
- 本地黑名单过滤（用户/话题，纯前端）。
- 表情与更多卡片模板。

---

## 6. 关键实现细节

### 6.1 签名

- 严格按 `docs/coolapk-api.md` §2.4；`device.json` 首次生成后固定。
- Token 缓存 30 秒；重置设备时清空缓存。
- bcrypt 异步执行，避免阻塞其它桥接调用；M1 实测单次耗时并记录。
- 若服务端拒绝 token，优先检查：时间戳字符串形态 → salt 29 字符 → `$2y` 替换 → Base64 去 `=`。

### 6.2 HTTP

- `https.request` + `zlib`；`Accept-Encoding: gzip, deflate, br`。
- 主机白名单 + 路径前缀白名单；重定向最多 3 次且每跳校验 Host。
- 并发队列：全局 2；同主机同端点最小间隔 300 ms。
- 超时 15 秒；取消时 `req.destroy()`。
- 错误结构统一；4xx/业务错误不重试。

### 6.3 分页

```js
createPaginator({
  fetchPage: ({ page, lastItem }) => api(...),
  getItems: (res) => res.data,
  getId: (item) => item.id,
})
```

- 刷新：`page=1`、`lastItem=null`、`firstItem=null`。
- 加载更多：`lastItem = items.at(-1).id`，`page++`。
- 去重：`Set(id)`；列表上限 300 条，超出裁掉头部。
- 空列表 → `end=true`；错误 → 保留旧数据并显示底部重试。

### 6.4 富文本

- `src/utils/rich-text.js`：`sanitize(html)` 用 `DOMParser` 生成惰性文档，遍历节点：
  - 允许标签：`b/strong/i/em/u/s/br/p/span/a/img/code/pre/blockquote`。
  - 允许属性：`a[href]`、`img[src]`；`href` 仅 `http(s)` / `coolmarket`；`src` 仅 `https`。
  - 其它标签：保留文本、丢弃标签；`script/style/iframe/object/embed` 整棵丢弃。
  - 输出前再次转义属性值。
- `RichText.vue`：对清洗结果 `v-html`，事件委托处理链接点击。
- 测试用例覆盖：`onerror`、`javascript:`、`<script>`、`<iframe>`、`style`、`srcdoc`、嵌套畸形 HTML。

### 6.5 链接

- `classifyLink(url)`：
  - `coolmarket://feed/123`、`coolmarket://u/123` 等 → 内部路由。
  - `https://(www.)coolapk.com/feed/123`、`/u/`、`/apk/`、`/game/`、`/t/` → 内部路由。
  - 其它 `http(s)` → `external`（确认后 `shellOpenExternal`）。
  - 其它 → `blocked`。
- `plugin.json` 的 `regex` 只匹配酷安域名/协议，禁止宽泛正则。

### 6.6 首页 Tab

- 默认：头条、热榜、话题、数码、酷图；关注频道 P1 登录后再恢复。
- 「应用」Tab 不展示；在设置/关于中说明桌面端差异。
- 话题/数码二级 Tab 来自接口返回，Node 进程内缓存（插件生命周期内复用）。

### 6.7 错误与登录提示

| 场景 | UI |
| --- | --- |
| 网络失败 | 居中错误态 + 重试按钮 |
| 业务 `message` | 纯文本提示（截断 200 字） |
| 需要登录 | P1 登录能力接入后再提供；当前只读 MVP 不展示登录入口 |
| 403/429 | “请求过于频繁，请稍后再试”，禁用自动重试 |
| 数据为空 | 空态文案 + 刷新 |

---

## 7. 测试计划

### 7.1 单元测试（Vitest）

| 文件 | 覆盖 |
| --- | --- |
| `tests/signer.test.js` | 设备码反转 Base64、UA 拼接、token 中间值、Float 时间戳 |
| `tests/paginator.test.js` | 刷新、加载更多、去重、结束、业务错误、验证码检测 |
| `tests/links.test.js` | 内部/外部/拒绝链接、图片 URL 归一化、详情 key |
| `tests/rich-text.test.js` | XSS 用例剥离、未知标签解包、纯文本摘要（`happy-dom`） |
| `tests/errors.test.js` | 错误归一化、验证码识别、业务错误包装 |
| `tests/images.test.js` | 图片域名白名单、http 拒绝、OSS 缩略图 URL |
| `tests/local-store.test.js` | JSON 原子写入、损坏恢复 |

### 7.2 接口联调（已授权的匿名只读）

- [ ] `indexV8`：HTTP 200、`data` 非空、耗时记录。
- [ ] `feed/detail`：正文与评论结构。
- [ ] `feed/replyList`：分页与 `replyRows`。
- [ ] `search`（feed/user/apk/topic）。
- [ ] `user/space` + `user/feedList`。
- [ ] `apk/detail`、`topic/newTagDetail`、`product/detail`。
- [ ] `dataList`（热榜/酷图/话题/数码）。
- [ ] `topic/newTagDetail` + `tabList → dataList` 讨论列表。
- [ ] `product/detail` + `tabList → dataList` 讨论/点评列表。
- [ ] 图片代理：缩略图返回 `image/*`，直接裸链返回 567 时确认走代理。
- [ ] 限速与并发验证：连续 10 次请求间隔 ≥ 300 ms，无 429。

### 7.3 UI 手测

- 快速切换 Tab、连续下拉、详情打开/关闭、返回位置。
- 图片失败、空列表、接口错误。
- 评论验证码/升级提示只显示降级说明，不弹假数据。
- 图片经代理显示（无破图/裸链），点击可查看全图。
- 键盘操作、主题切换、字号切换。
- 恶意 HTML fixture 页面不执行脚本、不发外链请求。

### 7.4 构建与提审

- `npm test`、`npm run build`。
- `dist/` 自检清单（`AGENTS.md` §9.3）。
- uTools 本地安装、卸载、重装；登录态（P1）清理。

---

## 8. 风险登记册

| # | 风险 | 概率 | 影响 | 对策 |
| --- | --- | --- | --- | --- |
| 1 | 签名/时间戳格式不被服务端接受 | 中 | 阻塞全部接口 | M1 门禁；固定向量测试；必要时用模拟器抓包对照 |
| 2 | 接口路径/字段变更 | 高 | 功能失效 | 端点集中在 `api.cjs`；错误提示明确；快速适配 |
| 3 | 风控/限流/封 IP | 低（匿名只读） | 临时不可用 | 限速、并发 2、仅 GET 单次退避；403/429 不重试 |
| 4 | uTools 商店因非官方服务拒绝上架 | 中高 | 无法上架 | 非官方声明、原创素材、只读 MVP、降级预案；接受本地分发 |
| 5 | 版权/商标风险 | 中 | 下架/投诉 | 不拷贝 Logo/表情/UI 素材；原创设计；说明用途 |
| 6 | 富文本 XSS | 中 | 安全问题 | DOMParser 白名单 + 单测 + CSP |
| 7 | bcrypt 性能导致卡顿 | 中 | 体验差 | 异步 + 30s 缓存；M1 实测；必要时降低并发 |
| 8 | 截图/图片热链失败 | 高（已实测） | 图片空白 | 已实现 `images.cjs` 代理（Referer + 白名单 + OSS 缩略图 + Blob）；直接裸链会返回 567 |
| 9 | 内存增长 | 中 | 长时间使用卡顿 | 列表上限 300、缓存 TTL、图片 Blob 上限 200、路由切换释放 |
| 10 | `dbStorage` 1MB 超限 | 中 | 写入失败 | 分 key、索引、850KB 预算、裁剪 |
| 11 | 登录后账号风险（P1） | 中 | 用户损失 | 明确提示、默认只读、不做自动化 |
| 12 | OSS 直传依赖复杂（P2） | 高 | 发布功能延期 | 后置；先文本发布；纯 JS 签名评估 |
| 13 | 评论接口要求新版/验证码 | 高（已实测） | 独立评论列表不可用 | 不绕过；详情内嵌评论可展示；UI 提示并引导原文 |
| 14 | 图片代理并发/体积 | 中 | 首屏慢/内存高 | 缩略图 w_480、并发 4、单图 5MB、Node 缓存 32MB、Blob 渲染 |

---

## 9. 验收标准（Definition of Done）

### MVP（P0）

- [ ] 输入 `酷安` / `c001` 可打开；酷安链接可直接进入对应页面。
- [ ] 头条、热榜、话题、数码、酷图五个频道可浏览，分页正常。
- [ ] 动态详情、投票可读；独立评论接口在验证码/升级场景显示降级提示，内嵌评论可展示。
- [ ] 搜索六类结果可打开详情；用户/应用/话题页可用。
- [ ] 话题/数码讨论 Tab 可切换并加载真实列表。
- [ ] 图片经代理显示（Blob），无直接裸链/破图；全图查看可用。
- [ ] 本地收藏/历史可用；设置项生效。
- [ ] 四态 UI 完整；无假数据；无未处理异常。
- [ ] 渲染层无 Cookie/token；日志无敏感信息；外链仅 `http(s)` 且需确认。
- [ ] `npm test` 100%；`npm run build` 成功；`dist/` 自检通过。
- [ ] 本地 uTools 安装完成主路径回归。

### 提审准备

- [ ] 原创图标与截图；无官方商标/素材。
- [ ] README/商店描述含非官方声明、数据流向、账号风险、限制说明。
- [ ] 隐私说明：不收集、不上传、不接入统计。
- [ ] 能力与 `plugin.json` 一致；无可疑权限。
- [ ] 已知限制与未验证项如实记录。

---

## 10. 待确认项

1. 产品最终名称与图标风格（当前暂定 **C001**）。
2. 默认首页 Tab（建议「头条」）。
3. ~~MVP 是否在左栏展示「关注」占位~~：已在 2026-12-01 审计中移除，P1 登录能力就绪后再恢复。
4. P1 登录功能是否在 MVP 验收后再决定（建议是）。
5. 是否需要在 MVP 内提供「复制分享链接」的分享卡片（`loadShareUrl`，建议 P1）。

---

## 11. 后续

1. 当前 MVP 已完成（见 §0 实施记录）。
2. uTools 客户端内加载 `dist/plugin.json` 测试已按用户要求跳过；如后续需要，可在 uTools 开发者模式选择该文件加载。
3. P1（登录/消息/互动）与 P2（发帖/上传/下载）按需继续推进。
