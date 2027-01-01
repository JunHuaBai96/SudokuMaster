# SudokuMaster · 数独大师

一款零依赖、开箱即用的现代数独游戏：支持 **4×4 / 6×6 / 9×9 / 12×12 / 16×16** 五种棋盘、三档难度和**互动式背景音乐**，提供 **Windows 安装包**、**Android 安装包**与**网页版**三种形态。

当前版本：**v1.1.0**

<img width="1193" height="857" alt="image" src="https://github.com/user-attachments/assets/13a7e74a-752d-4df7-965d-805936f6d2c9" />

## 下载与安装

前往本仓库的 [Releases](../../releases) 页面下载 v1.1.0：

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows 10/11 (x64) | `SudokuMaster-Setup-1.1.0.exe` | 安装向导，可选安装位置，自动创建桌面与开始菜单快捷方式 |
| Android 8.0+（已针对 Android 15 适配） | `SudokuMaster-1.1.0-android.apk` | 单文件直装，`minSdk 26` / `targetSdk 35` |
| 任意现代浏览器 | `SudokuMaster-1.1.0.html` / `SudokuMaster-1.1.0-web.zip` | 单文件 HTML 双击即玩；zip 解压后双击 `index.html` 也可离线运行或部署静态站点 |

更详细的安装步骤、常见问题（SmartScreen 提示、未知来源应用授权等）见 [INSTALL.md](INSTALL.md)。

> 安装包均为本地构建，未购买商业代码签名证书：Windows 首次运行可能出现 SmartScreen 提示，请选择「更多信息 → 仍要运行」。

## 玩法与操作

- 每行、每列、每个宫格内数字（16×16 为数字 1-9 与字母 A-G）不能重复；
- 每局有 **3 次容错机会**（心形生命），用完即本局失败，可「重来本局」继续同一道题；
- 每局有 **3 次提示**，提示只填充选中的空格并计为已用提示；
- 支持**笔记模式**（候选数标记）、**撤销**、**擦除**、**重来本局**、**最佳用时**记录（按「玩法 + 难度」分别保存）；
- 右上角「记录」打开**游戏记录**：逐局记录日期、游戏内容（玩法 / 难度 / 题目编号）、游戏事件（开始、填数、填错、笔记、擦除、撤销、提示、完成行列宫、通关 / 失败等）与游戏用时，本机保存，可一键清空。

### 键盘快捷键

| 按键 | 作用 |
| --- | --- |
| 方向键 | 移动选中格 |
| `1`-`9`、`A`-`G` | 填入对应数字 / 字母（笔记模式下写入候选数） |
| `N` | 切换笔记模式 |
| `H` | 提示 |
| `M` | 背景音乐开关 |
| `Ctrl+Z` / `Backspace` / `Delete` | 撤销 / 擦除 / 擦除 |
| `Esc` | 关闭弹窗 / 取消选中 |
| `Enter` | 确认弹窗主按钮 |

手机端直接点选格子、再点右侧数字键盘即可；数字键盘不再实时标记「已用完」或「暂不可填」，仅高亮当前选中格的数字。

## v1.1.0 更新内容

- 取消选中格子后数字键盘对「已用完」「暂不可填」数字/字母的实时标记与图例、剩余数量角标，保留当前数字高亮；
- 新增游戏记录：按局记录日期、游戏内容、游戏事件与游戏用时，右上角「记录」可查看完整事件时间线并清空；
- Windows / Android 15 / Web 共用同一套核心代码，三端行为一致，版本号统一升级至 1.1.0（Android versionCode 2，可直接覆盖升级）。

## v1.0.0 更新内容

### 1. 核心逻辑修复（Bug 修复）

- 修复切换玩法（4×4 / 6×6 / 9×9 / 12×12 / 16×16）后棋盘尺寸、宫格划分与候选数不更新的问题；
- 重写题目生成器：位运算 + 最少候选优先（MRV）的随机回溯生成终盘，逐格挖空并做**唯一解校验**（带节点预算），保证每道题有且仅有一个解，且生成过程不卡死；
- 16×16 棋盘正确显示并使用字母 `A-G`，数字键盘、键盘输入、候选数均支持字母；
- 修复重置/重来后选中状态指向旧格子、事件重复绑定、计时器重复启动等状态残留问题；
- 最佳成绩统一到同一存储结构（按玩法 + 难度分键），修复两套存储不一致导致记录丢失的问题；
- 修复「提示」可覆盖题目预填数字、游戏结束后仍可操作、失败后计时器未停止等问题；
- 补全并修正行/列/宫高亮、同数字高亮、键盘焦点与无障碍（`aria` 状态、`focus-visible`）等交互逻辑。

### 2. 界面与交互重设计

- 全新视觉：瓷白靛蓝浅色主题 + 墨夜星蓝深色主题，一键切换并记忆偏好；
- 棋盘大小随视口自适应（容器查询），桌面端棋盘 + 数字键盘 + 工具区同屏展示，手机端 320px 窄屏也不横向溢出；
- 落子/提示/错误/完成行列宫均有动效反馈：弹跳、抖动、行列闪光、Toast 提示、通关彩带；
- 数字键盘带当前高亮（v1.1.0 起移除「已用完 / 暂不可填」实时标记）；
- 玩法说明可折叠，弹窗支持确认/结果两种形态，支持 `prefers-reduced-motion` 减少动效。

### 3. 互动式背景音乐（可开关）

- 纯 Web Audio 程序化合成，**无需任何音频文件**：D 大调五声音阶氛围 Pad、低音、拨弦琶音与沙锤，叠加卷积混响与延迟；
- 音乐随对局**实时变化**：盘面越接近完成，编曲强度越高；失误次数越少（剩余机会 ≤2），节奏与和声越紧张；
- 互动音效：落子五声音阶递进、笔记/擦除/撤销、完成一行/列/宫琶音、提示钟音、失误提示音、通关与失败旋律；
- 右上角开关一键开启/关闭（状态本地记忆），支持音量滑块；首次点击/按键后解锁音频（遵循浏览器自动播放策略），关闭后淡出并挂起音频上下文；Android 端失焦/切后台自动暂停。

## 项目结构

```
index.html            页面结构
css/themes.css        主题变量（浅色/深色）与基础样式
css/style.css         布局、棋盘、数字键盘、弹窗、响应式
js/sudoku.js          数独核心：终盘生成、唯一解挖空、冲突检测、提示
js/audio.js           MusicEngine：程序化互动背景音乐与音效
js/ui.js              界面渲染、输入处理、计时/记录、弹窗/Toast/彩带
js/game.js            启动入口（挂载 game / ui / audioEngine）
assets/               图标资源（SVG + PNG）
electron/             Electron 桌面端主进程
android/              Android WebView 外壳工程（原生 Java，无 Gradle 依赖）
tools/                图标生成、Electron afterPack、Android 构建脚本
build/                Windows 打包图标（icon.ico / icon.png）
```

## 本地运行与构建

### 直接运行网页版

双击 `index.html`，或在本目录启动任意静态文件服务器后访问。

### Windows 安装包（需 Node.js 18+）

```bash
npm install
npm run dist:win      # 输出 dist/SudokuMaster-Setup-1.1.0.exe
```

### Android 安装包

需要 JDK 17+ 与 Android SDK（`platforms/android-35`、`build-tools/35.0.0`），在 `android/keystore/keystore.properties` 配置签名密钥后：

```bash
bash tools/build-android.sh   # 输出 dist/SudokuMaster-1.1.0-android.apk
```

脚本会同步网页资源到 `android/app/src/main/assets/`，依次执行 aapt2 编译链接 → javac → d8 → zipalign → apksigner。

### 自动发布（GitHub Actions）

`.github/workflows/release.yml` 可在仓库 Actions 页面手动触发（Run workflow）：在官方 Windows / Ubuntu runner 上分别构建 Windows 安装包、单文件网页 HTML、Android APK 与网页版压缩包，随后创建（或重建）`v1.1.0` Release 并上传全部资产。Android 任务内嵌了与本地一致的项目自签名密钥，保证 CI 产物与本地构建签名一致；若你准备长期公开发布，建议换成自己的私密密钥并通过仓库 Secrets 注入。

### 重新生成图标（可选）

```bash
python tools/generate_icons.py   # 需 Pillow
```

## 技术栈

- 原生 HTML5 + CSS3 + JavaScript（ES2020），无框架、无运行时依赖
- Web Audio API（程序化音乐合成）
- Electron 33 + electron-builder（Windows 打包）
- Android WebView + 原生 Java 外壳（Android 打包）

## 许可证

[MIT License](LICENSE)
