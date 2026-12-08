# MusicDL 多端交付包

目标仓库：<https://github.com/zzw-198908/musicdl>

`fork-overlay` 中的目录结构与目标仓库根目录一致，可直接叠加到你的 fork。现有
LibreTV 不需要停止或删除。

## 当前线上状态

- 地址：<http://139.196.167.38:8765/>
- 健康检查：`/api/health` 返回 200
- 新版账号登录界面已部署并完成注册、登录、搜索验证
- LibreTV 容器仍在 `8080` 正常运行
- musicdl 下载与缓存继续使用原 Docker 数据卷

首次进入时点击“注册账号”，创建自己的账号和密码。账号和会话写入
`/data/musicdl/users.db`，密码使用 scrypt 加盐哈希保存。登录会话保存在
HttpOnly Cookie 中，有效期 7 天。原 API Token 仅作为服务器内部凭证使用，
普通用户不再需要手工输入或保存它。

## 已包含内容

- Web 服务容器化部署：`fork-overlay/deploy`
- 现有 `musicdl-cloud` 服务的账号版界面：`musicdl-cloud-ui-v2`
- 账号注册、密码哈希和 HttpOnly 会话认证：
  `musicdl-cloud-auth/auth_extension.py`
- 双端本地喜欢列表、歌词查看、在线播放和按歌曲名展示的本地下载任务
- APK 底部固定导航；Windows 可选择任意下载目录；Android 可自定义下载子目录
- 服务器监听、访问令牌、健康检查、下载目录与并发限制改造：
  `fork-overlay/examples/claudeai-modern-web-music-player/app.py`
- 手机端响应式样式补充：
  `fork-overlay/examples/claudeai-modern-web-music-player/static/style.css`
- Windows 10/11 x64 客户端源码：`fork-overlay/clients/windows`
- Android 6.0+ 客户端源码：`fork-overlay/clients/android`
- GitHub Actions 自动构建 Windows 安装包、便携版和 Android APK：
  `fork-overlay/.github/workflows/build-clients.yml`

## 服务架构

服务器只新增一个音乐服务容器：

```text
浏览器 / Windows / Android
            |
      HTTPS 或 8088
            |
       musicdl-web
            |
   musicdl + ffmpeg
```

LibreTV 的容器、目录、端口和 Nginx 站点均保持不变。若音乐服务需要域名，请另建
一个子域名站点，例如 `music.example.com`。

## 云端部署

将 `fork-overlay` 叠加到 fork 后，在服务器上执行：

```bash
cd musicdl/deploy
bash install-server.sh
```

脚本会生成随机访问令牌、构建并启动容器、等待健康检查，然后输出首次连接地址。
完整说明见 `fork-overlay/deploy/README.md`。

如果服务器已有 Docker 和 Compose，则无需删除其他容器。部署音乐服务不需要重装
LibreTV。

### 替换现有 musicdl-cloud 界面

若服务器继续使用 `/opt/musicdl-cloud` 的 FastAPI 后端，可直接替换其静态文件：

```bash
mkdir -p /tmp/musicdl-cloud-ui
tar -xzf musicdl-auth-ui.tar.gz -C /tmp/musicdl-cloud-ui
bash /tmp/musicdl-cloud-ui/deploy-ui.sh
```

新界面包含账号注册登录、深色响应式布局、多音乐源筛选、分组结果、批量下载、
任务状态、文件列表和可用的直链播放控制。服务器公网地址使用
`139.196.167.38:8765`。

## Windows 客户端

客户端是 Electron WebView 外壳，支持：

- 首次启动配置服务器地址；
- 默认连接 `http://139.196.167.38:8765/`；
- 账号注册和登录在客户端页面内完成；
- 保存访问令牌和登录 Cookie；
- 原生 Windows 下载目录与下载进度；
- 菜单中修改服务器、重新加载、缩放和打开下载目录；
- 禁止远程页面获得 Node.js 权限，并限制站外跳转。

本地构建：

```powershell
cd clients/windows
npm install
npm run dist
```

输出位于 `clients/windows/dist`：

- `MusicDL-1.2.0-x64-Setup.exe`：NSIS 安装包；
- `MusicDL-1.2.0-x64-Portable.exe`：便携版。

未配置代码签名证书时，Windows SmartScreen 可能提示“未知发布者”。

本次已生成：

- `outputs/MusicDL-1.2.0-x64-Setup.exe`
- `outputs/MusicDL-1.2.0-x64-Portable.exe`

## Android 客户端

安卓端直接复用同一套响应式音乐界面，额外提供：

- 原生服务器地址配置；
- 默认连接生产服务；
- 账号注册和登录在应用内完成；
- 持久化登录 Cookie；
- 系统 `DownloadManager` 下载；
- 返回键网页历史导航；
- 长按页面重新打开服务器配置。

本地构建需要 JDK 17 和 Android SDK 35：

```bash
cd clients/android
gradle assembleDebug
```

APK 位于：

```text
clients/android/app/build/outputs/apk/debug/app-debug.apk
```

当前 `outputs/MusicDL-Android-1.2.0.apk` 已通过 zipalign 校验对应的 debug
签名，可直接侧载。上架应用商店前应配置正式 release 签名。

## 构建产物校验

- Android：`96D707FAFF2791F7643E6741F74791D51F5A0ADEDC72853BE4EA377DC192041E`
- Windows 安装版：`CC831804EE82E577DB8754E625FF96A66578551270454E3FDB3047BA84B02CD5`
- Windows 便携版：`DBB6E9C4BC5AF32FD5A2400CDF29399F1050A847DA9275909307B1FECBEAB1A0`

## GitHub 自动构建

推送 `clients` 相关文件后，在 GitHub Actions 手动运行
`Build MusicDL clients`，或在相关路径发生提交时自动运行。构建完成后，从
Actions 的 Artifacts 下载：

- `MusicDL-Windows-x64`
- `MusicDL-Android`

## 生产环境注意事项

- 必须保留生成的 `MUSICDL_ACCESS_TOKEN`，不要提交 `deploy/.env`。
- 推荐通过 Nginx + HTTPS 暴露服务；示例配置位于
  `deploy/nginx-musicdl.conf.example`。
- 单实例只使用一个 Gunicorn worker，因为曲目令牌和下载进度保存在内存中。
- 搜索和下载依赖服务器访问各音乐平台，部分平台可能要求额外 Cookie 或外部 CLI。
- 请只下载你有权访问和使用的内容，并遵守各平台条款。
