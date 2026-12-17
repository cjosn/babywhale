<div align="center">

# 🐋 大肥鱼 · Dafeiyu

**把 DeepSeek Harness 装进手机。**
免 Root 的 PRoot 本机引擎，集成 Blender 4.5.1、Sculta 3D、Chromium 自动化浏览器、手机操控与影视级渲染管线，也能反过来遥控你电脑上的 DSH。

[![Release](https://img.shields.io/github/v/release/cjosn/babywhale?style=flat-square&label=release&color=0ea5e9)](https://github.com/cjosn/babywhale/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/cjosn/babywhale/total?style=flat-square&label=downloads&color=22c55e)](https://github.com/cjosn/babywhale/releases)
[![Stars](https://img.shields.io/github/stars/cjosn/babywhale?style=flat-square&label=stars&color=f59e0b)](https://github.com/cjosn/babywhale/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/cjosn/babywhale?style=flat-square&label=last%20commit&color=8b5cf6)](https://github.com/cjosn/babywhale/commits/main)
[![License](https://img.shields.io/github/license/cjosn/babywhale?style=flat-square&label=license&color=64748b)](LICENSE)

[**下载 APK**](https://github.com/cjosn/babywhale/releases/latest) · [更新日志](docs/changelog.md) · [内置工具与能力](#内置工具与系统插件全览) · [文档](#文档) · [构建](#构建)

<sub>Android · arm64 · Flutter · PRoot Ubuntu 24.04 · 内置 DSH 0.2.2-rc.5 · Blender 4.5.1 LTS</sub>

</div>

---

## 它解决什么问题

手机上的 AI 客户端大多只是个壳：模型在云端，工具在云端，你的文件、终端、项目全都不在。大肥鱼走的是另一条路——**把一个完整的 DeepSeek Harness 引擎与 Linux 开发/创作环境塞进 Android**。

| | 传统手机 AI App | 大肥鱼 |
| --- | --- | --- |
| 引擎 | 云端 API | **本机 PRoot Ubuntu 24.04**，免 Root、免 Termux |
| 工具 | 服务商提供 | 文件、终端、计划任务、子智能体、插件、MCP、技能、Blender 4.5、Sculta 3D、Chromium 浏览器，全在你手机上跑 |
| 数据 | 上传到云端 | 留在设备里，`/root` 用户数据、对话、工作区、模型与 Blender 环境原地升级保留 |
| 远程 | 只能连自己 | 也能当客户端，通过 SSH / DSH Remote 连接你电脑或服务器上的 DSH |

一次安装，手机既是**客户端**也是**主机**。

---

## 最近更新

### v1.9.5 · 多 Agent 一体化、系统插件恢复与稳定性修复

- **多 Agent 引擎选择**：主机弹层支持 DSH、Claude Agent、Codex、Antigravity 与 Pi；ACP 还可接入 OpenCode、Gemini CLI、Qwen Code 和自定义命令行 Agent，不再局限于 DSH 自带对话
- **统一外部 Agent 体验**：后端检测、独立对话页、历史会话、后台运行、断线重附、能力展示与结构化交接包；也可通过 SSH 部署电脑端独立 Agent Host
- **品牌空状态**：新对话顶部显示当前 Agent 的 Logo、名称和简介，Antigravity、Claude Agent、Codex、Pi 等后端一眼可辨，不再统一显示 DSH 问候语
- **原有底座完整保留**：普通 DSH 对话、开机页、关于大肥鱼、桌宠、网页端、Blender 工作台与右侧栏保持原有体验，并包含 v1.9.1 的 SSE 修复与 Altair / Aurora 影视级管线
- **真机验证**：arm64 Release 构建与签名核验通过；真机完成保留对话和文件的原地升级、Agent 检测与切换、Antigravity 品牌页面、DSH 原对话恢复及登录提示验证
- **1.9.5 修复与验证**：恢复 Sculta 3D、Blender Agent、Agent 浏览器等系统插件；修复 Blender 反引号异常、自定义 API 模型获取、编辑 Key 强制重填和外部 Agent 终端连接问题
- **账号说明**：外部 Agent 使用各自账号或 API Key；请先在对应 Agent 的设置页登录或配置 Key

<details>
<summary><b>更早的版本</b></summary>

| 版本 | 日期 | 主题 |
| --- | --- | --- |
| v1.9.1 | 12-17 | 网页端掉线修复、创作前必读指南、Altair / Aurora 影视级管线 |
| v1.8.2 | 12-16 | Blender 4.5.1 LTS 一键安装修复、对话框内嵌 3D 卡片、Sculta + Blender 协同、MP4 动画输出 |
| v1.8.1 | 12-16 | Blender 4.5 LTS 统一启动器、四视角质检、白模剪影与内置产品配方 |
| v1.6.35 | 12-15 | 引擎升级到 DSH 0.2.2-rc.5、多页面 Blender、材质工坊、全屏画幅 |
| v1.6.34 | 12-14 | 手机端 Blender 工作台：一键安装 Blender + glTF 依赖，自动挑选可用镜像 |
| v1.6.33 | 12-14 | 建模与长对话更新，Sculta 3D 稳定性修复 |
| v1.6.32 | 12-14 | 建模侧栏与长对话修复，横屏/窄屏视口与 WebGL 上下文恢复 |
| v1.6.31 | 12-13 | 集成 Sculta 3D 建模与实时可视化（Rust/WASM + three.js） |

</details>

---

## 核心能力

<table>
<tr><td width="130"><b>🧠 本机引擎</b></td><td>

本机 PRoot Ubuntu 24.04 引擎，免 Root、免 Termux；内置 DSH <code>0.2.2-rc.5</code> 与 Node.js 24，支持 <b>本机 / SSH / DSH Remote</b> 三种主机模式切换，支持应用内更新与原地升级保留数据

</td></tr>
<tr><td><b>💬 对话与协作</b></td><td>

多会话与工作区管理、文件读写、内置终端（xterm）、子智能体（Subagent）与智能体团队（Agent Teams）、持久化目标（Goals）、计划与周期自动化任务（Schedules）、语音输入（离线 Sherpa-ONNX ASR）、语音朗读与字幕；外部 Agent 后端支持 DSH、Claude Agent、Codex、Antigravity、Pi 及自定义 ACP

</td></tr>
<tr><td><b>🧊 3D 建模与渲染</b></td><td>

<b>Blender 4.5.1 LTS</b>（保留 4.0.2 回退）全屏工作台 + <b>Sculta 3D</b>（Rust/WASM）协同：多页面隔离、10 种基础体、变换/复制/删除、倒角/细分/镜像/阵列/实体化修改器、材质工坊、灯光、Cycles CPU + OpenImageDenoise + AgX 渲染、2×2 四视角质检、内置产品配方、MP4 动画、<b>Altair / Aurora 影视级成片管线</b>、对话框内嵌可旋转 3D GLB 卡片与横屏全屏展示

</td></tr>
<tr><td><b>🌐 自动化浏览器</b></td><td>

内置 <code>dsh-ego-browser</code> 与 <code>dsh-browserd</code>（<code>127.0.0.1:3099</code>）驱动本机 Chromium，通过 CDP 自动化操作网页，右侧栏实时画面回传 + 虚拟鼠标与手动接管

</td></tr>
<tr><td><b>📱 手机操控</b></td><td>

基于 Android 无障碍服务与悬浮控制条的本机操控能力：屏幕读取、点击/输入/滑动、不打扰模式、应用白名单与敏感页手动接管，支持自检与诊断

</td></tr>
<tr><td><b>🎭 酒馆与桌宠</b></td><td>

内置酒馆（导入角色卡、书架、舞台、群聊、备份）；内置像素与二次元桌宠（大肥鱼 / Deepy / 鲸娘），支持 App 外悬浮显示、气泡提醒与创意工坊

</td></tr>
<tr><td><b>🧩 生态与扩展</b></td><td>

插件市场、原生插件、MCP 服务器、内置技能（<code>dsh-go-guide</code> / <code>dsh-go-support</code>）、对话分享与交互式回放

</td></tr>
</table>

---

## 内置工具与系统插件全览

大肥鱼随包预装 6 个系统级插件，开箱即用，无需手动配置 MCP：

### 1. Blender Geometry Agent（`dsh-blender-agent-bridge`）
手机本地 **Blender 4.5.1 LTS**（Cycles CPU + OpenImageDenoise + AgX）建模与渲染桥接，支持右侧栏实时过程回放与全屏工作台：

| 工具名 | 功能说明 |
| --- | --- |
| `blender_agent_status` | 检查本机 Blender 4.5.1 / 4.0.2 就绪状态、GLB 快照与导出能力 |
| `blender_agent_step` | 执行单步建模操作（基础体、网格、变换、复制/删除、PBR/发光材质、灯光、修改器、场景质检 `scene.validate` 等），每步自动留可回放快照 |
| `blender_agent_sequence` | 按顺序批量执行 1–32 步建模操作，遇错即停并保留已完成帧 |
| `blender_agent_inspect` | 查看当前页面场景摘要或指定对象的尺寸、位置、材质与修改器 |
| `blender_agent_rod` | 逐步生长分段圆杆示例（自动含材质、灯光与 GLB 导出） |
| `blender_agent_recipe` | 内置产品配方（`desk-lamp` 香槟金属桌灯 / `glazed-cup` 青釉杯碟 / `speaker` 胡桃木音箱），自动开新页避免旧场景遮挡 |
| `blender_agent_render` | 后台 Cycles CPU 静帧渲染，支持单视角（`hero_3q`/`front`/`low_dramatic`/`side_profile`/`top_plan`）、`views:true` 2×2 四视角质检拼图、`clay:true` 白模剪影与 `wait:false` 后台提交 |
| `blender_agent_job` | 查询、等待或取回后台渲染任务结果（`status`/`wait`/`collect`/`list`） |
| `blender_agent_script` | 受控高级 `bpy` 脚本与成图/动画工具：支持 `bmesh`、`numpy` 程序化贴图、Nishita 物理天空、3D 云海、AgX 合成器与 `frame_start`/`frame_end`/`fps` MP4 动画输出（上限 128 KiB） |
| `blender_agent_import` | 导入工作区已有 3D 模型（`.glb/.gltf/.fbx/.obj/.stl/.ply/.dae/.usd/.abc`）到当前页继续精修 |
| `blender_agent_export` | 导出多格式 3D 文件（`glb`/`fbx`/`obj`/`stl`/`ply`），GLB 链接在对话框自动渲染为可旋转 3D 卡片 |

### 2. Sculta 3D（`dsh-sculta`）
基于 Rust/WASM + three.js 的精密参数化 CAD 与几何引擎，与 Blender 4.5 无缝协同：

| 工具名 | 功能说明 |
| --- | --- |
| `sculta_eval` | 执行参数化建模脚本（截面放样 `loft`、布尔运算、镜像 `mirror`、倒角 `bevel` 等），右侧栏实时可视化 |
| `sculta_inspect` | 几何体检：水密性（watertight）、非流形边、退化面、体积/表面积与 lint 检查 |
| `sculta_export` | 导出 OBJ / GLB / STL 等格式到工作区，可直接用 `blender_agent_import` 导入 Blender 4.5 精修与渲染 |
| `sculta_blender` | Sculta 模型的可选本机 Blender Cycles 快速渲染与 `.blend` 导出（优先使用 Blender 4.5.1） |

### 3. 影视级成片完整管线（Altair / Aurora 级）
除结构化工作台工具外，手机本地 PRoot 环境支持完整 CLI 工具链协同，适用于电影级概念图与多镜头带音效短片：
- **主体建模**：Sculta 精密放样水密机身 → 导出 OBJ/GLB；
- **体积云/极光与 HDR 环境**：`g++ -O3 -fopenmp` 编译 C++ 光线步进程序或 Python/NumPy 生成 4K–6K HDR 云海/极光背景与等距柱状环境反射贴图；
- **物理渲染**：`/usr/local/bin/blender -b`（Blender 4.5.1 LTS + Cycles CPU + OpenImageDenoise + AgX）透明底渲染主体与序列帧；
- **后期合成与音效**：Python + OpenCV（视差合成、保边降噪、辉光、调色）+ NumPy 合成音轨 + FFmpeg 封装 H.264/AAC MP4，配合 `read_image` 逐轮看试片修正。

### 4. 自动化浏览器（`dsh-ego-browser` + `dsh-browserd`）
- 本机 Chromium 守护进程（`127.0.0.1:3099`）与 CDP 自动化驱动；
- 支持网页导航、点击、输入、滚动、截图与 DOM 提取，右侧栏实时画面推流并支持用户随时鼠标接管。

### 5. 宿主工具与请求预算（`dsh-host-tools` + `turn-budget`）
- **`dsh-host-tools`**：启动前自动同步系统插件到 profile、应用引擎热补丁、拉起 `browserd` 与 Chromium 依赖；
- **`turn-budget`**：长对话上下文体积与图片卸载预算保护，防止超长会话触发 `INVALID_REQUEST`。

### 6. DSH 通用引擎工具与内置技能
- **文件与终端**：`read` / `write` / `edit` / `glob` / `grep` / `bash` / `read_image` / `present`；
- **联网与协作**：`web_search` / `web_fetch` / `subagent` / `subagent_fork` / `team_task_*` / `schedule_*` / `create_goal`；
- **内置技能**：`dsh-go-guide`（全功能中英使用指南与 `19-blender` 建模/影视管线）、`dsh-go-support`（本机诊断与排障）。

---

## 下载

| 文件 | 说明 |
| --- | --- |
| `dafeiyu-<版本>-arm64.apk` | 正式安装包，常规 Android arm64 手机选这个 |
| `SHA256SUMS` | 校验和 |
| `update.json` | 更新清单，供 App 内「设置 → 关于 → 检查更新」使用 |

下载 → 安装前请确认 `SHA256SUMS` 与 `update.json` 里的哈希一致。

## 技术栈

![Flutter](https://img.shields.io/badge/Flutter-02569B?style=flat-square&logo=flutter&logoColor=white)
![Dart](https://img.shields.io/badge/Dart-0175C2?style=flat-square&logo=dart&logoColor=white)
![Android](https://img.shields.io/badge/Android-3DDC84?style=flat-square&logo=android&logoColor=white)
![Kotlin](https://img.shields.io/badge/PRoot-7F52FF?style=flat-square&logo=linux&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Rust](https://img.shields.io/badge/Rust%2FWASM-000000?style=flat-square&logo=rust&logoColor=white)
![three.js](https://img.shields.io/badge/three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Blender](https://img.shields.io/badge/Blender%204.5-EA7600?style=flat-square&logo=blender&logoColor=white)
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
