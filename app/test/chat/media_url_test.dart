// Media addresses in a reply or a tool result: what is drawn as a card, and
// what must stay an ordinary link or plain text.

import 'package:dsh_app/state/chat_state.dart';
import 'package:dsh_app/state/connection_state.dart';
import 'package:dsh_app/state/sessions_state.dart';
import 'package:dsh_app/ui/chat/render/markdown_body.dart';
import 'package:dsh_app/ui/chat/render/markdown_image.dart';
import 'package:dsh_app/ui/chat/render/media_url.dart';
import 'package:dsh_app/ui/chat/render/media_url_card.dart';
import 'package:dsh_app/ui/chat/tool_view.dart';
import 'package:dsh_client/dsh_client.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';

import 'support/harness.dart';
import 'support/sample_chat.dart';

void main() {
  group('mediaUrlOf', () {
    test('a web picture by its ending', () {
      for (final url in [
        'https://example.com/a.png',
        'http://example.com/deep/path/photo.JPEG',
        'https://example.com/a.gif?v=2#frag',
        'https://example.com/a.webp?token=abc',
      ]) {
        final media = mediaUrlOf(url);
        expect(media, isNotNull, reason: url);
        expect(media!.kind, MediaUrlKind.image, reason: url);
      }
      expect(mediaUrlOf('https://example.com/a.png')!.name, 'a.png');
    });

    test('a web video by its ending', () {
      for (final url in [
        'https://example.com/a.mp4',
        'https://example.com/out/demo.webm?sig=1',
        'http://example.com/a.MOV',
      ]) {
        expect(mediaUrlOf(url)?.kind, MediaUrlKind.video, reason: url);
      }
      expect(mediaUrlOf('https://example.com/out/demo.mp4')!.name, 'demo.mp4');
    });

    test('data URLs by their MIME type', () {
      expect(mediaUrlOf('data:image/png;base64,iVBORw0KGgo=')?.kind, MediaUrlKind.image);
      expect(mediaUrlOf('data:video/mp4;base64,AAAA')?.kind, MediaUrlKind.video);
      expect(mediaUrlOf('data:image/png;base64,iVBORw0KGgo=')!.name, '');
      // Not media: nothing to draw, and nothing to guess.
      expect(mediaUrlOf('data:text/plain;base64,aGk='), isNull);
      expect(mediaUrlOf('data:application/pdf;base64,JVBERi0='), isNull);
    });

    test('a path ending in a video extension', () {
      expect(mediaUrlOf('out/demo.mp4')?.kind, MediaUrlKind.video);
      expect(mediaUrlOf('/root/workspace/out/demo.mkv')?.kind, MediaUrlKind.video);
      // Pictures are left to the Markdown image syntax; prose stays prose.
      expect(mediaUrlOf('generated/cat.png'), isNull);
    });

    test('unknown addresses are not media', () {
      for (final url in [
        'https://example.com',
        'https://example.com/download?id=42',
        'https://example.com/a.mp4.html',
        'https://example.com/a.mp4/',
        'https://example.com/a.mp4x',
        'javascript:alert(1)',
        'file:///root/workspace/a.mp4',
        'blob:https://example.com/1234',
        'notes.md',
        '',
        '   ',
        'https://example.com/a b.mp4',
      ]) {
        expect(mediaUrlOf(url), isNull, reason: url);
      }
    });

    test('angle brackets are dropped', () {
      expect(mediaUrlOf('<https://example.com/a.png>')?.url, 'https://example.com/a.png');
    });
  });

  group('mediaUrlsIn', () {
    test('finds addresses in a reply, in order, each once', () {
      final found = mediaUrlsIn('cover https://example.com/a.png and https://example.com/b.mp4 and a.png');
      expect([for (final m in found) m.url], ['https://example.com/a.png', 'https://example.com/b.mp4']);
      expect(found.map((m) => m.kind), [MediaUrlKind.image, MediaUrlKind.video]);
    });

    test('reads a tool result JSON', () {
      const json =
          '{"ok":true,"video":"https://cdn.example.com/out/clip.mp4","poster":"https://cdn.example.com/out/clip.jpg"}';
      expect([for (final m in mediaUrlsIn(json)) m.url], [
        'https://cdn.example.com/out/clip.mp4',
        'https://cdn.example.com/out/clip.jpg',
      ]);
    });

    test('leaves everything it does not know alone', () {
      expect(mediaUrlsIn('see https://example.com/docs and https://example.com/a.mp4.html'), isEmpty);
      expect(mediaUrlsIn('no addresses here'), isEmpty);
      expect(mediaUrlsIn(''), isEmpty);
    });

    test('an address followed by text keeps the address', () {
      expect([for (final m in mediaUrlsIn('done https://example.com/a.mp4, watch it')) m.url], [
        'https://example.com/a.mp4',
      ]);
    });
  });

  group('mediaUrlPattern leaves Markdown syntax alone', () {
    test('an image or link destination is not claimed', () {
      expect(mediaUrlPattern.hasMatch('![clip](out/demo.mp4)'), isFalse);
      expect(mediaUrlPattern.hasMatch('[clip](https://example.com/a.mp4)'), isFalse);
      expect(mediaUrlPattern.hasMatch('[clip](<https://example.com/a.mp4>)'), isFalse);
      expect(mediaUrlPattern.hasMatch('[id]: https://example.com/a.mp4'), isFalse);
      expect(mediaUrlPattern.hasMatch('<img src="https://example.com/a.png">'), isFalse);
    });

    test('a bare address is claimed', () {
      expect(mediaUrlPattern.hasMatch('see https://example.com/a.mp4'), isTrue);
      expect(mediaUrlPattern.hasMatch('see <https://example.com/a.png>'), isTrue);
      expect(mediaUrlPattern.hasMatch('see out/demo.mp4'), isTrue);
    });

    test('the plain-text scan still reads JSON and destinations', () {
      expect(mediaUrlScanPattern.hasMatch('{"video":"https://example.com/a.mp4"}'), isTrue);
      expect(mediaUrlScanPattern.hasMatch('![clip](out/demo.mp4)'), isTrue);
    });
  });

  group('a reply draws the cards', () {
    List<Override> overrides() => [
      activeConnectionProvider.overrideWithValue(AsyncData<HostConnection?>(fakeConnection)),
      currentSessionProvider.overrideWith(() => FixedSession('s1')),
      sessionsProvider.overrideWith(FakeSessions.new),
      chatProvider.overrideWith2((id) => FakeChatController(id, const ChatState(loading: false))),
    ];

    Future<void> reply(WidgetTester tester, String text) async {
      await tester.pumpWidget(
        testApp(Scaffold(body: MarkdownBody(text: text, selectable: false)), overrides: overrides()),
      );
      await tester.pump();
    }

    testWidgets('a bare video URL', (tester) async {
      await reply(tester, 'video: https://example.com/out/demo.mp4');
      expect(find.byType(MediaUrlCard), findsOneWidget);
      expect(find.byType(MediaVideoCard), findsOneWidget);
    });

    testWidgets('a video named by the Markdown image syntax', (tester) async {
      await reply(tester, '![clip](out/demo.mp4)');
      expect(find.byType(MediaVideoCard), findsOneWidget);
      expect(find.byType(MarkdownImage), findsNothing);
    });

    testWidgets('a bare picture URL', (tester) async {
      await reply(tester, 'picture: https://example.com/a.png');
      expect(find.byType(MarkdownImage), findsOneWidget);
    });

    testWidgets('an unknown URL stays an ordinary link', (tester) async {
      await reply(tester, 'docs https://example.com/docs and https://example.com/a.mp4.html');
      expect(find.byType(MediaUrlCard), findsNothing);
      expect(find.byType(MediaVideoCard), findsNothing);
      expect(find.byType(MarkdownImage), findsNothing);
    });
  });

  group('a tool result', () {
    test('names the media addresses of a result', () {
      final view = ToolView.of(
        tool('t1', 'bash', {'command': 'ffmpeg'}, result: '{"video":"https://cdn.example.com/clip.mp4"}'),
      );
      expect([for (final m in view.mediaUrls) m.url], ['https://cdn.example.com/clip.mp4']);
    });

    test('says nothing while the call has not succeeded', () {
      final view = ToolView.of(
        tool(
          't2',
          'bash',
          {'command': 'ffmpeg'},
          status: ToolStatus.running,
          result: 'https://cdn.example.com/clip.mp4',
        ),
      );
      expect(view.mediaUrls, isEmpty);
    });
  });
}
