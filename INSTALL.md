# SudokuMaster v1.1.0 安装说明

## Windows（10 / 11，64 位）

1. 下载 `SudokuMaster-Setup-1.1.0.exe`（约 78 MB）。
2. 双击运行安装向导：
   - 如出现「Windows 已保护你的电脑」（SmartScreen）提示，点击 **更多信息 → 仍要运行**。这是因为安装包未使用付费代码签名证书，并非文件损坏。
   - 选择安装位置（默认安装在当前用户目录，无需管理员权限；也可以勾选为所有用户安装）。
   - 点击「安装」，完成后自动创建桌面快捷方式与开始菜单项「SudokuMaster 数独大师」。
3. 从桌面或开始菜单启动游戏。卸载可在「设置 → 应用」中找到 **SudokuMaster 数独大师**，卸载默认保留游戏记录。

系统要求：Windows 10/11 x64，无需额外运行库（Electron 运行时已内置）。

## Android（8.0 及以上，推荐 Android 15）

1. 下载 `SudokuMaster-1.1.0-android.apk`（约 320 KB）。
2. 在手机上打开下载的 APK；系统会提示「未知来源应用」或「允许来自此来源的应用」，按提示前往设置开启允许后返回继续安装。
   - 部分厂商系统（小米/华为/OPPO/vivo 等）安装时可能要求关闭「纯净模式」或进行安全扫描，选择「继续安装」即可。
3. 安装完成后桌面出现「数独大师」图标，点击启动。

说明：
- 该 APK 已针对 Android 15（`targetSdkVersion 35`）适配边到边显示与状态栏/导航栏安全区，同时兼容 Android 8.0 及以上；
- 游戏完全离线运行，不申请网络、存储、定位等权限（仅使用震动权限用于错误反馈）；
- 安装包由项目自带密钥签名（APK Signature Scheme v2/v3），后续版本可直接覆盖升级并保留本地记录。

## 网页版（任意系统）

1. 直接下载单文件 `SudokuMaster-1.1.0.html`，双击用 Chrome / Edge / Firefox / Safari 打开即可离线游玩；
2. 或下载 `SudokuMaster-1.1.0-web.zip` 并解压，双击解压目录中的 `index.html`；
3. 也可以把解压目录整体部署到任意静态网站托管。

## 校验文件

`SHA256SUMS.txt` 列出了本次发布所有文件的 SHA-256 校验值，下载后可用于确认文件完整：

```bash
# Windows PowerShell
Get-FileHash .\SudokuMaster-Setup-1.0.0.exe -Algorithm SHA256
# macOS / Linux
shasum -a 256 SudokuMaster-1.0.0-android.apk
```
