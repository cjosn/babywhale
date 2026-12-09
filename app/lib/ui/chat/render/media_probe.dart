// 一次受限的 Content-Type 探测:地址没有扩展名、JSON 也没说它是什么时,问服务器。
//
// 只发 HEAD;HEAD 没给类型(或不让用)时再发一个 `Range: bytes=0-0` 的 GET,
// 并且只读响应头 —— 响应体立刻丢弃,不下载。只有 `image/*` 和 `video/*` 算
// 媒体,普通网页仍然是链接。不带任何凭据,不记任何日志。

import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import 'media_url.dart';

/// How long one probe may take.
const mediaProbeTimeout = Duration(seconds: 8);

/// Asks a server what an address is; each address is asked once.
class MediaUrlProbe {
  MediaUrlProbe({http.Client? client, this.timeout = mediaProbeTimeout}) : _client = client ?? http.Client();

  final http.Client _client;
  final Duration timeout;
  final _cache = <String, Future<MediaUrl?>>{};

  /// [url] as media when the server says `image/*` or `video/*`; null otherwise
  /// (a web page, an error, a timeout, another scheme).
  Future<MediaUrl?> probe(String url) {
    final address = url.trim();
    final asked = _cache[address];
    if (asked != null) return asked;
    final future = _ask(address).timeout(timeout, onTimeout: () => null);
    _cache[address] = future;
    while (_cache.length > 128) {
      _cache.remove(_cache.keys.first);
    }
    return future;
  }

  Future<MediaUrl?> _ask(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null || uri.host.isEmpty) return null;
    final scheme = uri.scheme.toLowerCase();
    if (scheme != 'http' && scheme != 'https') return null;
    try {
      final head = await _client.send(http.Request('HEAD', uri));
      _discard(head);
      // A declared type settles it, media or not; a missing one does not.
      if (head.statusCode < 400 && (head.headers['content-type']?.trim().isNotEmpty ?? false)) {
        return _mediaOf(url, head);
      }
    } catch (_) {
      // No HEAD (method not allowed, connection refused…): ask with a ranged GET.
    }
    try {
      final request = http.Request('GET', uri)..headers['range'] = 'bytes=0-0';
      final response = await _client.send(request);
      _discard(response);
      return _mediaOf(url, response);
    } catch (_) {
      return null;
    }
  }

  /// Headers only: cancel the body immediately so a server that ignores
  /// `Range` can never make this probe download the whole file.
  void _discard(http.StreamedResponse response) {
    final subscription = response.stream.listen(
      (_) {},
      onError: (Object _) {},
      onDone: () {},
      cancelOnError: true,
    );
    unawaited(subscription.cancel());
  }

  MediaUrl? _mediaOf(String url, http.StreamedResponse response) {
    if (response.statusCode >= 400) return null;
    final kind = mediaKindOfMime(response.headers['content-type']);
    if (kind == null) return null;
    final path = Uri.tryParse(url)?.path ?? '';
    final name = path.split('/').where((part) => part.isNotEmpty).lastOrNull ?? '';
    return MediaUrl(url: url, kind: kind, name: name);
  }

  void dispose() => _client.close();
}

final mediaUrlProbeProvider = Provider<MediaUrlProbe>((ref) {
  final probe = MediaUrlProbe();
  ref.onDispose(probe.dispose);
  return probe;
});
