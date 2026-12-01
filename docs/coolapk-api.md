# 酷安移动端接口参考（C001 复刻版）

> 本文基于 `demo/c001apk-main` 源码的只读审阅整理，用于 C001 uTools 插件的接口实现参考。
> 接口来自酷安 Android 客户端的非公开行为，**没有官方文档、没有稳定性承诺**；路径、签名、字段可能随客户端版本变化。
> 文中所有“P0/P1/P2”为 C001 的实施优先级：P0 = 只读 MVP，P1 = 登录与互动，P2 = 发布/下载等重操作。
>
> 主要依据文件（相对 `demo/c001apk-main/app/src/main/java/com/example/c001apk/`）：
> `logic/network/ApiService.kt`、`logic/repository/NetworkRepo.kt`、`di/NetworkModule.kt`、`util/AddCookiesInterceptor.kt`、`util/LoginCookiesInterceptor.kt`、`util/TokenDeviceUtils.kt`、`util/DeviceCode.kt`、`util/Utils.kt`、`constant/Constants.kt`、`logic/model/*.kt`。

---

## 0. 阅读须知

- 本文只描述事实与源码可核对的行为；源码未实现的（如短信登录）会明确标注。
- 请求必须由 Node 侧发起（`shared/http.cjs`），渲染层不得直接请求酷安域名。
- 除登录/验证码外，所有请求都走 `api.coolapk.com` 或 `api2.coolapk.com`，并携带 `X-App-Token` / `X-App-Device`。
- 任何写操作（点赞、关注、回复、发布）均需登录态；MVP 只使用读接口。
- 频率克制：并发 ≤ 2、同端点间隔 ≥ 300 ms；禁止批量抓取与自动化互动。

---

## 1. 域名与 Retrofit 实例

| 实例 | BaseUrl | 拦截器 | 用途 |
| --- | --- | --- | --- |
| `@Api1Service` | `https://api.coolapk.com` | `AddCookiesInterceptor` | 绝大多数业务接口 |
| `@Api1ServiceNoRedirect` | `https://api.coolapk.com` | `AddCookiesInterceptor`，`followRedirects(false)` | 仅应用下载（读 302 `Location`） |
| `@Api2Service` | `https://api2.coolapk.com` | `AddCookiesInterceptor` | 首页头条、动态详情、回复列表、用户 profile、话题布局 |
| `@AccountService` | `https://account.coolapk.com` | `LoginCookiesInterceptor` | 登录、验证码 |

仓库层实际调用分布（`logic/repository/NetworkRepo.kt`）：

| 方法 | 域名 |
| --- | --- |
| `getHomeFeed`、`getFeedContent`、`getFeedContentReply`、`getTopicLayout`、`getProfile` | **api2** |
| `getAppDownloadLink` | api（不跟随重定向） |
| `preGetLoginParam`、`getLoginParam`、`tryLogin`、`getCaptcha` | account |
| 其余全部 | api |

> Retrofit 的 `@Url` 传入以 `/` 开头的相对路径时替换 BaseUrl 的 path；路径中自带 `?a=b` 时会整体作为路径+查询使用，再追加 `@Query` 参数。

---

## 2. 客户端身份与签名

### 2.1 固定常量（`constant/Constants.kt`）

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `APP_ID` | `com.coolapk.market` | 应用 id |
| `CHANNEL` | `coolapk` | 渠道 |
| `MODE` | `universal` | 包模式 |
| `REQUEST_WITH` | `XMLHttpRequest` | `X-Requested-With` |
| `LOCALE` | `zh-CN` | `X-Sdk-Locale` |
| `VERSION_NAME` | `13.4.1` | 客户端版本名 |
| `API_VERSION` | `13` | `X-Api-Version` |
| `VERSION_CODE` | `2312121` | 客户端版本号 |
| `APP_LABEL` | `token:<APP_SECRET>` | 客户端内置固定令牌前缀；密钥属于客户端常量，不是用户凭证，不得在文档/界面中明文展示 |

> `VERSION_NAME` / `VERSION_CODE` / `USER_AGENT` 可在启动后由 `/v6/apk/detail?id=com.coolapk.market` 返回的 `apkversionname` / `apkversioncode` 覆盖；`X-Api-Version` 恒为 `13`。MVP 可直接使用上表默认值，不做版本刷新。

### 2.2 设备伪装参数

首次生成 `X-App-Device` 时随机以下参数，并持久化整个设备码：

| 参数 | 生成规则（源码） |
| --- | --- |
| `manufacturer` | 从 17 个品牌名中随机（Samsung/Google/Huawei/Xiaomi/OnePlus/…） |
| `brand` | 从 18 个品牌名中随机（含 Redmi） |
| `model` | 从 `assets/devicemodel.txt` 随机取一行 |
| `buildNumber` | 16 次 `random(0..255).toString(16)`，**未补零**，长度不固定；最终**转大写** |
| `sdkInt` | `random(21..33)` |
| `androidVersion` | 从 `5.0.1 / 6.0 / 7.0 / 7.1.1 / 8.0.0 / 8.1.0 / 9 / 10 / 11 / 12 / 13 / 14` 随机 |
| `mac` | 6 段 `random(0..255)` 的 hex，**补零**，大写，冒号分隔 |
| `szlmId` | 已有值则复用；否则 16 次 `random(0..255).toString(16)`（不补零，**最终转大写**），仅参与本次设备码拼接 |

`User-Agent` 模板（`Constants.USER_AGENT`）：

```text
Dalvik/2.1.0 (Linux; U; Android {androidVersion}; {model} {buildNumber}) (#Build; {brand}; {model}; {buildNumber}; {androidVersion}) +CoolMarket/{versionName}-{versionCode}-universal
```

### 2.3 `X-App-Device` 生成（`DeviceCode.encode`）

```text
deviceInfo = "{szlmId}; ; ; {mac}; {manufacturer}; {brand}; {model}; {buildNumber}; null"
X-App-Device = reverse( base64(utf8(deviceInfo)) )
                 .replace(/[=\r\n]/g, "")
```

- Base64 为标准字母表、带 `=` 填充；随后**整体反转**，再去掉换行与 `=`。
- 生成一次后持久化（源码存 `PrefManager.xAppDevice`），非用户主动「重置机型」不得变化。

### 2.4 `X-App-Token` v2 生成（`TokenDeviceUtils.getTokenV2`）

输入：`deviceCode`（上节结果）与当前时间。

```text
1. ts        = javaFloatString( float32( float32(nowMillis) / 1000 ) )
2. b64ts     = base64(ts).replace(/=/g, "")
3. md5ts     = md5hex(ts)
4. md5dev    = md5hex(deviceCode)
5. plain     = APP_LABEL + "?" + md5ts + "$" + md5dev + "&" + APP_ID
6. b64plain  = base64(plain).replace(/=/g, "")
7. md5b64    = md5hex(b64plain)
8. md5plain  = md5hex(plain)
9. salt32    = ("$2a$10$" + b64ts + "/" + md5plain).slice(0, 31) + "u"
10. salt     = salt32.slice(0, 29)          // bcrypt 只读取前 29 字符
11. hash     = bcrypt(md5b64, salt)         // cost=10，输出以 "$2a$10$" 开头
12. hash2y   = "$2y" + hash.slice(3)        // 将 "$2a" 替换为 "$2y"
13. token    = "v2" + base64(hash2y).replace(/=/g, "")
```

关键细节：

- `md5hex` 为**小写** 32 位十六进制。
- `plain` 中的 `$` 是字面量；最终形如 `token:<APP_SECRET>?<md5ts>$<md5dev>&com.coolapk.market`。
- 时间戳不是普通的 `Date.now()/1000`：Kotlin 先做 `Long → Float` 再除以 `1000f`，然后 `Float.toString()`。2024 年附近的取值形如 `"1.7040672E9"`（科学计数法、至少一位小数）；2026 年样本见 §2.4.1。Node 侧需按 §2.4.1 还原。
- bcrypt 使用 **纯 JS `bcryptjs`**（成本因子 10）。Android 侧 jBCrypt 只读取 salt 的前 29 字符，`salt32` 末尾的 `"u"` 与多余字符不参与计算；`bcryptjs` 传入 `salt32.slice(0,29)` 结果一致（待 M1 联调确认）。
- 每次请求重新计算 token；Node 侧可缓存同一设备码的 token ≤ 30 秒（时间戳本身就是浮点粗精度，短缓存预期不影响服务端校验，待 M1 联调确认）。
- 源码中的 `PrefManager.xAppToken` / `customToken` 设置项**未参与请求**；`AddCookiesInterceptor` 始终实时计算。复刻时不要实现“自定义 token”假开关。

#### 2.4.1 时间戳的 Java `Float.toString` 等价实现

```js
// 先把毫秒数转成 float32，再做 float32 除法；随后取“能唯一还原该 float32 的最短十进制”
function javaFloatToString(f) {
  for (let p = 1; p <= 9; p++) {
    const s = f.toExponential(p - 1)          // p 位有效数字
    if (Math.fround(Number(s)) === f) {       // 用 float32 往返判断，不能用 double 往返
      let [mantissa, exp] = s.split('e')
      if (!mantissa.includes('.')) mantissa += '.0'
      return mantissa + 'E' + String(Number(exp))
    }
  }
  return String(f)                            // 有限 float32 不会到这里
}

function deviceTimestamp(nowMillis) {
  return javaFloatToString(Math.fround(Math.fround(nowMillis) / 1000))
}
```

本地 Node 复算通过（服务端接受性待 M1 联调验证）：

| 输入毫秒 | 输出 |
| --- | --- |
| `1704067200123` | `1.7040672E9` |
| `1764567890123` | `1.7645679E9` |
| `1796096166703` | `1.7960961E9` |

> 不能在 float32 值上直接调用 `toExponential()`：它按 double 的唯一性输出，可能多出无意义数字（例如 `1.764567936E9`），导致签名与客户端不一致。必须用 `Math.fround(Number(candidate)) === f` 找最短位数。
>
> 必须在 M1 联调时用真实请求验证该字符串被服务端接受；若返回鉴权错误，优先排查此格式与 bcrypt salt 截断。

### 2.5 签名模块要求

- `shared/signer.cjs` 导出纯函数：`buildDeviceCode(params)`、`buildAppToken(deviceCode, timeMs)`、`deviceTimestamp(timeMs)`。
- 时间源与随机源可注入，便于固定向量测试。
- 禁止在日志、错误信息、渲染层返回值中出现 `X-App-Token` / `X-App-Device` 原文。

---

## 3. 请求头与 Cookie

### 3.1 API / API2 公共请求头（`AddCookiesInterceptor`）

| Header | 值 |
| --- | --- |
| `User-Agent` | §2.2 模板生成的 UA |
| `X-Requested-With` | `XMLHttpRequest` |
| `X-Sdk-Int` | 随机的 sdkInt 字符串 |
| `X-Sdk-Locale` | `zh-CN` |
| `X-App-Id` | `com.coolapk.market` |
| `X-App-Token` | §2.4 生成，`v2...` |
| `X-App-Version` | `13.4.1`（或刷新后的版本名） |
| `X-App-Code` | `2312121`（或刷新后的版本号） |
| `X-Api-Version` | `13` |
| `X-App-Device` | §2.3 生成的设备码 |
| `X-Dark-Mode` | 深色 `1`，浅色 `0` |
| `X-App-Channel` | `coolapk` |
| `X-App-Mode` | `universal` |
| `X-App-Supported` | 版本号（`2312121`） |
| `Content-Type` | `application/x-www-form-urlencoded`（GET 也会加） |
| `Cookie` | 已登录：`uid=<uid>; username=<username>; token=<token>`；未登录：`SESSID`（可能为空） |

> Cookie 顺序固定 `uid → username → token`，分号+空格分隔。`username` 在 App 启动恢复登录态时经过 `URLEncoder.encode`（UTF-8）；密码登录后是 Set-Cookie 原值。复刻时统一使用 URL 编码后的值。

### 3.2 账号域名请求头（`LoginCookiesInterceptor`）

账号域名**不使用** `X-App-Token` / `X-App-Device`，按请求类型切换 4 套头：

| 场景 | 请求 | 关键请求头 |
| --- | --- | --- |
| A. 预取登录参数 | `GET /auth/login/?type=mobile` | `sec-ch-ua: "Android WebView";v="117", "Not;A=Brand";v="8", "Chromium";v="117"`；`sec-ch-ua-mobile: ?1`；`sec-ch-ua-platform: Android`；`Upgrade-Insecure-Requests: 1`；`User-Agent`；HTML `Accept`；`X-Requested-With: com.coolapk.market`；**无 Cookie** |
| B. 获取登录页 | `GET /auth/loginByCoolApk` | 同 A；额外 `X-App-Id: com.coolapk.market`；`Cookie: <SESSID>`（UA 被重复添加两次） |
| C. 提交账号密码 | `POST /auth/loginByCoolApk` | `User-Agent`；`Cookie: <SESSID>; forward=https://www.coolapk.com`；`X-Requested-With: XMLHttpRequest`；`Content-Type: application/x-www-form-urlencoded` |
| D. 图形验证码 | `GET /auth/showCaptchaImage?<毫秒时间戳>` | `User-Agent`；`sec-ch-ua` 系列；`Accept: image/avif,image/webp,...`；`X-Requested-With: com.coolapk.market`；`Sec-Fetch-Site: same-origin`；`Sec-Fetch-Mode: no-cors`；`Sec-Fetch-Dest: image`；`Referer: https://account.coolapk.com/auth/loginByCoolapk`；`Cookie: <SESSID>; forward=https://www.coolapk.com` |

HTML 型 `Accept`：

```text
text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7
```

> 源码里还有 `isGetSmsLoginParam` / `isGetSmsToken` 两套头模板，但没有任何可达调用点（见 §4.7）。

### 3.3 Cookie 来源与生命周期

| Cookie | 来源 | 说明 |
| --- | --- | --- |
| `SESSID`（`name=value`） | 登录 Step1/Step2 的 `Set-Cookie[0]`；`checkLoginInfo` 的 `Set-Cookie[0]` | 仅内存，不持久化 |
| `uid` / `username` / `token` | 登录成功响应的 `Set-Cookie`（按名称匹配） | 持久化到本机登录态文件 |

退出登录：客户端只清 `uid/username/token` 与本地标记，不清 `SESSID`，也不调用服务端登出接口。

---

## 4. 登录与登录态

### 4.1 账号密码登录流程（P1）

```text
Step 1  GET  account.coolapk.com/auth/login/?type=mobile        （头 A）
        → Set-Cookie[0] 截到 ";" 作为 SESSID
        → 解析 HTML <Body data-request-hash="..."> 作为 requestHash

Step 2  GET  account.coolapk.com/auth/loginByCoolApk            （头 B，Cookie SESSID）
        → 刷新 requestHash 与 SESSID

Step 3  POST account.coolapk.com/auth/loginByCoolApk            （头 C，Cookie SESSID; forward=...）
        → JSON，status == 1 视为成功
        → 从 Set-Cookie 中取 uid / username / token

Step 4  GET  api2.coolapk.com/v6/user/profile?uid=<uid>         （已登录 Cookie）
        → 取 userAvatar / level / experience / nextLevelExperience
```

### 4.2 Step 3 表单字段

| 字段 | 值 |
| --- | --- |
| `submit` | `1` |
| `randomNumber` | `Math.random().toString().replace('.', 'undefined')`，例如 `0undefined123456789` |
| `requestHash` | Step1/Step2 HTML 中的 `data-request-hash` |
| `login` | 用户名/手机号/邮箱 |
| `password` | 密码 |
| `captcha` | 图形验证码，默认为空字符串 |
| `code` | **恒为空字符串**（当前版本未实现短信码提交） |

### 4.3 登录响应与凭证提取

响应为 JSON（`LoginResponse`）：

```json
{ "status": 1, "messageStatus": 0, "message": "", "uid": "...", "username": "...", "token": "...", "refreshToken": "..." }
```

- 源码仅使用 `status` 与失败时的 `message`；`uid/username/token` 从 **响应头 `Set-Cookie`** 读取。
- 源码按“最后三条 Set-Cookie 的固定下标”截取（`substring(4)` / `substring(9)` / `substring(6)`），极其脆弱。
- **C001 实现要求**：改为按 Cookie 名称匹配 `uid=`、`username=`、`token=`，不要依赖顺序与下标。
- `refreshToken` 从未使用，本插件也不实现刷新。

### 4.4 登录图形验证码

- 触发文案：`图形验证码不能为空`、`图形验证码错误`、`密码错误`（密码错误时若验证码已显示则刷新图片）。
- 图片：`GET https://account.coolapk.com/auth/showCaptchaImage?<毫秒时间戳>`，返回图片字节流。
- 提交：登录表单的 `captcha` 字段。
- Node 侧将图片转为 `data:image/*;base64,...` 返回渲染层显示；不要落盘。

### 4.5 登录态恢复（`GET /v6/account/checkLoginInfo`，P1）

- 域名：api。无参数，依赖 Cookie。
- 响应 `CheckResponse`：`data.token != null` 视为已登录。
- 已登录时：写 `uid`、`username`（**URLEncoder.encode**）、`token`、`userAvatar` 与未读计数。
- `message == "登录信息有误"`：清除本地登录态。这是源码唯一的 token 失效信号（无 HTTP 401 处理）。
- 无论登录与否，尝试把响应 `Set-Cookie[0]` 截为 `SESSID`。
- 调用时机：App 启动时先 `GET /v6/apk/detail?id=com.coolapk.market` 刷新版本头，再调用本接口。

### 4.6 退出登录

- 清空本机 `uid/username/token/userAvatar` 与 `isLogin`，重建界面。
- 不调用服务端接口；MVP/P1 均按此实现。

### 4.7 短信登录（源码未实现）

`ApiService` 声明了：

- `GET /auth/login?type=mobile`
- `POST /auth/login?type=mobile`（`@FieldMap`）

但：

- 短信模式只切换 UI，`getSmsLoginParam()` 被注释；
- “获取验证码”按钮没有点击监听；
- 提交时 `code` 恒为空，短信码输入框的值从未提交；
- `isGetSmsToken` 从未置 true。

因此 **C001 不实现短信登录**。若后续需要，只能重新逆向验证，不得照抄当前死代码。

### 4.8 写操作二次验证（P2）

发帖/回复触发风控时：

1. 业务响应 `messageStatus == "err_request_captcha"`。
2. 拉图：`GET https://api.coolapk.com/v6/account/captchaImage?<unix秒>&w=270=&h=113`（注意 `w=270=` 的双等号是源码原样）。
3. 提交：`POST /v6/account/requestValidate`，表单：

| 字段 | 值 |
| --- | --- |
| `type` | `err_request_captcha` |
| `code` | 用户输入的验证码 |
| `mobile` | `""` |
| `idcard` | `""` |
| `name` | `""` |

4. 成功时 `data == "验证通过"`，重试原写操作；失败文案 `请输入正确的图形验证码` 时刷新图片。

---

## 5. 分页与列表约定

- 初始状态：`page = 1`、`lastItem = null`、`firstItem = null`。
- 成功分支统一：`lastItem = data.last().id`，然后 `page++`。
- **`lastItem` 才是服务端实际使用的游标**；`page` 是辅助参数。
- `firstItem` 只用于需要锚定首项的场景（首页新内容判断、回复列表首条、热门话题首条）；刷新时同时清空 `firstItem` 与 `lastItem`。
- 响应模型**没有** `total` / `page` / `firstItem` / `lastItem` 字段；列表是否结束靠「返回空列表」判断。
- 首页 `data.last().entityTemplate == "refreshCard"` 表示“有新内容”的刷新卡，不是普通动态。
- 评论楼中楼：`replyRowsMore` 是剩余未加载数，`0` 表示没有更多。
- 列表去重按 `id`；`rid` 为关联/根 id，详情接口用它定位某条回复。

---

## 6. 端点清单

所有路径均相对 BaseUrl；表中“域名”列写 `api` / `api2` / `account`。

### 6.1 首页与信息流

#### 6.1.1 `GET /v6/main/indexV8` — 首页头条信息流（P0）

- 域名：**api2**
- 参数：

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | int | 是 | 从 1 开始 |
| `firstLaunch` | int | 是 | 列表首次请求为 `1`，请求开始后置 `0`；刷新卡场景会重置为 `1` |
| `installTime` | string | 是 | 安装时间（毫秒时间戳字符串），首次生成后持久化 |
| `firstItem` | string? | 否 | 需要锚定首项时传首条 id |
| `lastItem` | string? | 否 | 上页最后一条 id |
| `ids` | string | 否 | 默认空串 |

- 返回：`HomeFeedResponse`（`data: Data[]`）
- 说明：`data` 为“万能实体”列表，按 `entityType` / `entityTemplate` 渲染卡片与动态。

#### 6.1.2 `GET /v6/page/dataList` — 通用分页数据页（P0）

- 域名：api
- 参数：

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `url` | string | 是 | 数据页标识，本身可能含 `?`（见下表） |
| `title` | string | 是 | 标题（用于服务端返回结构/埋点） |
| `subTitle` | string? | 否 | 子标题，通常 null |
| `lastItem` | string? | 否 | 上页最后一条 id |
| `page` | int | 是 | 从 1 开始 |

- 返回：`HomeFeedResponse`
- 说明：`url` 会被整体 URL 编码，例如 `url=/page?url=V9_HOME_TAB_FOLLOW&type=circle` → `url=%2Fpage%3Furl%3DV9_HOME_TAB_FOLLOW%26type%3Dcircle`。

首页默认 Tab 的真实请求（`HomeViewModel.kt` / `HomeFragment.kt` / `HomeFeedFragment.kt`）：

| position | 标题 | 请求 | 说明 |
| --- | --- | --- | --- |
| 0 | 关注 | `dataList?url=/page?url=V9_HOME_TAB_FOLLOW[&type=circle\|topic\|product\|apk]&title=全部关注\|好友关注\|话题关注\|数码关注` | 需登录；`type` 为关注分组（`apk` 分支源码仍用“数码关注”） |
| 1 | 应用 | 本地 `PackageManager` + `POST /v6/apk/checkUpdate` | **桌面端不可移植**；MVP 不实现该 Tab |
| 2 | 头条 | `api2 /v6/main/indexV8` | 见 6.1.1 |
| 3 | 热榜 | `dataList?url=/page?url=V9_HOME_TAB_RANKING&title=热榜` | — |
| 4 | 话题 | 先 `dataList?url=/page?url=V11_VERTICAL_TOPIC` 取二级 Tab，再对每个 Tab 的 `entities[0].entities[i].url` 调 `dataList` | — |
| 5 | 数码 | 先 `GET /v6/product/categoryList` 取分类，再对每项 `url` 调 `dataList` | — |
| 6 | 酷图 | `dataList?url=/page?url=V11_FIND_COOLPIC&title=酷图` | — |

#### 6.1.3 `GET /v6/dyhArticle/list` — 动态号（文章）列表（P0，C001 MVP 未接入）

- 域名：api
- 参数：`dyhId`（string，必填）、`type`（string，必填）、`page`（int）、`lastItem`（string?）
- 返回：`HomeFeedResponse`

#### 6.1.4 `GET /v6/feed/searchTag` — 话题搜索/热门话题（P0，C001 MVP 未接入）

- 域名：api
- 参数：`q`（string；热门话题传空串）、`page`（int）、`recentIds`（string?）、`firstItem`（string?）、`lastItem`（string?）
- 返回：`HomeFeedResponse`

#### 6.1.5 `GET /v6/product/categoryList` — 数码分类（P0）

- 域名：api
- 参数：无
- 返回：`HomeFeedResponse`（每个条目含 `url`，供 `dataList` 使用）

#### 6.1.6 `GET /v6/picture/list` — 酷图列表（P0，`@Url`；C001 MVP 未接入）

- 域名：api
- URL 模板：`/v6/picture/list?tag={tag}&type={recommend|hot|newest}&showDefault=0&page={page}&lastItem={lastItem}`
- 返回：`HomeFeedResponse`（经 `getCollectionList` 的 `@Url` 变体调用）

### 6.2 动态详情与评论

#### 6.2.1 `GET /v6/feed/detail` — 动态详情（P0）

- 域名：**api2**
- 参数：`id`（string，必填，动态 id）、`rid`（string?，回复 id）
- 返回：`FeedContentResponse`（`data: HomeFeedResponse.Data`）
- 说明：应用详情、话题详情、商品详情也复用 `HomeFeedResponse.Data` 的形状，但走各自端点。

#### 6.2.2 `GET /v6/feed/replyList` — 评论列表（P0）

- 域名：**api2**
- 参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 动态 id |
| `listType` | string | `lastupdate_desc` / `dateline_desc` / `popular` / `""`（作者排序） |
| `page` | int | 从 1 开始 |
| `firstItem` | string? | 首条 id（首次请求取 `data.first().id`） |
| `lastItem` | string? | 上页最后一条 id |
| `discussMode` | int | 固定 `1` |
| `feedType` | string | 详情响应 `data.feedType`（`feed` / `feedArticle` / `vote` / `question` / `answer` / `trade` 等） |
| `blockStatus` | int | 固定 `0` |
| `fromFeedAuthor` | int | `listType == ""` 时为 `1`，否则 `0` |

- 返回：`TotalReplyResponse`（`data: Data[]`，`Data.replyRows` 为递归楼中楼）
- **2026-12 实测限制**：
  - 使用默认版本头（`13.4.1` / `2312121` / `X-Api-Version: 13`）匿名请求时，返回 HTTP 200 + 业务 `status: 403`、`message: "评论接口异常，请尝试升级到新版酷安"`。
  - 使用 `16.7.4` / `2611261` + `X-Api-Version: 16` 时，返回 `message: "当前访问需要验证码"`、`messageStatus: "err_request_captcha_v2"`、`messageExtra`（含 `captchaType: "NEC"`、`captchaId`）。
  - C001 **不绕过**该验证码：独立评论列表在 UI 中降级提示，并引导用户点击「原文」在浏览器查看；详情响应自带的 `replyRows` / `topReplyRows` 仍可展示。

#### 6.2.3 `GET /v6/feed/replyList?...` — 楼中楼（P0，固定查询）

- 域名：api
- 完整模板：`/v6/feed/replyList?listType=&discussMode=0&feedType=feed_reply&blockStatus=0&fromFeedAuthor=0&id={replyId}&page={page}&lastItem={lastItem}`
- 返回：`TotalReplyResponse`

#### 6.2.4 `GET /v6/vote/commentList` — 投票评论（P0，C001 MVP 未接入）

- 域名：api
- 参数：`fid`（string，取 `data.vote.id`）、`extra_key`（string，选项 id 或空）、`page`（int）、`firstItem`（string?）、`lastItem`（string?）
- 返回：`TotalReplyResponse`

#### 6.2.5 `GET /v6/question/answerList` — 问答回答列表（P0，C001 MVP 未接入）

- 域名：api
- 参数：`id`（string，动态 id）、`sort`（string，`reply` / `default`）、`page`（int）、`firstItem`（string?）、`lastItem`（string?）
- 返回：`TotalReplyResponse`

### 6.3 用户

#### 6.3.1 `GET /v6/user/space` — 用户主页（P0）

- 域名：api
- 参数：`uid`（string）
- 返回：`UserProfileResponse`（`data: Data`）

#### 6.3.2 `GET /v6/user/profile` — 个人资料（P0/P1，C001 MVP 未接入）

- 域名：**api2**
- 参数：`uid`（string）
- 返回：`UserProfileResponse`
- 说明：登录后用于补充头像/等级/经验；匿名也可读。

#### 6.3.3 `GET /v6/user/feedList?...` — 用户动态（P0）

- 域名：api
- 完整模板：`/v6/user/feedList?showAnonymous=0&isIncludeTop=1&showDoing=0&uid={uid}&page={page}&lastItem={lastItem}`
- 返回：`HomeFeedResponse`

#### 6.3.4 `GET {userListUrl}?uid=&page=&lastItem=` — 用户关系/列表（P1）

- 域名：api
- `@Url` 变体，源码使用的路径（`FollowViewModel.kt`）：

| 列表 | 路径 |
| --- | --- |
| 关注 | `/v6/user/followList` |
| 粉丝 | `/v6/user/fansList` |
| 关注应用 | `/v6/user/apkFollowList` |
| 关注话题/数码 | `/v6/user/forumFollowList` |
| 我的赞 | `/v6/user/likeList` |
| 我的回复 | `/v6/user/replyList` |
| 回复我的 | `/v6/user/replyToMeList` |
| 浏览历史 | `/v6/user/recentHistoryList` |
| 用户动态（另一入口） | `/v6/user/feedList` |

- 参数：`uid`（string）、`page`（int）、`lastItem`（string?）
- 返回：`HomeFeedResponse`

#### 6.3.5 `GET /v6/collection/list` — 收藏单（P1）

- 域名：api
- 根列表：`/v6/collection/list?showDefault=0&page={page}`（`uid` / `id` 为 null 时省略）
- 进入收藏单：`/v6/collection/itemList?id={collectionId}&showDefault=0&page={page}`
- 参数：`uid`（string?）、`id`（string?）、`showDefault`（int，`0`）、`page`（int）、`lastItem`（string?）
- 返回：`HomeFeedResponse`
- 说明：源码中的「收藏动态」是**纯本地 Room**，与服务端收藏单不是同一功能；服务端收藏单需要登录。

### 6.4 应用

#### 6.4.1 `GET /v6/apk/detail` — 应用详情（P0）

- 域名：api
- 参数：`id`（string，应用 id）、`installed`（int，默认 `1`）
- 返回：`FeedContentResponse`（`data` 含 `apkname`、`apkversionname`、`apkversioncode`、`apksize`、`changelog`、`logo` 等）
- 说明：启动时可用 `id=com.coolapk.market` 刷新版本头（可选）。

#### 6.4.2 `POST /v6/apk/download?extra=` — 应用下载直链（P2）

- 域名：api（**不跟随重定向**）
- 查询：`pn`（包名）、`aid`（应用 id）、`vc`（版本号）；`extra=` 为空占位
- 返回：3xx，读取响应头 `Location`（通常是 OSS/CDN 的 APK 直链）
- 说明：C001 只允许 `https:` 的 `Location`，仅提供「复制链接 / 外部浏览器打开」，不得静默下载执行。

#### 6.4.3 `POST /v6/apk/checkUpdate?coolmarket_beta=0` — 应用更新检查（桌面端不适用）

- 域名：api
- `multipart/form-data`，字段 `pkgs`，值为 **base64(JSON)**，JSON 形如：

```json
{ "com.example.app": "0,123456,<apkMd5>" }
```

- 返回：`UpdateCheckResponse`（顶层只有 `data: Data[]`，无 `status/error/message`）
- 说明：依赖 Android 本地已安装应用列表，uTools 桌面端不实现。

### 6.5 话题 / 数码 / 文章

#### 6.5.1 `GET /v6/topic/newTagDetail` — 话题布局（P0）

- 域名：**api2**
- 参数：`tag`（string）
- 返回：`FeedContentResponse`；`data.tabList` 通常包含 `{ title, url, page_name, entityType, entityId }`。
- 默认 Tab：`data.selectedTab` 给出默认 Tab 的 `page_name`（实测话题为 `lastupdate_desc`）。C001 优先按它匹配 `page_name`/`pageName`，缺失时回退到标题含“回复/动态/讨论”的 Tab，再回退首个。
- 话题讨论列表：对选中的 `tab.url` 调用 `GET /v6/page/dataList?url={tab.url}&title={tab.title}&page={page}&lastItem={lastItem}`。实测这些 `dataList` 可匿名读取，不走验证码。
- C001 对应桥接：`topic.detail` + `topic.discussions({ tag, tabKey })`。

#### 6.5.2 `GET /v6/product/detail` — 数码吧详情（P0）

- 域名：api
- 参数：`id`（string）
- 返回：`FeedContentResponse`；`data.tabList` 通常包含“参数 / 讨论 / 点评 / 图文 / 问答”等 Tab。
- 默认 Tab：`data.selectedTab` 实测为 `feed`（讨论）。C001 优先按它匹配 `page_name`/`pageName`，缺失时回退到标题含“讨论”的 Tab。
- 数码讨论列表：同样对 `tab.url` 调用 `GET /v6/page/dataList`；C001 对应桥接 `product.discussions({ id, tabKey })`。
- 注意：`tabList[0]` 往往是“参数”页，默认不应固定取第 0 个 Tab。

#### 6.5.3 应用评论列表（P0，经 `dataList`）

- 域名：api
- URL 模板：`/v6/page/dataList?url=/page?url=/feed/apkCommentList?id={appId}{sort}&title={标题}&page={page}&lastItem={lastItem}`
- 排序参数与标题（`AppContentFragment.kt`）：

| `sort` | `title` |
| --- | --- |
| 空串 | `最近回复` |
| `&sort=dateline_desc` | `最新发布` |
| `&sort=popular` | `热度排序` |

- 返回：`HomeFeedResponse`

### 6.6 搜索

#### 6.6.1 `GET /v6/search` — 综合搜索（P0）

- 域名：api
- 参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `type` | string | `feed` / `apk` / `game` / `product` / `user` / `feedTopic` |
| `feedType` | string | 动态搜索类型（可为空） |
| `sort` | string | 排序（可为空） |
| `searchValue` | string | 关键词 |
| `pageType` | string? | 页面类型 |
| `pageParam` | string? | 页面参数 |
| `page` | int | 从 1 开始 |
| `lastItem` | string? | 上页最后一条 id |
| `showAnonymous` | int | 固定 `-1` |

- 返回：`HomeFeedResponse`

### 6.7 消息（P1）

#### 6.7.1 消息/通知列表（`@Url`）

- 域名：api
- 路径：

| 类型 | 路径 |
| --- | --- |
| 消息中心 | `/v6/message/list` |
| 通知 | `/v6/notification/list` |
| @我的动态 | `/v6/notification/atMeList` |
| @我的评论 | `/v6/notification/atCommentMeList` |
| 我收到的赞 | `/v6/notification/feedLikeList` |
| 关注 | `/v6/notification/contactsFollowList` |

- 参数：`page`（int）、`lastItem`（string?）
- 返回：`MessageResponse`
- 删除通知：`POST /v6/notification/delete?id={notificationId}`，返回 `LikeReplyResponse`

#### 6.7.2 `GET /v6/notification/checkCount` — 未读数（P1）

- 域名：api
- 参数：无
- 返回：`CheckCountResponse`

### 6.8 互动与写操作（P1）

> 均为 `@Url` + 相对路径，域名 api。状态切换是成对端点，由客户端当前状态二选一。

| 操作 | 方法与 URL | 参数 | 返回 |
| --- | --- | --- | --- |
| 点赞动态 | `POST /v6/feed/like?id={feedId}` | query `id` | `LikeFeedResponse` |
| 取消点赞动态 | `POST /v6/feed/unlike?id={feedId}` | query `id` | `LikeFeedResponse` |
| 点赞回复 | `POST /v6/feed/likeReply?id={replyId}` | query `id` | `LikeReplyResponse` |
| 取消点赞回复 | `POST /v6/feed/unLikeReply?id={replyId}` | query `id` | `LikeReplyResponse` |
| 删除动态 | `POST /v6/feed/deleteFeed?id={feedId}` | query `id` | `LikeReplyResponse`（`data == "删除成功"`） |
| 删除回复 | `POST /v6/feed/deleteReply?id={replyId}` | query `id` | `LikeReplyResponse` |
| 关注用户 | `POST /v6/user/follow?uid={uid}` | query `uid` | `LikeReplyResponse` |
| 取消关注用户 | `POST /v6/user/unfollow?uid={uid}` | query `uid` | `LikeReplyResponse` |
| 关注应用 | `GET /v6/apk/follow?id={appId}` | `tag` 为 null 时省略；`id`=appId | `LikeFeedResponse`（`data.follow`） |
| 取消关注应用 | `GET /v6/apk/unFollow?id={appId}` | 同上 | `LikeFeedResponse` |
| 关注话题 | `GET /v6/feed/followTag?tag={tag}` | `tag`；`id` 为 null 时省略 | `LikeFeedResponse` |
| 取消关注话题 | `GET /v6/feed/unFollowTag?tag={tag}` | 同上 | `LikeFeedResponse` |
| 关注/取消数码吧 | `POST /v6/product/changeFollowStatus` | form `id`、`status`（`"1"`/`"0"`） | `LikeReplyResponse` |
| 删除通知 | `POST /v6/notification/delete?id={id}` | query `id` | `LikeReplyResponse` |

举报不是 API，而是浏览器打开：

- 动态：`https://m.coolapk.com/mp/do?c=feed&m=report&type=feed&id={feedId}`
- 回复：`https://m.coolapk.com/mp/do?c=feed&m=report&type=feed_reply&id={replyId}`
- 用户：`https://m.coolapk.com/mp/do?c=user&m=report&id={uid}`

**收藏动态是纯本地功能**：源码只写入 Room（收藏 `FeedFavoriteDatabase`、历史 `BrowseHistoryDatabase`，DAO 为 `HistoryFavoriteDao`），没有网络请求。C001 同样实现为本地收藏。

### 6.9 发布与上传（P2）

#### 6.9.1 `POST /v6/feed/reply` — 回复动态/评论

- 域名：api
- Query：`id`（回复动态时为动态 id；回复评论时为该评论 id）、`type`（`feed` / `reply`）
- 表单：

| 字段 | 值 |
| --- | --- |
| `message` | 正文 |
| `replyAndForward` | 选中 `"1"`，否则 `"0"` |
| `pic` | OSS 上传结果，多张逗号分隔 |

- 返回：`PostReplyResponse`（`data: TotalReplyResponse.Data`，可直接插入列表）

#### 6.9.2 `POST /v6/feed/createFeed` — 发布动态

- 域名：api
- 表单：

| 字段 | 值 |
| --- | --- |
| `id` | 新建时 `""` |
| `message` | 正文 |
| `type` | 默认 `"feed"`；发到应用时 `"comment"` |
| `status` | 仅自己可见 `"-1"`，公开 `"1"` |
| `targetType` | `apk` / `tag` / `product_phone`（可选） |
| `targetId` | 应用：`1000000000 + appId`；话题/数码：实体 id |
| `pic` | OSS 路径，逗号分隔（`{uploadImagePrefix}/{uploadFileName}`） |
| `extra_title` / `extra_url` | 链接卡片（`loadShareUrl` 结果），可为空 |

- 返回：`CreateFeedResponse`

#### 6.9.3 `POST /v6/upload/ossUploadPrepare` — 图片上传准备

- 域名：api
- 表单：

| 字段 | 值 |
| --- | --- |
| `uploadBucket` | `"image"` |
| `uploadDir` | `"feed"` |
| `is_anonymous` | `"0"` |
| `uploadFileList` | JSON 数组字符串：`[{"name":"<uuid>.<ext>","resolution":"<w>x<h>","md5":"<md5>"}]` |
| `toUid` | `""` |

- 返回：`OSSUploadPrepareResponse`：

```text
data.fileInfo[]: { name, resolution, md5, url, uploadFileName }
data.uploadPrepareInfo: {
  accessKeyId, accessKeySecret, securityToken, expiration,
  uploadImagePrefix, endPoint, bucket, callbackUrl
}
```

#### 6.9.4 阿里云 OSS 直传（非酷安 API）

- 使用 STS 临时凭证（`accessKeyId/accessKeySecret/securityToken`）与 `endPoint`（去掉 `https://`）创建 OSS 客户端。
- 对每张图 `PutObject(bucket, fileInfo[i].uploadFileName, file)`。
- metadata：
  - `contentType`
  - `contentMD5`（Base64）
  - `x-oss-callback`：Base64 JSON，回调到 `https://api.coolapk.com/v6/callback/mobileOssUploadSuccessCallback?checkArticleCoverResolution=0&versionCode=2102031`
  - `x-oss-callback-var`
- 回调参数：`callbackUrl`（服务端下发）、`callbackHost`、`callbackBodyType=application/json`、`callbackBody=filename={fileInfo.name}`。
- 成功后把 `pic` 填为 `{uploadImagePrefix}/{uploadFileName}` 的逗号分隔串，再提交 `createFeed` / `reply`。
- 依赖阿里云 OSS SDK（原生/体积较大）；C001 若实现，需评估纯 JS 签名（OSS V1 签名可用 Node `crypto` 手写）或直接调用 STS + PUT；**不得引入原生二进制**。

### 6.10 其他

#### 6.10.1 `GET /v6/feed/loadShareUrl` — 分享链接解析（P1）

- 域名：api
- 参数：`url`（string）、`packageName`（string，默认 `""`）
- 返回：`LoadUrlResponse`（`data: { title, logo, url, description }`）

#### 6.10.2 `GET /v6/user/followList?...` — 已关注用户（P1）

- 见 §6.3.4；`@` 好友选择时使用当前用户 `uid`。

---

## 7. 响应模型

### 7.1 外层信封

| 模型 | 外层字段 | `data` 类型 |
| --- | --- | --- |
| `HomeFeedResponse` | `status?: int`、`error?: int`、`message?: string`、`messageStatus?: int` | `Data[]` |
| `FeedContentResponse` | 同上 | `Data`（单对象） |
| `TotalReplyResponse` | `status?`、`error?`、`message?` | `Data[]`（无 `messageStatus`） |
| `UserProfileResponse` | `status?`、`error?`、`message?`、`messageStatus?: int` | `Data` |
| `MessageResponse` | 同上 | `Data[]` |
| `CheckCountResponse` | `status?`、`message?`、`messageStatus?: string` | `Data` |
| `LikeFeedResponse` | `data?`、`status?`、`error?`、`message?`、`messageStatus?: string` | `{ follow?: int, count: string }` |
| `LikeReplyResponse` | `data?: string`、`status?`、`error?`、`message?`、`messageStatus?: string` | `string` |
| `CreateFeedResponse` | `status?`、`error?`、`message?`、`messageStatus?: string` | `Data`（含 `id/type/message/pic/picArr...`） |
| `PostReplyResponse` | `status?`、`message?`、`messageStatus?: string` | `TotalReplyResponse.Data` |
| `OSSUploadPrepareResponse` | `status?`、`error?`、`message?`、`messageStatus?: string` | `Data` |
| `UpdateCheckResponse` | **无** `status/error/message` | `Data[]` |
| `LoadUrlResponse` | `status?`、`error?`、`message?` | `Data` |
| `LoginResponse` | 扁平：`status?`、`messageStatus?`、`message?`、`uid?`、`username?`、`token?`、`refreshToken?` | 无 |
| `CheckResponse` | `status?`、`message?`、`messageStatus?: string` | `Data` |

> 成功判定（源码实际逻辑）：
> - 登录：`status == 1`。
> - 列表/详情：`message` 为空且 `data` 非空即视为成功；`status` 不一定为 1，不能只看 HTTP 200。
> - 动作：看 `data`（如新计数、`"删除成功"`）或 `message`；写操作还要检查 `messageStatus`（如 `err_request_captcha`）。
> - `messageStatus` 类型不统一（`int` 或 `string`），实现时一律按可选联合类型处理。

### 7.2 `HomeFeedResponse.Data`（万能实体）

#### 标识与关系

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，也是分页游标 |
| `rid` | long | 关联/根 id |
| `fid` | string | 动态 id（回复/通知指向所属动态） |
| `uid` / `ruid` | string | 作者 / 被回复者 id |
| `username` / `rusername` | string | 作者 / 被回复者名 |
| `entityType` | string | 判别字段：`feed` / `card` / `user` / `apk` / `topic` / `product` / `vote` / `question` / `picCategory` 等 |
| `entityTemplate` | string | 卡片子类型：`refreshCard` / `iconLinkGridCard` / `imageCarouselCard_1` / `iconMiniScrollCard` / `imageTextScrollCard` / `imageSquareScrollCard` / `iconTabLinkGridCard` |
| `entityId` | string | 卡片内实体 id |
| `url` | string | 实体跳转链接/深链 |
| `targetType` / `targetTypeTitle` | string | 目标类型及标题 |
| `feed` | object | 动态引用 `{id,uid,username,message,pic,url}` |
| `targetRow` | object | `{id,logo,title,url,entityType,targetType}` |
| `relationRows` | array | `{id,logo,title,url,entityType}` |
| `tabList` | array | `{title,url,page_name,entityType,entityId}`（部分模型字段写作 `pageName`，消费端应同时兼容） |
| `homeTabCardRows` | array | `{entityType,entityTemplate,title,url,entities,entityId}` |
| `entities` | array | 卡片内实体列表（结构见 §7.6） |

#### 文本

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `message` | string | 富文本 HTML（链接、图片、@、话题） |
| `messageTitle` | string | 文章/投票标题 |
| `messageRawOutput` | string | 文章正文 JSON 数组字符串（见 §8.3） |
| `messageCover` | string | 文章封面 |
| `title` / `subTitle` / `intro` | string | 标题/副标题/简介 |
| `description` / `infoHtml` | string | 描述/HTML 描述 |
| `tags` / `tagPics` | string / string[] | 标签 |
| `feedType` / `feedTypeName` | string | 动态业务类型 |

#### 媒体

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `pic` | string | 单图/封面 URL |
| `picArr` | string[] | 多图 URL 数组 |
| `cover` / `coverPic` / `logo` / `tpic` / `extraPic` | string | 各类封面/图标 |
| `userAvatar` | string | 作者头像 |
| `deviceTitle` / `deviceName` | string | 发布设备 |

> 模型与源码中**不存在** `media` 字段，也没有视频字段；图片统一用 `pic` + `picArr`。

#### 时间与计数

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `dateline` | long | 发布时间（Unix 秒） |
| `lastupdate` | long | 更新时间 |
| `likenum` | string | 点赞数（可能为“1.2万”） |
| `replynum` / `commentnum` / `commentCount` / `commentNum` | string | 回复/评论数 |
| `forwardnum` | string | 转发数（**没有 `sharenum`**） |
| `favnum` | string | 收藏数 |
| `fansNum` / `followNum` / `beLikeNum` / `itemNum` / `hotNum` | string | 其它计数 |
| `isFollow` | int | 关注状态（1/0） |

#### 用户动作

`userAction`：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `like` | int | 已点赞 1 / 未赞 0 |
| `favorite` / `collect` | int | 收藏状态 |
| `follow` / `followAuthor` | int | 关注状态 |
| `authorFollowYou` | int | 作者是否关注你 |

> 模型**没有** `isliked` / `liked` 字段；点赞态唯一来源是 `userAction.like`。

#### 内嵌用户

`userInfo` / `fUserInfo`：`{ uid, username, displayUsername, userAvatar, cover, bio, level, fans, follow, logintime, regdate, entityType }`。

#### 应用字段（`/v6/apk/detail`）

`apkname`、`apkversionname`、`apkversioncode`（**string**）、`apksize`、`apkfile`、`downnum`、`downCount`、`changelog`、`version`。

#### 投票

`vote`：`{ id, type, start_time, end_time, total_vote_num, total_comment_num, total_option_num, max_select_num, min_select_num, message_title, options: Option[] }`

`Option`：`{ id, vote_id, title, total_select_num, status, order, color }`

### 7.3 `TotalReplyResponse.Data`（评论，递归）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 回复 id（分页游标） |
| `uid` / `ruid` / `feedUid` | string | 回复者 / 被回复者 / 楼主 |
| `username` / `rusername` | string | 名称（客户端会拼 `[置顶]`/`[楼主]` 后缀） |
| `message` | string | 回复正文（HTML） |
| `pic` / `picArr` | string / string[] | 图片 |
| `dateline` | long | 时间（Unix 秒） |
| `likenum` | string | 点赞数 |
| `replynum` | string | 子回复数 |
| `userAvatar` | string | 头像 |
| `replyRows` | `Data[]` | 楼中楼（递归） |
| `replyRowsMore` | int | 剩余未加载数，0 表示没有更多 |
| `userAction` | `{ like: int }` | 点赞状态 |
| `userInfo` | `{ username: string }` | 精简用户 |
| `extraKey` | string | 投票评论等扩展键 |

> 动态卡片内的 `replyRows` 是精简类型（`HomeFeedResponse.ReplyRows`，无 `dateline/likenum/replynum/userAvatar` 顶层字段）；详情接口的 `replyRows` 才是上面的完整递归类型。实现时不要合并。

### 7.4 `UserProfileResponse.Data`

`{ uid, username, userAvatar, cover, bio, gender, level, experience, next_level_experience, be_like_num, regdate, logintime, feed, follow, fans, isFollow }`

> `level` 为 string，`experience` 为 int，`regdate` 为 long；`feed/follow/fans` 为 string。

### 7.5 `MessageResponse.Data`

`{ id, rid, uid, username, entityType, dateline, message, infoHtml, title, note, pic, picArr, userAvatar, istag, tags, forwardid, source_id, fid, feed, forwardSourceFeed, likeUsername, likeUid, likeTime, likeAvatar, fromusername, fromuid, fromUserAvatar, device_title, likenum, commentnum, replynum, favnum, userAction }`

### 7.6 `HomeFeedResponse.Entities`（卡片内实体）

`{ device_title, dateline(string), username, url, pic, title, message, logo, id, entityType, alias_title, userInfo }`

> 注意 `Entities.dateline` 是 **string**，与其它模型的 long 不一致。

### 7.7 其它模型

| 模型 | 字段 |
| --- | --- |
| `CheckResponse.Data` | `{ id, status, message_status, uid, username, token, refreshToken, userAvatar, notifyCount }` |
| `CheckResponse.NotifyCount` | `{ notification, contacts_follow, message, atme, atcommentme, commentme, feedlike, badge, dateline }` |
| `CheckCountResponse.Data` | 同上，均 int（`dateline` string） |
| `LikeFeedResponse.Data` | `{ follow?: int, count: string }` |
| `LikeReplyResponse` | `data?: string`（新点赞数或 `"删除成功"`） |
| `CreateFeedResponse.Data` | `{ status, error, messageStatus, id, type, message, pic, device_title, message_signature, picArr }` |
| `OSSUploadPrepareResponse` | 见 §6.9.3 |
| `UpdateCheckResponse.Data` | `{ id: int, title, shorttitle, logo, apkversionname, apkversioncode: long, apksize, lastupdate, packageName, changelog, pkg_bit_type }` |
| `LoadUrlResponse.Data` | `{ title, logo?, url, description }` |

---

## 8. 富文本、媒体与特殊字段

### 8.1 `message`（HTML）

- 动态/评论正文是服务端 HTML 字符串，包含 `<a>`、`<img>`、`<br>`、`@`、话题链接、表情码等。
- 渲染前必须走白名单清洗（见 `AGENTS.md` §7）。
- 链接分类：
  - `coolmarket://...`（AndroidManifest 注册的 scheme）、`https://(www.)coolapk.com/(feed|u|apk|game|t|n|web|faxian|album)/...` → 插件内部路由；
  - 注：源码与 AndroidManifest 中未出现 `coolapk://`，如遇到该 scheme 应按未知协议拒绝，除非后续实测确认。
  - 其它 `http(s)` → 用户确认后外部浏览器打开；
  - 其它协议 → 拒绝。

### 8.2 图片

- 单图 `pic`，多图 `picArr`；缩略图在路径后追加 `.s.jpg`（源码行为）。
- 协议补全：`//image.coolapk.com/...` → `https://...`。
- **防盗链实测**：图片域名要求 `Referer: https://www.coolapk.com/` 且使用浏览器 UA；直接 `<img>`（本地 Referer/无 Referer）会返回 HTTP `567`。因此 C001 必须通过 `shared/images.cjs` 代理：
  - 白名单：`*.coolapk.com`、`pp.myapp.com`；
  - 缩略图：`.s.jpg` + `x-oss-process=image/resize,w_480`（OSS 支持，显著减小体积）；
  - 响应 MIME `image/jpg` 归一化为 `image/jpeg`；
  - 渲染层拿到 data URL 后转 Blob URL，`img-src` 允许 `data:` / `blob:`。
- 不存在视频字段。

### 8.3 `messageRawOutput`（文章正文）

- 值为 JSON **数组字符串**，客户端拼接 `{"data":<原始数组>}` 后解析。
- 元素字段：`type`（`text` / `image` / `shareUrl`，其它过滤）、`message`、`url`、`description`、`title`、`subTitle`、`logo`。
- 实现时单独定义解析函数，失败时降级为纯文本。

### 8.4 表情

- 源码维护 `[xxx]` → 本地 drawable 的映射（`EmojiUtils.kt`）。
- C001 MVP 降级为原文展示；后续如需表情，使用可授权素材，不拷贝酷安内置图片。

### 8.5 类型不一致清单（易踩坑）

| 字段 | 差异 |
| --- | --- |
| `apkversioncode` | `HomeFeedResponse.Data` 为 string；`UpdateCheckResponse.Data` 为 long |
| `regdate` | `HomeFeedResponse.Data` 为 string；`UserProfileResponse.Data` 为 long |
| `level` | `HomeFeedResponse.Data` 为 string；`UserInfo` 为 int |
| `dateline` | 多数 long；`Entities` / `NotifyCount` 为 string |
| `messageStatus` | 多数 int；多个动作模型为 string |
| 计数类 | 几乎全部是 string（可能带“万”等单位），不要按 number 解析 |

---

## 9. 错误与风控

- 业务错误通过 `status` / `message` / `messageStatus` 表达，HTTP 200 也可能失败。
- 登录失效：`checkLoginInfo` 返回 `message == "登录信息有误"`；业务请求也可能返回“请先登录”类文案。
- 写操作风控：`messageStatus == "err_request_captcha"`，走 §4.8。
- 评论读取风控：`status: 403` + 升级文案，或 `messageStatus: "err_request_captcha_v2"`；C001 只降级提示，不绕过。
- 图片防盗链：直接请求返回 HTTP `567`，必须走受控图片代理（§8.2）。
- 频率/风控：可能返回 403/429 或空数据；应立即停止重试并提示用户。
- 禁止把服务端 `message` 直接 `v-html`；只按纯文本展示并截断。

---

## 10. 请求伪代码（Node 侧）

```js
// shared/http.cjs 负责：域名白名单、限速、超时、gzip/br 解压、重定向
async function apiRequest({ host, path, query, method = 'GET', form }) {
  const device = await store.getDevice()           // { deviceCode, userAgent, ... }
  const token = await signer.buildAppToken(device.deviceCode, Date.now())
  const headers = {
    'User-Agent': device.userAgent,
    'X-Requested-With': 'XMLHttpRequest',
    'X-Sdk-Int': device.sdkInt,
    'X-Sdk-Locale': 'zh-CN',
    'X-App-Id': 'com.coolapk.market',
    'X-App-Token': token,
    'X-App-Version': '13.4.1',
    'X-App-Code': '2312121',
    'X-Api-Version': '13',
    'X-App-Device': device.deviceCode,
    'X-Dark-Mode': prefs.dark ? '1' : '0',
    'X-App-Channel': 'coolapk',
    'X-App-Mode': 'universal',
    'X-App-Supported': '2312121',
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: auth.cookieHeader(),               // 无登录态时可为空
  }
  return request({ host, path, query, method, form, headers })
}
```

- `host` 只能是 `api.coolapk.com` / `api2.coolapk.com`；`account.coolapk.com` 走单独的 `accountRequest`。
- 不暴露通用 `request(url)` 给渲染层；渲染层只调用业务方法。
- 动态路径必须由 `shared/api.cjs` 的「操作 → 路径模板」映射生成，或经路径前缀白名单校验。

---

## 11. 实现检查清单（接口层）

- [ ] 设备码生成与持久化；重置后旧 token 立即失效并重算。
- [ ] Token v2 纯函数测试（固定时间、固定设备码的中间值）。
- [ ] 请求头全集与 Cookie 拼接顺序。
- [ ] gzip/br 解压、15 秒超时、限速 300 ms、并发 ≤ 2。
- [ ] 分页器：`page`/`lastItem`/`firstItem` 推进、刷新重置、按 `id` 去重。
- [ ] 图片代理：域名白名单、Referer、缩略图、MIME 归一化、Blob 渲染。
- [ ] 评论验证码/升级提示降级为“原文查看”，无绕过逻辑。
- [ ] 话题/数码 `tabList → dataList` 讨论列表可用。
- [ ] 详情/评论/楼中楼三种 `replyRows` 类型不混用。
- [ ] 计数类字段按 string 保存与展示。
- [ ] 登录流程（P1）只在 Node 侧处理密码与 Set-Cookie，按名称提取。
- [ ] 所有写操作（P1/P2）在 UI 上要有明确的失败/风控提示，不自动重试。
- [ ] 图片 URL 协议补全、https 限制、`referrerpolicy`。
- [ ] 富文本白名单清洗与链接分类测试。
- [ ] 日志不含 Cookie/token/密码/手机号。
