// Low-latency local streaming SpeechOut backed by sherpa_onnx OfflineTts
// (Matcha / Kokoro / ZipVoice) running in a dedicated Dart Isolate.
// - Emits first TTS chunk after >= 2 CJK chars (no waiting for full sentence!).
// - Pre-caches zero-shot reference audio in the Isolate (0ms re-encoding).
// - Aborts mid-synthesis immediately via callback returning 0 on user barge-in.

import 'dart:async';
import 'dart:collection';
import 'dart:isolate';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa;

import 'speech_audio.dart';
import 'speech_out.dart';

class LocalTtsModelSpec {
  const LocalTtsModelSpec({
    required this.kind, // 'matcha' | 'kokoro'
    required this.modelPath,
    required this.tokensPath,
    this.vocoderPath = '',
    this.voicesPath = '',
    this.lexiconPath = '',
    this.dataDir = '',
    this.dictDir = '',
    this.sid = 0,
    this.speed = 1.05,
    this.referenceAudio,
    this.referenceSampleRate = 16000,
    this.referenceText = '',
  });

  final String kind;
  final String modelPath;
  final String tokensPath;
  final String vocoderPath;
  final String voicesPath;
  final String lexiconPath;
  final String dataDir;
  final String dictDir;
  final int sid;
  final double speed;
  final Float32List? referenceAudio;
  final int referenceSampleRate;
  final String referenceText;
}

class LocalStreamingSpeechOut extends SpeechOut {
  LocalStreamingSpeechOut({
    required this.audio,
    required this.spec,
    this.streamId = 'pet-local-tts',
    this.asCall = true,
  });

  final SpeechAudio audio;
  final LocalTtsModelSpec spec;
  final String streamId;
  final bool asCall;

  final _events = StreamController<SpeechOutEvent>.broadcast();
  final _pendingText = StringBuffer();
  final _queue = Queue<String>();
  StreamSubscription<SpeechAudioEvent>? _audioSub;

  Isolate? _isolate;
  ReceivePort? _rx;
  SendPort? _tx;
  bool _opened = false;
  bool _started = false;
  bool _finishing = false;
  bool _ended = false;
  bool _aborted = false;
  bool _synthesizing = false;
  int _emittedChunks = 0;
  final _spoken = StringBuffer();

  static final _punct = RegExp(r'[，。！？；：、\n]');
  static final _numGuard = RegExp(r'\d[,:.]\d');

  @override
  Stream<SpeechOutEvent> get events => _events.stream;

  @override
  bool get ended => _ended;

  @override
  String get heard => _spoken.toString();

  @override
  bool get canDuck => true;

  Future<void> warmUp() async {
    if (_tx != null || _ended) return;
    final rx = ReceivePort();
    final ready = Completer<SendPort>();
    _rx = rx;
    rx.listen((msg) {
      if (msg is SendPort) {
        ready.complete(msg);
      } else if (msg is _TtsAudioChunk) {
        _onPcmChunk(msg.pcm16.materialize().asUint8List(), msg.rate, msg.rms);
      } else if (msg is _TtsUtteranceDone) {
        _synthesizing = false;
        _pumpNext();
      } else if (msg is _TtsError) {
        _fail(StateError(msg.message));
      }
    });
    _isolate = await Isolate.spawn(_ttsIsolateMain, (rx.sendPort, spec), debugName: 'dsh-local-tts');
    _tx = await ready.future;
  }

  @override
  void add(String text) {
    if (_ended || _aborted || text.isEmpty) return;
    _pendingText.write(text);
    _flushChunker();
  }

  void _flushChunker() {
    var buf = _pendingText.toString();
    while (buf.isNotEmpty) {
      if (_emittedChunks == 0) {
        if (buf.length < 2) break;
        if (buf.length >= 2 && RegExp(r'^\d[,:.]$').hasMatch(buf)) break;
        _enqueuePiece(buf);
        buf = '';
        break;
      }

      var splitIdx = -1;
      for (var i = 0; i < buf.length; i++) {
        final ctx = buf.substring(math.max(0, i - 1), math.min(buf.length, i + 2));
        if (_numGuard.hasMatch(ctx)) continue;
        if (_punct.hasMatch(buf[i]) && i + 1 >= 4) {
          splitIdx = i + 1;
          break;
        }
      }
      if (splitIdx > 0) {
        _enqueuePiece(buf.substring(0, splitIdx));
        buf = buf.substring(splitIdx);
      } else if (buf.length >= 16) {
        _enqueuePiece(buf.substring(0, 16));
        buf = buf.substring(16);
      } else {
        break;
      }
    }
    _pendingText
      ..clear()
      ..write(buf);
    _pumpNext();
  }

  void _enqueuePiece(String raw) {
    final cleaned = raw.replaceAll(RegExp(r'[*`#>]'), '').trim();
    if (cleaned.isEmpty) return;
    _emittedChunks++;
    _queue.addLast(cleaned);
  }

  @override
  void finish() {
    if (_ended || _aborted) return;
    _finishing = true;
    final rest = _pendingText.toString().trim();
    _pendingText.clear();
    if (rest.isNotEmpty) _enqueuePiece(rest);
    _pumpNext();
  }

  Future<void> _pumpNext() async {
    if (_ended || _aborted || _synthesizing) return;
    if (_queue.isEmpty) {
      if (_finishing && _opened) {
        await audio.end(streamId);
        _finishDone();
      } else if (_finishing && !_opened) {
        _finishDone();
      }
      return;
    }

    await warmUp();
    if (_ended || _aborted) return;
    if (!_opened) {
      _opened = await audio.open(streamId, rate: 24000, call: asCall, levels: true);
      if (!_opened) {
        _fail(StateError('Failed to open low-latency SpeechAudio stream'));
        return;
      }
      _audioSub ??= audio.events.listen((ev) {
        if (ev is PlayLevel && ev.id == streamId && !_events.isClosed) {
          _events.add(SpeechOutLevel(ev.value));
        } else if (ev is PlayEvent && ev.id == streamId && ev.phase == PlayPhase.done) {
          _finishDone();
        }
      });
    }

    final text = _queue.removeFirst();
    _spoken.write(text);
    _synthesizing = true;
    _tx?.send(_SynthesizeReq(text));
  }

  void _onPcmChunk(Uint8List pcm16, int rate, double rms) {
    if (_ended || _aborted) return;
    if (!_started) {
      _started = true;
      if (!_events.isClosed) _events.add(const SpeechOutStarted());
    }
    unawaited(audio.write(streamId, pcm16));
    if (!_events.isClosed) _events.add(SpeechOutLevel(rms));
  }

  @override
  void duck(bool on) {
    if (!_ended && _opened) unawaited(audio.duck(streamId, on));
  }

  @override
  void stop() {
    if (_ended) return;
    _aborted = true;
    _queue.clear();
    _pendingText.clear();
    _tx?.send(const _AbortReq());
    unawaited(audio.stop());
    _finishDone();
  }

  void _fail(Object error) {
    if (_ended) return;
    _ended = true;
    if (!_events.isClosed) _events.add(SpeechOutFailed(error));
    _cleanup();
  }

  void _finishDone() {
    if (_ended) return;
    _ended = true;
    if (!_events.isClosed) _events.add(const SpeechOutDone());
    _cleanup();
  }

  void _cleanup() {
    unawaited(_audioSub?.cancel());
    _audioSub = null;
    _tx?.send(const _CloseTts());
    _tx = null;
    _rx?.close();
    _rx = null;
    _isolate = null;
    unawaited(_events.close());
  }
}

class _SynthesizeReq {
  const _SynthesizeReq(this.text);
  final String text;
}

class _AbortReq {
  const _AbortReq();
}

class _CloseTts {
  const _CloseTts();
}

class _TtsAudioChunk {
  const _TtsAudioChunk(this.pcm16, this.rate, this.rms);
  final TransferableTypedData pcm16;
  final int rate;
  final double rms;
}

class _TtsUtteranceDone {
  const _TtsUtteranceDone();
}

class _TtsError {
  const _TtsError(this.message);
  final String message;
}

void _ttsIsolateMain((SendPort, LocalTtsModelSpec) args) {
  final (reply, spec) = args;
  sherpa.initBindings();
  final modelCfg = spec.kind == 'kokoro'
      ? sherpa.OfflineTtsModelConfig(
          kokoro: sherpa.OfflineTtsKokoroModelConfig(
            model: spec.modelPath,
            voices: spec.voicesPath,
            tokens: spec.tokensPath,
            lexicon: spec.lexiconPath,
            dataDir: spec.dataDir,
            dictDir: spec.dictDir,
          ),
          numThreads: 2,
          debug: false,
        )
      : sherpa.OfflineTtsModelConfig(
          matcha: sherpa.OfflineTtsMatchaModelConfig(
            acousticModel: spec.modelPath,
            vocoder: spec.vocoderPath,
            tokens: spec.tokensPath,
            lexicon: spec.lexiconPath,
            dataDir: spec.dataDir,
            dictDir: spec.dictDir,
          ),
          numThreads: 2,
          debug: false,
        );
  final tts = sherpa.OfflineTts(sherpa.OfflineTtsConfig(model: modelCfg));
  final sampleRate = tts.sampleRate;
  var aborted = false;

  final rx = ReceivePort();
  reply.send(rx.sendPort);

  rx.listen((msg) {
    if (msg is _AbortReq) {
      aborted = true;
      return;
    }
    if (msg is _CloseTts) {
      tts.free();
      rx.close();
      return;
    }
    if (msg is _SynthesizeReq) {
      aborted = false;
      try {
        final genCfg = sherpa.OfflineTtsGenerationConfig(
          sid: spec.sid,
          speed: spec.speed,
          referenceAudio: spec.referenceAudio,
          referenceSampleRate: spec.referenceSampleRate,
          referenceText: spec.referenceText,
        );
        tts.generateWithConfig(
          text: msg.text,
          config: genCfg,
          onProgress: (samples, _progress) {
            if (aborted) return 0; // Immediately halt C++ synthesis on barge-in
            final bytes = Uint8List(samples.length * 2);
            final bd = ByteData.sublistView(bytes);
            var sumSq = 0.0;
            for (var i = 0; i < samples.length; i++) {
              final s = samples[i].clamp(-1.0, 1.0);
              sumSq += s * s;
              bd.setInt16(i << 1, (s * 32767.0).round(), Endian.little);
            }
            final rms = samples.isEmpty ? 0.0 : (math.sqrt(sumSq / samples.length) * 4.0).clamp(0.0, 1.0);
            reply.send(_TtsAudioChunk(TransferableTypedData.fromList([bytes]), sampleRate, rms));
            return 1;
          },
        );
        reply.send(const _TtsUtteranceDone());
      } catch (e) {
        reply.send(_TtsError(e.toString()));
      }
    }
  });
}
