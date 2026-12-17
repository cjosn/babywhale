# Dafeiyu

Dafeiyu is a DeepSeek Harness client for Android. It puts an on-device engine, multi-Agent chats, workspaces, plugins, creative tools and remote hosts in one app: run DSH and external agents on the phone, or connect to agents on a computer.

## Download

- Latest release: <https://github.com/cjosn/babywhale/releases/latest>
- Update manifest: <https://github.com/cjosn/babywhale/releases/latest/download/update.json>
- Changelog: [docs/changelog.md](docs/changelog.md)
- Most phones use the `dafeiyu-<version>-arm64.apk` build.

The APK SHA-256 is included in the same release's `SHA256SUMS` and `update.json`.

## Latest: v1.9.5 — multi-Agent support and system-plugin restoration

- Choose **DSH, Claude Agent, Codex, Antigravity or Pi** in the host sheet.
- ACP additionally supports **OpenCode, Gemini CLI, Qwen Code and custom command-line agents**.
- Dedicated external-Agent chats, saved sessions, background execution, reconnect-and-reattach, capability views and structured handoff packages.
- Optional standalone Agent Host deployment on a computer over SSH.
- New-chat empty states now show the selected agent's **logo, name and description**, making the active backend immediately visible.
- The original DSH chat, splash screen, About page, pets, Web mode, Blender workbench and sidebar remain intact.

External backends require their own accounts or API keys. Backend detection and selection do not imply that an agent is already authenticated.

### v1.9.5 fixes and verification

- Restored Sculta 3D, Blender Agent, Agent Browser and the other bundled system plugins.
- Fixed the Blender prompt's backtick exception, custom-API model discovery, forced API-key retyping on edit and external-Agent terminal connections.
- Raised phone Agent concurrency to 8 by default, selectable up to 16; existing explicit choices are preserved.
- Verified the restored sidebar on a real phone; opened a working bash terminal from a Codex chat.


## Core features

- On-device PRoot Ubuntu 24.04 engine, no root and no Termux
- Multi-Agent backends and DSH subagents/Agent Teams
- Chats, workspaces, files, terminal, scheduled tasks and goals
- Local / SSH / DSH Remote host switching
- Native UI and Web UI
- Plugin market, native plugins, MCP and built-in skills
- Voice input, read-aloud, captions, tavern and pets
- In-app update checks and signed APK installation
- Blender 4.5.1 LTS + Sculta 3D + the Altair / Aurora cinematic pipeline
- Local Chromium automation with a live sidebar and manual takeover

## External Agent backends

The Agent engine picker provides DSH and external backends in one place. External agents retain their own models, permission modes, capabilities and account configuration; DSH remains available as a separate backend rather than being replaced.

Available integrations include native Claude Agent and Codex adapters, plus ACP agents such as Antigravity, Pi, OpenCode, Gemini CLI and Qwen Code. Custom ACP commands can be registered as additional agents. The optional Agent Host allows a computer to keep agent sessions running while the phone reconnects.

## Creative and system plugins

- `dsh-blender-agent-bridge`: Blender 4.5.1 modeling, Cycles CPU/OIDN/AgX rendering, GLB previews and MP4 output
- `dsh-sculta`: parametric CAD, loft, inspection and model export
- `dsh-ego-browser` + `dsh-browserd`: local Chromium/CDP automation
- `dsh-host-tools` + `turn-budget`: system-plugin synchronization, runtime fixes and long-conversation budget protection
- Built-in `dsh-go-guide` and `dsh-go-support` skills

## Build

Flutter, JDK 17, Android SDK 36 and Node.js 24 are required.

```bash
cd app
flutter pub get
flutter build apk --release --flavor arm64 --target-platform android-arm64
```

The APK is written to `app/build/app/outputs/flutter-apk/app-arm64-release.apk`.

## Origin and license

Dafeiyu is maintained by [cjosn](https://github.com/cjosn) and is a fork of YG's DSH Go.

The code is AGPL-3.0; `sdk/` and `examples/` are MIT. Third-party components and assets are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [ASSETS.md](ASSETS.md).
