<div align="center">

# 🐋 大肥鱼 · Dafeiyu

**把 DeepSeek Harness 装进手机。**
免 Root 的 PRoot 本机引擎，也能反过来遥控你电脑上的 DSH。

[![Release](https://img.shields.io/github/v/release/cjosn/babywhale?style=flat-square&label=release&color=0ea5e9)](https://github.com/cjosn/babywhale/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/cjosn/babywhale/total?style=flat-square&label=downloads&color=22c55e)](https://github.com/cjosn/babywhale/releases)
[![Stars](https://img.shields.io/github/stars/cjosn/babywhale?style=flat-square&label=stars&color=f59e0b)](https://github.com/cjosn/babywhale/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/cjosn/babywhale?style=flat-square&label=last%20commit&color=8b5cf6)](https://github.com/cjosn/babywhale/commits/main)
[![License](https://img.shields.io/github/license/cjosn/babywhale?style=flat-square&label=license&color=64748b)](LICENSE)

[**下载 APK**](https://github.com/cjosn/babywhale/releases/latest) · [更新日志](https://github.com/cjosn/babywhale/releases) · [文档](#文档) · [构建](#构建)

<sub>Android · arm64 · Flutter · PRoot · 内置 DSH 0.2.2-rc.5</sub>

</div>

---

## 它解决什么问题

手机上的 AI 客户端大多只是个壳：模型在云端，工具在云端，你的文件、终端、项目全都不在。大肥鱼走的是另一条路——**把一个完整的 DeepSeek Harness 引擎塞进 Android**。

| | 传统手机 AI App | 大肥鱼 |
| --- | --- | --- |
| 引擎 | 云端 API | **本机 PRoot Ubuntu**，免 Root、免 Termux |
| 工具 | 服务商提供 | 文件、终端、计划任务、子智能体、插件、MCP、技能，全在你手机上跑 |
| 数据 | 上传到云端 | 留在设备里，`/root` 用户数据可原地升级并保留 |
| 远程 | 只能连自己 | 也能当客户端，连你电脑/服务器上的 DSH |

一次安装，手机既是**客户端**也是**主机**。

## 最近更新

### v1.8.2 · Blender 4.5.1 LTS、对话框内嵌 3D 卡片、Sculta + Blender 协同

- **Blender 4.5.1 LTS 一键安装/升级**：补齐 `libSM.so.6` / `libICE.so.6` 运行库并优化镜像切换，真机实测一键就绪，保留 4.0.2 回退
- **网页模式对话框内嵌 3D 卡片**：聊天气泡里的 `.glb` 链接自动渲染为可拖动旋转、缩放、全屏的交互式 3D 预览卡片
- **受控高级脚本与电影级成图/动画**：`blender_agent_script` 支持 `bmesh`、`numpy` 程序化贴图、Nishita 物理天空、AgX 色彩管理、Cycles CPU 渲染与 `frame_start`/`frame_end`/`fps` MP4 动画输出
- **Sculta + Blender 协同管线**：Sculta 精密硬表面/放样/布尔建模导出 `.glb` 后，可直接导入 Blender 4.5 精修细节与电影级渲染，已同步写入 `dsh-go-guide`
- **工作台稳定性修复**：修复独立工作台与侧边栏 SSE 占满连接池导致的卡死问题；内置产品配方自动开新页避免旧场景遮挡

<details>
<summary><b>更早的版本</b></summary>

| 版本 | 日期 | 主题 |
| --- | --- | --- |
| v1.8.1 | 12-16 | Blender 4.5 LTS 统一启动器、四视角质检与内置产品配方 |
| v1.6.35 | 12-15 | 引擎升级到 DSH 0.2.2-rc.5、多页面 Blender、材质工坊、全屏画幅 |
| v1.6.34 | 12-14 | 手机端 Blender 工作台：一键安装 Blender + glTF 依赖，自动挑选可用镜像 |
| v1.6.33 | 12-14 | 建模与长对话更新，Sculta 3D 稳定性修复 |
| v1.6.32 | 12-14 | 建模侧栏与长对话修复，横屏/窄屏视口与 WebGL 上下文恢复 |
| v1.6.31 | 12-13 | 集成 Sculta 3D 建模与实时可视化（Rust/WASM + three.js） |

</details>

## 核心能力

<table>
<tr><td width="120"><b>🧠 引擎</b></td><td>

本机 PRoot 引擎，免 Root、免 Termux；内置 DSH 0.2.2-rc.5，支持本机 / SSH / 远程主机三种模式切换

</td></tr>
<tr><td><b>💬 对话</b></td><td>

会话、工作区、文件、终端、计划任务、子智能体；语音输入、朗读、字幕

</td></tr>
<tr><td><b>🧊 建模</b></td><td>

Blender 4.5.1 LTS 工作台（多页面、材质工坊、高级脚本 Cycles 电影级成图与 MP4 动画、对话框内嵌 3D GLB 卡片）＋ Sculta 3D 协同建模：Sculta 精密造型导出 GLB，Blender 4.5 精修与渲染

</td></tr>
<tr><td><b>🌐 浏览器</b></td><td>

内置 <code>dsh-ego-browser</code> 与 <code>dsh-browserd</code>（<code>127.0.0.1:3099</code>）驱动本机 Chromium，通过 CDP 管理，右侧栏实时画面 + 鼠标接管

</td></tr>
<tr><td><b>🧩 扩展</b></td><td>

插件市场、原生插件、MCP、技能；系统级插件随包装配

</td></tr>
<tr><td><b>📱 体验</b></td><td>

原生界面 + 网页界面双形态，桌宠，App 内检查更新并直接安装

</td></tr>
</table>

## 下载

| 文件 | 说明 |
| --- | --- |
| `dafeiyu-<版本>-arm64.apk` | 正式安装包，常规手机选这个 |
| `SHA256SUMS` | 校验和 |
| `update.json` | 更新清单，供 App 内检查更新使用 |

下载 → 安装前请确认 `SHA256SUMS` 与 `update.json` 里的哈希一致。

## 技术栈

![Flutter](https://img.shields.io/badge/Flutter-02569B?style=flat-square&logo=flutter&logoColor=white)
![Dart](https://img.shields.io/badge/Dart-0175C2?style=flat-square&logo=dart&logoColor=white)
![Android](https://img.shields.io/badge/Android-3DDC84?style=flat-square&logo=android&logoColor=white)
![Kotlin](https://img.shields.io/badge/PRoot-7F52FF?style=flat-square&logo=linux&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Rust](https://img.shields.io/badge/Rust%2FWASM-000000?style=flat-square&logo=rust&logoColor=white)
![three.js](https://img.shields.io/badge/three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Blender](https://img.shields.io/badge/Blender-EA7600?style=flat-square&logo=blender&logoColor=white)
![Chromium](https://img.shields.io/badge/Chromium%20CDP-4285F4?style=flat-square&logo=googlechrome&logoColor=white)

## 构建

需要 **Flutter**、**JDK 17**、**Android SDK 36**、**Node.js 24**。

```bash
cd app
flutter pub get
flutter build apk --release --flavor arm64 --target-platform android-arm64
```

产物：`app/build/app/outputs/flutter-apk/app-arm64-release.apk`

## 文档

- [ego-browser 边界与排障](docs/ego-browser.md)
- [dsh-purge pending / skipped 说明](docs/dsh-purge-pending-skipped.md)
- [第三方组件与素材](THIRD_PARTY_NOTICES.md) · [ASSETS.md](ASSETS.md)

## 来源与许可

大肥鱼由 [cjosn](https://github.com/cjosn) 维护，是 YG 的 DSH Go 分支。

代码以 **AGPL-3.0** 发布，`sdk/` 与 `examples/` 为 MIT。

<div align="center">

如果这个项目对你有用，点个 ⭐ 是最好的支持。

[![Star History Chart](https://api.star-history.com/svg?repos=cjosn/babywhale&type=Date&theme=dark)](https://star-history.com/#cjosn/babywhale&Date)

</div>
