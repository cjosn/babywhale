// 图片 / 视频地址的识别。模型常把媒体地址直接写进回复(`https://…/a.png`、
// `data:image/png;base64,…`、Markdown 图片语法、工具结果的 JSON 字符串),
// 这些地址画成卡片;认不出的地址一律保持原样 —— 链接还是链接,文字还是文字,
// 不去猜(`保持未知 URL 不误渲染`)。
//
// 没有扩展名的地址(`https://…/files/abc123`)看 JSON 字段与 MIME 类型
// ([scanMediaJson] / [scanMediaFieldsInText]);两者都说不清的 http(s) 地址交给
// [MediaUrlProbe] 做一次受限的 Content-Type 探测。

import 'dart:convert';

/// What a media address shows.
enum MediaUrlKind { image, video }

/// One address that is known to be a picture or a video.
class MediaUrl {
  const MediaUrl({required this.url, required this.kind, required this.name});

  /// The address as written (without the `<…>` of an angle autolink).
  final String url;
  final MediaUrlKind kind;

  /// The file name to show; empty for a `data:` payload.
  final String name;

  bool get isVideo => kind == MediaUrlKind.video;
  bool get isImage => kind == MediaUrlKind.image;
}

/// Endings a picture is recognised by.
const imageExtensions = {
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'bmp',
  'avif',
  'svg',
  'ico',
  'tif',
  'tiff',
  'heic',
};

/// Endings a video is recognised by.
const videoExtensions = {'mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi', 'ogv', '3gp', 'mpeg', 'mpg'};

String _extensionOf(String path) {
  final name = _baseName(path).toLowerCase();
  final dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.substring(dot + 1);
}

String _baseName(String path) {
  final trimmed = path.trim();
  final cut = trimmed.lastIndexOf(RegExp(r'[/\\]'));
  return cut < 0 ? trimmed : trimmed.substring(cut + 1);
}

/// [raw] as a media address, or null when it is not one.
///
/// * `http(s)://…/name.ext` — a picture or a video by its ending;
/// * `data:image/…` / `data:video/…` — by its MIME type;
/// * a path ending in a video extension (`out/demo.mp4`): a file the code just
///   wrote. A bare path that ends in a picture extension is left alone — the
///   Markdown image syntax already draws those, and a file name mentioned in
///   prose should stay prose.
///
/// Anything else (another scheme, no ending, an unknown ending) is not media.
MediaUrl? mediaUrlOf(String raw) {
  var target = raw.trim();
  if (target.length > 1 && target.startsWith('<') && target.endsWith('>')) {
    target = target.substring(1, target.length - 1).trim();
  }
  if (target.isEmpty || target.contains(RegExp(r'\s'))) return null;
  final lower = target.toLowerCase();
  if (lower.startsWith('data:')) {
    final mime = lower.substring(5).split(RegExp(r'[;,]')).first;
    final kind = mime.startsWith('image/')
        ? MediaUrlKind.image
        : mime.startsWith('video/')
        ? MediaUrlKind.video
        : null;
    return kind == null ? null : MediaUrl(url: target, kind: kind, name: '');
  }
  final web = lower.startsWith('http://') || lower.startsWith('https://');
  final uri = Uri.tryParse(target);
  if (uri == null) return null;
  // Another scheme (`file:`, `blob:`, `javascript:`…) is never claimed here.
  if (!web && uri.hasScheme) return null;
  final path = web ? uri.path : target.split(RegExp(r'[?#]')).first;
  final extension = _extensionOf(path);
  final kind = imageExtensions.contains(extension)
      ? MediaUrlKind.image
      : videoExtensions.contains(extension)
      ? MediaUrlKind.video
      : null;
  if (kind == null) return null;
  if (!web && kind == MediaUrlKind.image) return null;
  final name = _baseName(path);
  return MediaUrl(url: target, kind: kind, name: name);
}

final _exts = '(?:${[...imageExtensions, ...videoExtensions].join('|')})';
final _videoExts = '(?:${videoExtensions.join('|')})';
final _urlChars = r'[^\s<>"`()\[\]]';
final _angleChars = r'[^<>\s]';
// A path the code wrote: no colon, so the tail of a web address (`//host/a.mp4`)
// is never taken for one.
final _pathChars = r'[^\s<>"`()\[\]:]';

/// A media address: a web address or a `data:` payload with a known ending /
/// MIME type, `<…>` included, or a path ending in a video extension. The ending
/// must be the end of the path (a `?query` or `#fragment` may follow), so
/// `…/a.mp4.html` and `…/a.mp4/` stay ordinary links.
final _address =
    '(?:'
    '<(?:https?://$_angleChars*\\.$_exts(?:[?#]$_angleChars*)?|data:(?:image|video)/$_angleChars*)>'
    '|(?:https?://$_urlChars*\\.$_exts(?:[?#]$_urlChars*)?|data:(?:image|video)/$_urlChars*)'
    '|$_pathChars+\\.$_videoExts'
    ')';

/// Every media address in plain text or JSON (a tool result's text).
final mediaUrlScanPattern = RegExp(
  r'(?<![A-Za-z0-9@._~+/-:])' '$_address' r'(?![A-Za-z0-9._~/-])',
  caseSensitive: false,
);

/// The same addresses inside Markdown, except the ones Markdown syntax already
/// owns: an image / link destination (`](`, `](<`), a reference definition
/// (`]: `) and an HTML attribute. The renderer lifts a pattern's matches out of
/// the source before parsing, so claiming one of those would replace the
/// destination with a placeholder — `![clip](out/demo.mp4)` must reach the
/// image builder with its real address.
final mediaUrlPattern = RegExp(
  r'(?<![A-Za-z0-9@._~+/-:])(?<!\]\()(?<!\]\(<)(?<!\]: )(?<![\x22\x27])' '$_address' r'(?![A-Za-z0-9._~/-])',
  caseSensitive: false,
);

/// Every media address in [text] (a reply, a Markdown body, a tool result's
/// JSON), in the order they appear, each once.
List<MediaUrl> mediaUrlsIn(String text) {
  if (text.isEmpty) return const [];
  final out = <MediaUrl>[];
  final seen = <String>{};
  for (final match in mediaUrlScanPattern.allMatches(text)) {
    final media = mediaUrlOf(match[0]!);
    if (media != null && seen.add(media.url)) out.add(media);
  }
  return List.unmodifiable(out);
}

// -----------------------------------------------------------------------------
// Addresses a JSON result names as media
//
// A generated picture or video often comes back as an address with no ending
// (`https://…/files/abc123`): the kind cannot be read off the text. Two things
// decide it here — the field the address sits in, and the MIME type next to it —
// and what neither settles is left for a Content-Type probe ([MediaUrlProbe]).

/// Object keys whose string value is an address of the thing a tool made.
const mediaFieldKeys = {
  'url',
  'image_url',
  'video_url',
  'output_url',
  'download_url',
  'signed_url',
  'file_url',
  'media_url',
  'image',
  'video',
  'src',
};

/// Keys next to an address that say what it is.
const _mimeKeys = {'mime', 'mime_type', 'mimeType', 'content_type', 'contentType', 'type', 'format'};

/// `image/png` → [MediaUrlKind.image]; `video/mp4; codecs=…` → video; anything
/// else (a web page, a PDF, nothing) → null.
MediaUrlKind? mediaKindOfMime(String? mime) {
  if (mime == null) return null;
  final type = mime.split(RegExp(r'[;,]')).first.trim().toLowerCase();
  if (type.startsWith('image/')) return MediaUrlKind.image;
  if (type.startsWith('video/')) return MediaUrlKind.video;
  return null;
}

/// What a JSON walk found: media that is already known, and web addresses whose
/// kind only the server can tell.
class MediaUrlScan {
  const MediaUrlScan({this.media = const [], this.probes = const []});

  final List<MediaUrl> media;

  /// `http(s)` addresses that sit in a media field and carry no ending and no
  /// MIME type; each one is worth one Content-Type probe.
  final List<String> probes;

  bool get isEmpty => media.isEmpty && probes.isEmpty;
}

/// The address [url] as media when its own text or [mime] settles it; a probe
/// candidate when it is an `http(s)` address nothing says more about; null
/// otherwise (another scheme, or a field that is not an address at all).
({MediaUrl? media, String? probe}) _classifyField(String url, String? mime) {
  final known = mediaUrlOf(url);
  if (known != null) return (media: known, probe: null);
  final lower = url.trim().toLowerCase();
  if (!lower.startsWith('http://') && !lower.startsWith('https://')) return (media: null, probe: null);
  final declared = mime == null || mime.trim().isEmpty ? null : mime;
  final kind = mediaKindOfMime(declared);
  if (kind == null) {
    // A declared type that is not media settles it too: no request is worth it.
    return (media: null, probe: declared == null ? url.trim() : null);
  }
  final path = Uri.tryParse(url.trim())?.path ?? '';
  final name = _baseName(path);
  return (media: MediaUrl(url: url.trim(), kind: kind, name: name), probe: null);
}

/// The MIME type [object] declares for itself, when it has one. A value without
/// a `/` (`"type": "video"`, `"format": "url"`) says nothing about the bytes.
String? _mimeOf(Map<Object?, Object?> object) {
  for (final key in _mimeKeys) {
    final value = object[key];
    if (value is String && value.contains('/') && value.trim().isNotEmpty) return value;
  }
  return null;
}

/// Every media address in [json], walking objects and arrays (an OpenAI
/// `{"data":[{"url":"…"}]}` included). An address under a [mediaFieldKeys] key
/// is taken; anything else is walked through, never claimed.
MediaUrlScan scanMediaJson(Object? json) {
  final media = <MediaUrl>[];
  final probes = <String>[];
  final seenMedia = <String>{};
  final seenProbes = <String>{};

  void take(String url, String? mime) {
    final found = _classifyField(url, mime);
    if (found.media case final mediaUrl?) {
      if (seenMedia.add(mediaUrl.url)) media.add(mediaUrl);
    } else if (found.probe case final probe?) {
      if (seenProbes.add(probe)) probes.add(probe);
    }
  }

  void walk(Object? node) {
    if (node is Map) {
      final mime = _mimeOf(node);
      for (final entry in node.entries) {
        final key = entry.key;
        final value = entry.value;
        if (key is String && mediaFieldKeys.contains(key.toLowerCase()) && value is String) {
          take(value, mime);
          continue;
        }
        walk(value);
      }
      return;
    }
    if (node is List) {
      for (final item in node) {
        walk(item);
      }
    }
  }

  walk(json);
  return MediaUrlScan(media: List.unmodifiable(media), probes: List.unmodifiable(probes));
}

final _fieldPattern = RegExp(
  '"(${mediaFieldKeys.join('|')})"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"',
  caseSensitive: false,
);

/// The media fields a text names as JSON (`"video_url": "https://…/abc"`, with
/// or without the enclosing object): a reply that pastes a result, a tool's raw
/// output. The whole text is also tried as JSON first, which also reads nested
/// objects and arrays.
MediaUrlScan scanMediaFieldsInText(String text, {int limit = 8}) {
  if (text.isEmpty) return const MediaUrlScan();
  final trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      final decoded = jsonDecode(trimmed);
      final scan = scanMediaJson(decoded);
      return scan.media.length + scan.probes.length > limit
          ? MediaUrlScan(
              media: scan.media.take(limit).toList(growable: false),
              probes: scan.probes.take((limit - scan.media.length).clamp(0, limit)).toList(growable: false),
            )
          : scan;
    } on FormatException {
      // Not one JSON document: fall through to the field-by-field reading.
    }
  }
  final media = <MediaUrl>[];
  final probes = <String>[];
  final seen = <String>{};
  for (final match in _fieldPattern.allMatches(text)) {
    if (media.length + probes.length >= limit) break;
    final raw = match.group(2)!.replaceAllMapped(RegExp(r'\\(.)'), (m) => m.group(1)!);
    final found = _classifyField(raw, null);
    if (found.media case final mediaUrl?) {
      if (seen.add(mediaUrl.url)) media.add(mediaUrl);
    } else if (found.probe case final probe?) {
      if (seen.add(probe)) probes.add(probe);
    }
  }
  return MediaUrlScan(media: List.unmodifiable(media), probes: List.unmodifiable(probes));
}
