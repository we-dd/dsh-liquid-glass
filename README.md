# dsh-liquid-glass

把 macOS 26/27 的 **Liquid Glass** 视觉语言装到 DeepSeek Harness 的 Web 界面上：浮起的磨砂玻璃面板、被玻璃折射的底色、按下时的液态回弹，以及按 Apple HIG 补全的输入框状态。

> 纯客户端插件：只注入 CSS + 少量 DOM/指针逻辑，不碰 Host 服务、不发网络请求、不改业务数据。
> 在 DSH Desktop `0.11.1` 上开发并验证（`0.2.1-rc.2` 起的客户端模块协议）。

---

## 1. 它长什么样

四层叠出来的一个材质，而不是给面板换个颜色：

| 层 | 作用 | 落在哪 |
| --- | --- | --- |
| **底色层** `#lg-wall` | 玻璃需要有东西可"透"。亮色是 `#f2f5fa → #e9eef7 → #e3e9f3` 的 168° 渐变，暗色是 `#0b0d12 → #05070a` | `--lg-wall-paint` |
| **材质层** | 侧边栏、内容列、输入框、菜单、弹窗都是半透明玻璃：`backdrop-filter: blur() saturate() brightness()` + 薄膜 + 顶部 1.5px 高光边 + 0.5px 描边 + 大范围柔投影 | `src/glass.css` |
| **边缘层** | 面板 `::before` 是同一份底色的放大副本，用 `mask-composite` 裁成一圈边带，边缘因此像被"折弯"的背景 | `::before` |
| **交互层** | 按下按钮 `data-lg-press` 触发液态压感；面板每 19s 扫过一道极光；输入框随滚动速度折射 | `src/client.template.js` |

颜色全部取自现存设计令牌（`--dsw-alias-*`），插件只是把它们换成同色系的半透明版本，所以换主题、换强调色时玻璃会自动跟着走。

## 2. 视觉规格（当前取值）

| 项目 | 亮色 | 暗色 |
| --- | --- | --- |
| 面板薄膜 `--lg-panel-a / -b` | `rgba(255,255,255,.07)` / `.035` | `rgba(26,28,34,.55)` / `rgba(15,17,21,.45)` |
| 背板模糊 `--lg-blur` | `10px` | `10px` |
| 边缘高光 `--lg-edge` | `rgba(255,255,255,.6)` | `rgba(255,255,255,.14)` |
| 面板圆角 | `30px`（同心：控件更圆） | 同 |
| 面板外边距 | `12px`（四边，含底部） | 同 |
| 窗口圆角 `--lg-window-radius` | `30px`，`corner-shape: superellipse(1.7)` | 同 |
| 控件 | 胶囊（`border-radius: 999px`）：新会话键、权限/模型 chip、状态 pill | 同 |
| 菜单 / 弹层 | `20px`，与面板同族 | 同 |

正文仍是令牌文字色；玻璃只负责"面"，不负责"字"。

## 3. 安装 / 卸载

```powershell
# 安装：DSH 设置 → 插件 → 从本地目录安装 D:\harness\dsh-liquid-glass
#      或由 Agent 调用 plugin_manager install_bundle
# 卸载：DSH 设置 → 插件 → 停用 / 移除 dsh-liquid-glass
```

`apply()` 返回 disposer，停用后注入的样式、壁纸层、指针监听、镜像按钮全部回收，界面回到原生状态。

装好后需要**重新加载页面**才能看到效果；本构建的菜单里没有"重新加载"，重开应用最稳。

## 4. 文件结构

```
dsh-liquid-glass/
├─ package.json           # dsh.client / dsh.bundle 声明
├─ cordis.patch.yml       # 把 Host 半身插入 loader
├─ lib/
│  ├─ index.js            # Host 半身：无服务依赖，仅占位
│  └─ client.js           # 构建产物：CSS + 客户端行为（勿手改）
├─ src/
│  ├─ glass.css           # 材质、边缘、令牌、控件（唯一需要手改的样式源）
│  └─ client.template.js  # 客户端半身模板，__LIQUID_GLASS_CSS__ 由构建注入
├─ assets/
│  ├─ app-icon.png        # 1024² 官方蓝鲸（透明底），用作窗口/任务栏图标
│  └─ app-icon.ico        # 16–256 多尺寸，桌面与开始菜单快捷方式用
├─ tools/
│  ├─ build.mjs           # 无打包器：模板 + CSS → lib/client.js
│  └─ patch-shell.cjs     # 可选：给 app.asar 打无边框透明窗口补丁（见 §7）
└─ docs/                  # 效果截图
```

## 5. 开发循环

```powershell
node tools/build.mjs     # 重新生成 lib/client.js
```

DSH 的 `clientModules` 监视已登记客户端的文件；产物变了之后重新加载页面即可，不必重启 Harness。若已装到 `.generations/live/<pkg>+<ver>+<hash>/`，需要把新产物同步进该目录。

## 6. 关键实现

### 输入框

HIG 里输入框不是"某个圆角"，而是一套状态（[Text fields](https://developer.apple.com/design/human-interface-guidelines/text-fields)）。这个多行 composer 只搬状态语义，不搬 22pt 单行高度：

| 状态 | 契约 | 实现 |
| --- | --- | --- |
| 空闲 | 中性表面，发送键非强调 | `:disabled` → 10% 灰底 + 中性箭头 |
| 获得焦点 | 焦点必须可见 | `:focus-within` → 1.5px `#4176e6` 描边 + 5px 12% 柔光 |
| 有内容 | 发送键转强调色 | 应用自身 `disabled → enabled`，插件补阴影层次 |
| 光标 / 选区 | 用强调色 | `caret-color`、`::selection` |
| 折射 | 滚动内容从输入框背后滑过 | SVG `feDisplacementMap`，位移量由 scroller 速度驱动，挂在 `--lg-composer-lens` |

**停靠**：composer 是消息区后面的一个 flex item，靠消息区撑开才落在底部。当消息区缺失（会话日志读不出来、渲染进程掉线）时它会浮到标签栏下面，所以加了一条 `margin-top: auto` 把座位压回列底；hero（新会话）态显式排除，那里的居中是有意设计。

### 问询卡（对话中途弹出让你选的选项面板）

它挂在**同一个 composer 座位**里，类名 `Mbwy4a_card` / `LVzXQa_card`。注意 `[class*="composer"]` 也会匹配 `wSkVaW_composerSeat`，如果不排除，问询卡会继承输入框的 `999px` 胶囊圆角 —— 一个 800×350 的卡片圆角被钳到半高，顶部标题就被吃掉。所以：

- 输入框那套规则统一加 `:not([class*="Mbwy4a"]):not([class*="LVzXQa"])`；
- 问询卡自己给 `20px` 面板圆角 + 玻璃底 + 面板投影（亮/暗两套）；
- 卡片打开时，列顶那条 22px 滚动边缘渐隐自动关闭（`:has()`），否则标题会被淡化。

### 侧栏收起键

外壳把按钮画在侧栏标题行末尾，和品牌字标挤在一起。插件做的是**镜像**：原按钮留在 DOM 里（`.lg-toggle-origin` 隐藏）继续拥有 React 状态与快捷键，镜像按钮放在侧栏内部右上角，垂直居中品牌行（位置由 `getBoundingClientRect()` 实时算出，不是写死像素）。侧栏折成 46px 窄栏时镜像自动让位，让外壳自己的鲸鱼标接管。

### 品牌与图标

官方标志色 `#4D6BFE`，鲸鱼矢量取自应用内原有的官方图形（`viewBox 0 0 23.16 17.04`），所以是同一只鲸、同一条曲线：

| 位置 | 做法 |
| --- | --- |
| 侧栏品牌位 `sidebar.brand.mark` | 隐藏外壳自绘的"气泡鲸"，用矢量遮罩画官方鲸（任意缩放不糊，跟随品牌色） |
| 首屏 `conversation.hero.brand.mark` | 同上，官方鲸 + 品牌蓝 |
| 浏览器标签页 favicon | 官方鲸 SVG（`data:` URI），停用插件自动恢复 |
| 窗口 / 任务栏图标 | `resources/icon.png` ← `assets/app-icon.png`（1024²，透明底） |
| 桌面 / 开始菜单 | 快捷方式 `IconLocation` 指向 `resources/icon.ico` ← `assets/app-icon.ico` |

图标**没有底板**：只是蓝鲸本身，亮暗背景下都验过可读（16px 仍能认出轮廓）。`DSH Desktop.exe` 里内嵌的 PE 图标没有改动 —— 那需要重写资源、会破坏厂商签名。

### 窗口（可选，需外壳补丁）

`tools/patch-shell.cjs` 给 `app.asar` 打个可复原的补丁：`frame: false` + `transparent: true`、背景透明、加 `lg:window` IPC 桥。补丁后窗口由页面自己画圆角，四角透出桌面；右上角的三颗交通灯（红/黄/绿）就是真实控件。没打补丁时这一切自动跳过，不会报错。

## 7. 已知边界

- **只要 Chromium/Electron**（`backdrop-filter`、`mask-composite`、`corner-shape`、`:has()`）。
- 组件类名是 CSS Modules（`_xxx_<hash>_<n>`），插件用 `[class*="语义名"]` 与 `:has()` 定位；上游改版后最多退化为"某块面不再玻璃"，不会崩。
- 玻璃会压低对比度上限：正文仍走令牌文字色，亮/暗两套下均已确认可读；要更强对比就调 `--lg-panel-a / -b`（越接近 1 越不透明）。
- 尊重 `prefers-reduced-motion`，但不处理"降低透明度"系统开关（可加一条 media query）。
- 不修改 DOM 结构、不包裹组件、不注册 Slot，因此不影响会话、工具卡、流式渲染。
- 面板底边到窗口底边那 12px 是**壁纸缝**：圆角靠它才看得见。想彻底去掉这条缝，只能把缝填成面板同色（圆角退化成极细描边）或让它透明（透出桌面）。
- 图标替换只覆盖 `resources/icon.*` 与快捷方式；exe 内嵌图标保持厂商签名不动。

## 8. 回滚

| 改动 | 回滚方式 |
| --- | --- |
| 外壳补丁 | `node tools/patch-shell.cjs --restore`（读 `app.asar.bak-titlebar`） |
| 窗口图标 | `resources/icon.png.bak-*` 覆盖回去，重启应用 |
| 快捷方式图标 | 把 `.lnk` 的 `IconLocation` 改回 `<exe>,0` |
| 页面内的所有改动 | 停用插件即可 |
