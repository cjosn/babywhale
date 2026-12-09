// 图片 / 视频地址的卡片。
//
// 图片交给 [MarkdownImage](网页、`data:`、工作区文件它都读得动);视频给一张
// 16:9 的播放卡:轻点才把文件取到本机 —— 工作区文件走 [ArtifactFiles],`http(s)`
// 流式下载进缓存目录,`data:` 直接解码 —— 再交给原生播放器([MediaVideoChannel])。
// 滚动列表从不为了画一张卡去下载视频。

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

import '../../../l10n/l10n.dart';
import '../../../media/video.dart';
import '../../../state/artifact_files.dart';
import '../../../state/artifacts.dart';
import '../../../state/sessions_state.dart';
import '../../theme/app_icons.dart';
import '../../theme/theme.dart';
import 'markdown_image.dart';
import 'media_probe.dart';
import 'media_url.dart';

/// Largest video a card fetches from a web address before the person plays it.
const maxMediaUrlVideoBytes = 200 * 1024 * 1024;

/// A picture or a video a reply / a tool result named by its address.
class MediaUrlCard extends StatelessWidget {
  const MediaUrlCard({super.key, required this.url});

  final MediaUrl url;

  @override
  Widget build(BuildContext context) =>
      url.isVideo ? MediaVideoCard(url: url) : MarkdownImage(url: url.url);
}

/// An address whose kind only the server knows (`https://…/files/abc123`):
/// probed once for its Content-Type. A picture or a video becomes a card; a web
/// page stays what it was — the link already in the text — and draws nothing
/// here.
class ProbedMediaUrlCard extends ConsumerStatefulWidget {
  const ProbedMediaUrlCard({super.key, required this.url});

  final String url;

  @override
  ConsumerState<ProbedMediaUrlCard> createState() => _ProbedMediaUrlCardState();
}

class _ProbedMediaUrlCardState extends ConsumerState<ProbedMediaUrlCard> {
  MediaUrl? _media;
  Future<MediaUrl?>? _future;

  @override
  void initState() {
    super.initState();
    _probe();
  }

  @override
  void didUpdateWidget(ProbedMediaUrlCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.url != widget.url) {
      _media = null;
      _probe();
    }
  }

  void _probe() {
    final future = _future = ref.read(mediaUrlProbeProvider).probe(widget.url);
    future.then((media) {
      if (mounted && identical(_future, future)) setState(() => _media = media);
    });
  }

  @override
  Widget build(BuildContext context) {
    final media = _media;
    if (media == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: MediaUrlCard(url: media),
    );
  }
}

/// A video's card: its shape and a play badge, nothing downloaded yet.
class MediaVideoCard extends StatelessWidget {
  const MediaVideoCard({super.key, required this.url});

  final MediaUrl url;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final dsh = DshColors.of(context);
    final name = url.name.isEmpty ? l10n.mediaKindVideo : url.name;
    return Semantics(
      button: true,
      label: name,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => MediaVideoPage(url: url)),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: maxMarkdownImageHeight),
          child: AspectRatio(
            aspectRatio: 16 / 9,
            child: DecoratedBox(
              position: DecorationPosition.foreground,
              decoration: ShapeDecoration(
                shape: RoundedSuperellipseBorder(
                  borderRadius: AppShape.radiusMd,
                  side: BorderSide(color: dsh.codeWellBorder, width: 0.5),
                ),
              ),
              child: Squircle.clip(
                radius: AppShape.md,
                child: ColoredBox(
                  color: dsh.codeWellHeader,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      Center(
                        child: DecoratedBox(
                          decoration: const BoxDecoration(color: Colors.black54, shape: BoxShape.circle),
                          child: Padding(
                            padding: const EdgeInsets.all(10),
                            child: Icon(AppIcons.play, size: 28, color: Colors.white),
                          ),
                        ),
                      ),
                      Positioned(
                        left: 8,
                        right: 8,
                        bottom: 8,
                        child: Text(
                          name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.labelSmall?.copyWith(color: dsh.textTertiary),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The player for one addressed video: fetch it to this phone, then play it.
class MediaVideoPage extends ConsumerStatefulWidget {
  const MediaVideoPage({super.key, required this.url});

  final MediaUrl url;

  @override
  ConsumerState<MediaVideoPage> createState() => _MediaVideoPageState();
}

class _MediaVideoPageState extends ConsumerState<MediaVideoPage> with WidgetsBindingObserver {
  final _client = http.Client();
  MediaVideoHandle? _handle;
  MediaVideoState? _state;
  File? _file;
  Object? _error;
  Timer? _poller;
  double? _progress;
  double? _seeking;
  bool _loading = true;
  bool _polling = false;
  bool _commanding = false;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_load());
  }

  @override
  void dispose() {
    ++_generation;
    _poller?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    _client.close();
    unawaited(_close(_handle));
    super.dispose();
  }

  Future<void> _close(MediaVideoHandle? handle) async {
    if (handle == null) return;
    try {
      await ref.read(mediaVideoChannelProvider).close(handle.texture);
    } catch (_) {
      /* Already released by Android. */
    }
  }

  /// The video as a file on this phone.
  Future<File> _resolve() async {
    final url = widget.url.url;
    final lower = url.toLowerCase();
    if (lower.startsWith('data:')) {
      final bytes = UriData.parse(url).contentAsBytes();
      if (bytes.length > maxMediaUrlVideoBytes) throw const ArtifactError('workspace-file/too-large');
      final file = await _cacheFile(url, extension: _extensionOf(url));
      await file.writeAsBytes(bytes, flush: true);
      return file;
    }
    if (lower.startsWith('http://') || lower.startsWith('https://')) {
      return _download(Uri.parse(url));
    }
    final sessionId = MarkdownImageScope.maybeOf(context)?.sessionId ?? ref.read(currentSessionProvider);
    if (sessionId == null) throw const ArtifactError('offline');
    final files = ref.read(artifactFilesProvider);
    // A relative path stays relative on a remote Host without a known working
    // directory: the Host resolves it against the session's own.
    final path = workspaceImagePath(url, local: files.isLocal);
    return files.materialize(
      sessionId,
      Artifact(path: path, origin: ArtifactOrigin.linked, turn: 0),
      onProgress: (value) {
        if (mounted) setState(() => _progress = value);
      },
      maxBytes: maxMediaUrlVideoBytes,
    );
  }

  Future<File> _cacheFile(String key, {required String extension}) async {
    final root = await getTemporaryDirectory();
    final dir = Directory('${root.path}/media-url');
    await dir.create(recursive: true);
    final name = sha1.convert(utf8.encode(key)).toString();
    return File('${dir.path}/$name${extension.isEmpty ? '' : '.$extension'}');
  }

  Future<File> _download(Uri uri) async {
    final file = await _cacheFile(uri.toString(), extension: _extensionOf(uri.path));
    if (file.existsSync() && await file.length() > 0) return file;
    final response = await _client.send(http.Request('GET', uri));
    if (response.statusCode != 200) throw HttpException('HTTP ${response.statusCode}', uri: uri);
    final part = File('${file.path}.part');
    final sink = part.openWrite();
    var received = 0;
    try {
      await for (final chunk in response.stream) {
        received += chunk.length;
        if (received > maxMediaUrlVideoBytes) throw const ArtifactError('workspace-file/too-large');
        sink.add(chunk);
        if (mounted) {
          final total = response.contentLength;
          setState(() => _progress = total == null || total <= 0 ? null : received / total);
        }
      }
    } finally {
      await sink.close();
    }
    part.renameSync(file.path);
    return file;
  }

  Future<void> _load() async {
    final generation = ++_generation;
    _poller?.cancel();
    final previous = _handle;
    setState(() {
      _handle = null;
      _state = null;
      _error = null;
      _loading = true;
      _progress = null;
    });
    await _close(previous);
    if (!mounted || generation != _generation) return;
    try {
      final file = _file ?? await _resolve();
      if (!mounted || generation != _generation) return;
      _file = file;
      final handle = await ref.read(mediaVideoChannelProvider).open(file.path);
      if (!mounted || generation != _generation) {
        await _close(handle);
        return;
      }
      setState(() {
        _handle = handle;
        _state = MediaVideoState(positionMs: 0, durationMs: handle.durationMs, playing: false);
        _loading = false;
      });
      if (WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) {
        await ref.read(mediaVideoChannelProvider).play(handle.texture);
      }
      if (!mounted || generation != _generation) return;
      await _poll();
      if (!mounted || generation != _generation || !identical(_handle, handle)) return;
      if (WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) _startPolling();
    } catch (error) {
      if (mounted && generation == _generation) _fail(error);
    }
  }

  void _fail(Object error) {
    _poller?.cancel();
    final handle = _handle;
    setState(() {
      _error = error;
      _loading = false;
      _handle = null;
    });
    unawaited(_close(handle));
  }

  void _startPolling() {
    _poller?.cancel();
    _poller = Timer.periodic(const Duration(milliseconds: 400), (_) => unawaited(_poll()));
  }

  Future<void> _poll() async {
    final handle = _handle;
    if (handle == null || _polling) return;
    _polling = true;
    try {
      final state = await ref.read(mediaVideoChannelProvider).state(handle.texture);
      if (mounted && identical(_handle, handle)) setState(() => _state = state);
    } catch (error) {
      if (mounted && identical(_handle, handle)) _fail(error);
    } finally {
      _polling = false;
    }
  }

  Future<void> _command(Future<void> Function(int texture) command) async {
    final handle = _handle;
    if (handle == null || _commanding) return;
    setState(() => _commanding = true);
    try {
      await command(handle.texture);
      await _poll();
    } catch (error) {
      if (mounted && identical(_handle, handle)) _fail(error);
    } finally {
      if (mounted) setState(() => _commanding = false);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) {
      _poller?.cancel();
      final handle = _handle;
      if (handle != null) {
        unawaited(ref.read(mediaVideoChannelProvider).pause(handle.texture).catchError((Object _) {}));
        final previous = _state;
        if (previous != null) {
          setState(
            () => _state = MediaVideoState(positionMs: previous.positionMs, durationMs: previous.durationMs, playing: false),
          );
        }
      }
    } else if (_handle != null) {
      unawaited(_poll());
      _startPolling();
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final handle = _handle;
    final state = _state;
    final duration = (state?.durationMs ?? 0).clamp(0, 1 << 53).toDouble();
    final position = (_seeking ?? state?.positionMs.toDouble() ?? 0).clamp(0.0, duration);
    final title = widget.url.name.isEmpty ? l10n.mediaKindVideo : widget.url.name;
    return Theme(
      data: Theme.of(context).copyWith(brightness: Brightness.dark, colorScheme: const ColorScheme.dark()),
      child: Scaffold(
        backgroundColor: Colors.black,
        appBar: AppBar(
          backgroundColor: Colors.black,
          foregroundColor: Colors.white,
          title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
        ),
        body: SafeArea(
          child: Column(
            children: [
              Expanded(
                child: Center(
                  child: _loading
                      ? Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            CircularProgressIndicator(value: _progress),
                            const SizedBox(height: 16),
                            Text(l10n.mediaVideoLoading),
                          ],
                        )
                      : _error != null
                      ? Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                _file == null ? artifactErrorText(_error!) : l10n.mediaVideoCannotPlay,
                                textAlign: TextAlign.center,
                              ),
                              const SizedBox(height: 16),
                              FilledButton(onPressed: _load, child: Text(l10n.commonRetry)),
                            ],
                          ),
                        )
                      : handle == null
                      ? const SizedBox.shrink()
                      : AspectRatio(aspectRatio: handle.aspectRatio, child: Texture(textureId: handle.texture)),
                ),
              ),
              if (handle != null && state != null)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Row(
                    children: [
                      IconButton(
                        tooltip: state.playing ? l10n.mediaVideoPause : l10n.mediaVideoPlay,
                        onPressed: _commanding
                            ? null
                            : () => _command((texture) async {
                                final video = ref.read(mediaVideoChannelProvider);
                                if (state.playing) {
                                  await video.pause(texture);
                                } else {
                                  if (state.positionMs >= state.durationMs) await video.seek(texture, 0);
                                  await video.play(texture);
                                }
                              }),
                        icon: Icon(state.playing ? AppIcons.mediaPause : AppIcons.mediaPlay),
                      ),
                      Text(mediaVideoTime(position.toInt())),
                      Expanded(
                        child: Slider(
                          value: position,
                          max: duration > 0 ? duration : 1,
                          onChanged: _commanding ? null : (value) => setState(() => _seeking = value),
                          onChangeEnd: (value) {
                            setState(() => _seeking = null);
                            unawaited(
                              _command((texture) => ref.read(mediaVideoChannelProvider).seek(texture, value.toInt())),
                            );
                          },
                        ),
                      ),
                      Text(mediaVideoTime(duration.toInt())),
                    ],
                  ),
                ),
              const SizedBox(height: 12),
            ],
          ),
        ),
      ),
    );
  }
}

String _extensionOf(String path) {
  final cut = path.lastIndexOf(RegExp(r'[/?#]'));
  final name = (cut < 0 ? path : path.substring(cut + 1)).toLowerCase();
  final dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.substring(dot + 1);
}
