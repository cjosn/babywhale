// Media addresses a JSON result names without an ending: what the field name or
// a MIME type beside it settles, and what only a Content-Type probe can settle.

import 'dart:async';
import 'dart:convert';

import 'package:dsh_app/ui/chat/render/media_probe.dart';
import 'package:dsh_app/ui/chat/render/media_url.dart';
import 'package:dsh_app/ui/chat/render/media_url_card.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'support/harness.dart';

void main() {
  group('mediaKindOfMime', () {
    test('only image/* and video/* are media', () {
      expect(mediaKindOfMime('image/png'), MediaUrlKind.image);
      expect(mediaKindOfMime('VIDEO/MP4'), MediaUrlKind.video);
      expect(mediaKindOfMime('video/mp4; codecs="avc1"'), MediaUrlKind.video);
      expect(mediaKindOfMime('text/html; charset=utf-8'), isNull);
      expect(mediaKindOfMime('application/pdf'), isNull);
      expect(mediaKindOfMime(''), isNull);
      expect(mediaKindOfMime(null), isNull);
    });
  });

  group('scanMediaJson', () {
    test('an OpenAI images result: data:[{url}]', () {
      final scan = scanMediaJson(jsonDecode('{"created":1,"data":[{"url":"https://cdn.example.com/abc123"}]}'));
      expect(scan.media, isEmpty);
      expect(scan.probes, ['https://cdn.example.com/abc123']);
    });

    test('an OpenAI videos result: nested objects', () {
      final scan = scanMediaJson(
        jsonDecode('''
        {"data":[{"id":"v1","content":[{"type":"video","video_url":{"url":"https://cdn.example.com/v/1"}}]}]}
        '''),
      );
      // A nested object under `video_url` is walked, and its `url` is a media field.
      expect(scan.probes, ['https://cdn.example.com/v/1']);
    });

    test('an address the text already settles needs no probe', () {
      final scan = scanMediaJson(jsonDecode('{"data":[{"url":"https://cdn.example.com/a.png"}]}'));
      expect([for (final m in scan.media) m.url], ['https://cdn.example.com/a.png']);
      expect(scan.probes, isEmpty);
    });

    test('a MIME type beside the address settles it', () {
      final image = scanMediaJson(jsonDecode('{"output_url":"https://cdn.example.com/x","content_type":"image/webp"}'));
      expect(image.media.single.kind, MediaUrlKind.image);
      expect(image.probes, isEmpty);

      final video = scanMediaJson(jsonDecode('{"url":"https://cdn.example.com/x","mime":"video/mp4"}'));
      expect(video.media.single.kind, MediaUrlKind.video);

      // A declared non-media type is not a card and not a probe.
      final page = scanMediaJson(jsonDecode('{"url":"https://example.com/x","content_type":"text/html"}'));
      expect(page.media, isEmpty);
      expect(page.probes, isEmpty);
    });

    test('only media fields are taken', () {
      final scan = scanMediaJson(
        jsonDecode('{"page_url":"https://example.com/docs","homepage":"https://example.com","note":"see out/demo.mp4"}'),
      );
      expect(scan.isEmpty, isTrue);
    });

    test('every field name the tools use', () {
      for (final key in ['url', 'image_url', 'video_url', 'output_url', 'download_url', 'signed_url']) {
        final scan = scanMediaJson(jsonDecode('{"$key":"https://cdn.example.com/abc"}'));
        expect(scan.probes, ['https://cdn.example.com/abc'], reason: key);
      }
    });

    test('the same address is listed once', () {
      final scan = scanMediaJson(
        jsonDecode('{"data":[{"url":"https://cdn.example.com/a"},{"url":"https://cdn.example.com/a"}]}'),
      );
      expect(scan.probes, ['https://cdn.example.com/a']);
    });

    test('another scheme is never a card or a probe', () {
      final scan = scanMediaJson(jsonDecode('{"url":"file:///root/workspace/a.mp4","src":"javascript:alert(1)"}'));
      expect(scan.isEmpty, isTrue);
    });
  });

  group('scanMediaFieldsInText', () {
    test('a whole JSON document', () {
      final scan = scanMediaFieldsInText('{"data":[{"url":"https://cdn.example.com/abc"}]}');
      expect(scan.probes, ['https://cdn.example.com/abc']);
    });

    test('a field pasted into prose', () {
      final scan = scanMediaFieldsInText('生成好了：{"video_url": "https://cdn.example.com/v/1"} ，看看');
      expect(scan.probes, ['https://cdn.example.com/v/1']);
    });

    test('a tool result that is not JSON at all', () {
      expect(scanMediaFieldsInText('done, see https://example.com/docs').isEmpty, isTrue);
      expect(scanMediaFieldsInText('').isEmpty, isTrue);
    });

    test('the list is capped', () {
      final entries = [for (var i = 0; i < 20; i++) '{"url":"https://cdn.example.com/$i"}'].join(',');
      final scan = scanMediaFieldsInText('{"data":[$entries]}', limit: 4);
      expect(scan.probes.length, 4);
    });

    test('a bare "type" says nothing about the bytes', () {
      final scan = scanMediaJson(jsonDecode('{"type":"video","url":"https://cdn.example.com/abc"}'));
      expect(scan.probes, ['https://cdn.example.com/abc']);
    });
  });

  group('MediaUrlProbe', () {
    MediaUrlProbe probeReturning(
      Map<String, String> headTypes, {
      Map<String, String> getTypes = const {},
      int headStatus = 200,
    }) {
      final client = MockClient.streaming((request, body) async {
        final isHead = request.method == 'HEAD';
        if (isHead && headStatus >= 400) return http.StreamedResponse(const Stream.empty(), headStatus);
        final type = isHead ? headTypes[request.url.toString()] : getTypes[request.url.toString()];
        return http.StreamedResponse(
          const Stream.empty(),
          200,
          headers: type == null ? const {} : {'content-type': type},
        );
      });
      return MediaUrlProbe(client: client);
    }

    test('a HEAD that says image/* is a picture', () async {
      final probe = probeReturning({'https://cdn.example.com/a': 'image/png'});
      final media = await probe.probe('https://cdn.example.com/a');
      expect(media?.kind, MediaUrlKind.image);
      expect(media?.name, 'a');
    });

    test('a web page stays a link', () async {
      final probe = probeReturning({'https://example.com/docs': 'text/html; charset=utf-8'});
      expect(await probe.probe('https://example.com/docs'), isNull);
    });

    test('no Content-Type on HEAD falls back to one ranged GET', () async {
      final probe = probeReturning(
        const {},
        getTypes: {'https://cdn.example.com/v': 'video/mp4'},
      );
      expect((await probe.probe('https://cdn.example.com/v'))?.kind, MediaUrlKind.video);
    });

    test('a refused HEAD falls back to one ranged GET', () async {
      final probe = probeReturning(
        const {},
        getTypes: {'https://cdn.example.com/a': 'image/jpeg'},
        headStatus: 405,
      );
      expect((await probe.probe('https://cdn.example.com/a'))?.kind, MediaUrlKind.image);
    });

    test('an error status is not media', () async {
      final probe = probeReturning(const {}, getTypes: const {}, headStatus: 404);
      expect(await probe.probe('https://cdn.example.com/missing'), isNull);
    });

    test('another scheme is not asked at all', () async {
      final probe = probeReturning(const {});
      expect(await probe.probe('file:///root/workspace/a.mp4'), isNull);
      expect(await probe.probe('javascript:alert(1)'), isNull);
    });

    test('each address is asked once', () async {
      var asks = 0;
      final probe = MediaUrlProbe(
        client: MockClient.streaming((request, body) async {
          asks++;
          return http.StreamedResponse(const Stream.empty(), 200, headers: const {'content-type': 'image/png'});
        }),
      );
      await probe.probe('https://cdn.example.com/a');
      await probe.probe('https://cdn.example.com/a');
      expect(asks, 1);
    });

    test('the response body is cancelled after its headers', () async {
      var cancelled = false;
      final body = StreamController<List<int>>()..onCancel = () => cancelled = true;
      final probe = MediaUrlProbe(
        client: MockClient.streaming((request, _) async =>
          http.StreamedResponse(body.stream, 200, headers: const {'content-type': 'video/mp4'})),
      );
      expect((await probe.probe('https://cdn.example.com/v'))?.kind, MediaUrlKind.video);
      await pumpEventQueue();
      expect(cancelled, isTrue, reason: 'a server ignoring Range must not stream the whole file');
      await body.close();
    });

    test('a request carries no credentials', () async {
      final seen = <http.BaseRequest>[];
      final probe = MediaUrlProbe(
        client: MockClient.streaming((request, body) async {
          seen.add(request);
          return http.StreamedResponse(const Stream.empty(), 200, headers: const {'content-type': 'image/png'});
        }),
      );
      await probe.probe('https://cdn.example.com/a');
      final headers = seen.single.headers.keys.map((key) => key.toLowerCase()).toSet();
      expect(headers.intersection({'authorization', 'cookie', 'x-api-key', 'api-key'}), isEmpty);
    });
  });

  group('a probed address in the chat', () {
    Future<void> card(WidgetTester tester, String contentType) async {
      final probe = MediaUrlProbe(
        client: MockClient.streaming(
          (request, body) async =>
              http.StreamedResponse(const Stream.empty(), 200, headers: {'content-type': contentType}),
        ),
      );
      final overrides = <Override>[mediaUrlProbeProvider.overrideWithValue(probe)];
      await tester.pumpWidget(
        testApp(
          const Scaffold(body: ProbedMediaUrlCard(url: 'https://cdn.example.com/abc')),
          overrides: overrides,
        ),
      );
      await tester.pump();
      await tester.pump();
    }

    testWidgets('a video becomes a card', (tester) async {
      await card(tester, 'video/mp4');
      expect(find.byType(MediaVideoCard), findsOneWidget);
    });

    testWidgets('a web page draws nothing', (tester) async {
      await card(tester, 'text/html');
      expect(find.byType(MediaUrlCard), findsNothing);
      expect(find.byType(MediaVideoCard), findsNothing);
    });
  });
}
