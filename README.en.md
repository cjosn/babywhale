# Dafeiyu

Dafeiyu is a DeepSeek Harness client for Android. It puts an on-device engine, chats, workspaces, plugins and remote hosts in one app: run DSH on the phone, or connect to DSH on a computer.

## Download

- Latest: <https://github.com/cjosn/babywhale/releases/latest>
- Update manifest: <https://github.com/cjosn/babywhale/releases/latest/download/update.json>
- Most phones use the `arm64` build.

The APK SHA-256 is in the same release's `SHA256SUMS` and `update.json`.

## Features

- On-device PRoot engine, no root and no Termux
- Chats, workspaces, files, terminal, scheduled tasks and subagents
- Local / SSH / remote host switching
- Native UI and Web UI
- Plugin market, native plugins, MCP and skills
- Voice input, read-aloud, captions and pets
- In-app update check and APK install
- Preinstalled system plugins: `dsh-purge`, `turn-budget`, `GPT助手`

## GPT Assistant

`GPT助手` is a built-in agent preset for GPT-6.1 Sol. It composes the GPT operating contract, a CSGL sub-mode and the dsh-purge operator layer. National models keep using the standard or dsh-purge mode.

In a new chat:

1. Model: `GPT 6.1 Sol`
2. Agent preset: `GPT助手`
3. Send the task

## Cloud browser

The built-in `cloud_browser` tool reads rendered pages with `open`, operates forms with `act`, saves `screenshot`/`pdf`, and reports configuration with `status`.

It uses a Browserless-compatible endpoint. Set `BROWSERLESS_TOKEN` for interaction; without a token, `open` can fall back to a text reader. The schema, configuration and residual limits are in [docs/cloud-browser.md](docs/cloud-browser.md).

## Build

Flutter, JDK 17, Android SDK 36 and Node.js 24 are required.

```bash
cd app
flutter pub get
flutter build apk --release --flavor arm64 --target-platform android-arm64
```

The APK is written to `app/build/app/outputs/flutter-apk/app-arm64-release.apk`.

## Origin

Dafeiyu is maintained by cjosn and is a fork of YG's DSH Go.

## License

The code is AGPL-3.0; `sdk/` and `examples/` are MIT. Third-party components and assets are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [ASSETS.md](ASSETS.md).
