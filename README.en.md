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
- Preinstalled system plugins: `dsh-purge`, `turn-budget`, `GPT助手`, `ego-browser`, `dsh-browserd`

## GPT Assistant

`GPT助手` is enabled by default for GPT-6.1 Sol. It composes the GPT operating contract, a CSGL sub-mode and the dsh-purge operator layer only when the model route's `provider` is `gpt`; national models keep the standard or dsh-purge mode. The preset remains visible, but no manual selection is required.

## dsh-purge startup preapply

The complete `dsh-purge 1.1.71` source is shipped unchanged. Before `exec dsh web`, the app runs `dsh-host-tools`, which calls the package's own `ALL_PATCHES/applyPatches`, applies runtime compatibility fixes, and reads every status back through the original `core.patchStatus()`.

Results are written to `~/.dsh/dsh-purge/preapply.json` and `preapply.log`. Pending rows must reach zero; non-desktop skipped rows are covered by compatibility patches, while genuinely inapplicable rows remain conditional. Details are in [docs/dsh-purge-pending-skipped.md](docs/dsh-purge-pending-skipped.md).

## Local Chromium browser

The built-in `dsh-ego-browser` system plugin (`ego_*` structured tools) drives the local Chromium: it ships `runtime/ego-linux`, controls the browser over CDP, and provides a right-sidebar watch panel with live frames and mouse takeover.

Chromium comes from the built-in `dsh-browserd` (`127.0.0.1:3099`): `dsh-host-tools` starts that sidecar idempotently before every engine launch, and `ego-browser`'s `chromePath` points at its ARM64 Chromium. If Chromium is absent, `dsh-browserd/install.sh` prepares it on demand. Limits and troubleshooting are in [docs/ego-browser.md](docs/ego-browser.md).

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
