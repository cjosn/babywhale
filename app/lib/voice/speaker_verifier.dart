// Parallel non-blocking speaker verification (<= 30 ms per check) for dsh-Go.
// Runs sherpa_onnx SpeakerEmbeddingExtractor inside a dedicated Isolate so it
// never blocks StreamingAsr or the UI thread, sharing the single ORT 1.27.0 binary.

import 'dart:async';
import 'dart:collection';
import 'dart:io';
import 'dart:isolate';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa;

enum SpeakerDecision { owner, nonOwner, uncertain, unenrolled }

class SpeakerVerdict {
  const SpeakerVerdict({
    required this.turnId,
    required this.decision,
    required this.score,
    required this.rawCos,
    required this.inferTimeMs,
    required this.isOverlapped,
    this.embedding,
  });

  final int turnId;
  final SpeakerDecision decision;
  final double score;
  final double rawCos;
  final double inferTimeMs;
  final bool isOverlapped;
  final Float32List? embedding;
}

class VoiceprintProfileData {
  const VoiceprintProfileData({
    required this.userId,
    required this.rootCentroid,
    required this.prototypes,
    this.adaptiveCentroid,
    this.enrollMean = 0.12,
    this.enrollStd = 0.14,
  });

  final String userId;
  final Float32List rootCentroid;
  final List<Float32List> prototypes; // close, far, soft
  final Float32List? adaptiveCentroid;
  final double enrollMean;
  final double enrollStd;
}

/// Non-blocking parallel speaker verifier backed by a long-lived Isolate.
class SpeakerVerifier {
  SpeakerVerifier({this.rejectThreshold = 0.32, this.acceptThreshold = 0.68});

  final double rejectThreshold;
  final double acceptThreshold;

  Isolate? _isolate;
  ReceivePort? _rx;
  SendPort? _tx;
  final _verdicts = StreamController<SpeakerVerdict>.broadcast();
  final _pendingOps = Queue<Completer<Object?>>();
  bool _disposed = false;

  Stream<SpeakerVerdict> get verdicts => _verdicts.stream;
  bool get ready => _tx != null && !_disposed;

  Future<void> start({required String modelPath, VoiceprintProfileData? profile}) async {
    if (_disposed) throw StateError('SpeakerVerifier disposed');
    if (_tx != null) return;

    final file = File(modelPath);
    if (!await file.exists() || await file.length() == 0) {
      throw FileSystemException('Speaker model missing or empty', modelPath);
    }

    final rx = ReceivePort();
    final readyPort = Completer<SendPort>();
    _rx = rx;
    rx.listen((msg) {
      if (msg is SendPort) {
        readyPort.complete(msg);
      } else if (msg is SpeakerVerdict) {
        if (!_verdicts.isClosed) _verdicts.add(msg);
        if (_pendingOps.isNotEmpty) _pendingOps.removeFirst().complete(msg);
      } else if (msg is _OpReply) {
        if (_pendingOps.isNotEmpty) _pendingOps.removeFirst().complete(msg.value);
      } else if (msg is _OpError) {
        if (_pendingOps.isNotEmpty) _pendingOps.removeFirst().completeError(StateError(msg.message));
      }
    });

    _isolate = await Isolate.spawn(
      _svIsolateMain,
      (rx.sendPort, modelPath, rejectThreshold, acceptThreshold, profile),
      debugName: 'dsh-speaker-verifier',
    );
    _tx = await readyPort.future;
  }

  void beginTurn(int turnId) {
    _tx?.send(_BeginTurn(turnId));
  }

  /// Feeds 16 kHz mono PCM16LE without awaiting inference.
  void pushPcm16(int turnId, Uint8List pcm16le) {
    final tx = _tx;
    if (tx == null || _disposed) return;
    tx.send(_PushPcm(turnId, TransferableTypedData.fromList([pcm16le])));
  }

  /// Triggers a <=30ms snapshot check in the background Isolate.
  Future<SpeakerVerdict> verifySnapshot(int turnId, {bool overlapSuspected = false, int windowMs = 1200}) {
    final tx = _tx;
    if (tx == null || _disposed) {
      return Future.value(SpeakerVerdict(
        turnId: turnId,
        decision: SpeakerDecision.unenrolled,
        score: 0,
        rawCos: 0,
        inferTimeMs: 0,
        isOverlapped: overlapSuspected,
      ));
    }
    final c = Completer<Object?>();
    _pendingOps.addLast(c);
    tx.send(_VerifySnapshot(turnId, overlapSuspected, windowMs));
    return c.future.then((v) => v as SpeakerVerdict);
  }

  /// Extracts a normalized speaker embedding from a 16 kHz PCM16 enrollment clip.
  Future<Float32List> extractEnrollmentEmbedding(Uint8List pcm16le) {
    final tx = _tx;
    if (tx == null || _disposed) return Future.error(StateError('SpeakerVerifier not started'));
    final c = Completer<Object?>();
    _pendingOps.addLast(c);
    tx.send(_EnrollExtract(TransferableTypedData.fromList([pcm16le])));
    return c.future.then((v) => v as Float32List);
  }

  void updateProfile(VoiceprintProfileData profile) {
    _tx?.send(_UpdateProfile(profile));
  }

  Future<void> dispose() async {
    if (_disposed) return;
    _disposed = true;
    _tx?.send(const _Shutdown());
    _tx = null;
    _isolate?.kill(priority: Isolate.immediate);
    _isolate = null;
    _rx?.close();
    _rx = null;
    while (_pendingOps.isNotEmpty) {
      _pendingOps.removeFirst().completeError(StateError('SpeakerVerifier disposed'));
    }
    await _verdicts.close();
  }
}

class _BeginTurn {
  const _BeginTurn(this.turnId);
  final int turnId;
}

class _PushPcm {
  const _PushPcm(this.turnId, this.pcm);
  final int turnId;
  final TransferableTypedData pcm;
}

class _VerifySnapshot {
  const _VerifySnapshot(this.turnId, this.overlapSuspected, this.windowMs);
  final int turnId;
  final bool overlapSuspected;
  final int windowMs;
}

class _EnrollExtract {
  const _EnrollExtract(this.pcm);
  final TransferableTypedData pcm;
}

class _UpdateProfile {
  const _UpdateProfile(this.profile);
  final VoiceprintProfileData profile;
}

class _Shutdown {
  const _Shutdown();
}

class _OpReply {
  const _OpReply(this.value);
  final Object? value;
}

class _OpError {
  const _OpError(this.message);
  final String message;
}

void _svIsolateMain((SendPort, String, double, double, VoiceprintProfileData?) args) {
  final (reply, modelPath, thReject, thAccept, initialProfile) = args;
  sherpa.initBindings();
  final extractor = sherpa.SpeakerEmbeddingExtractor(
    config: sherpa.SpeakerEmbeddingExtractorConfig(model: modelPath, numThreads: 2, debug: false, provider: 'cpu'),
  );
  var profile = initialProfile;
  final ring = <Float32List>[];
  const maxRingSamples = 32000; // 2.0s @ 16kHz
  var bufferedSamples = 0;
  var activeTurn = 0;

  final rx = ReceivePort();
  reply.send(rx.sendPort);

  Float32List pcm16ToF32(Uint8List bytes) {
    final bd = ByteData.sublistView(bytes);
    final n = bytes.lengthInBytes >> 1;
    final out = Float32List(n);
    for (var i = 0; i < n; i++) {
      out[i] = bd.getInt16(i << 1, Endian.little) / 32768.0;
    }
    return out;
  }

  Float32List l2Norm(Float32List v) {
    var sum = 0.0;
    for (var i = 0; i < v.length; i++) {
      sum += v[i] * v[i];
    }
    final denom = math.sqrt(sum);
    if (denom < 1e-12) return v;
    final out = Float32List(v.length);
    for (var i = 0; i < v.length; i++) {
      out[i] = v[i] / denom;
    }
    return out;
  }

  double cosine(Float32List a, Float32List b) {
    if (a.length != b.length || a.isEmpty) return 0;
    var dot = 0.0;
    var na = 0.0;
    var nb = 0.0;
    for (var i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    final d = math.sqrt(na) * math.sqrt(nb);
    return d > 1e-12 ? dot / d : 0.0;
  }

  Float32List gatherRecent(int maxSamples) {
    final total = math.min(bufferedSamples, maxSamples);
    final out = Float32List(total);
    var skip = bufferedSamples - total;
    var pos = 0;
    for (final chunk in ring) {
      if (skip >= chunk.length) {
        skip -= chunk.length;
        continue;
      }
      final start = skip;
      skip = 0;
      final copyLen = math.min(chunk.length - start, total - pos);
      out.setRange(pos, pos + copyLen, chunk, start);
      pos += copyLen;
      if (pos >= total) break;
    }
    return out;
  }

  Float32List computeSegEmbedding(Float32List samples) {
    final stream = extractor.createStream();
    try {
      stream.acceptWaveform(samples: samples, sampleRate: 16000);
      stream.inputFinished();
      return l2Norm(extractor.compute(stream));
    } finally {
      stream.free();
    }
  }

  rx.listen((msg) {
    if (msg is _Shutdown) {
      extractor.free();
      rx.close();
      return;
    }
    if (msg is _UpdateProfile) {
      profile = msg.profile;
      return;
    }
    if (msg is _BeginTurn) {
      activeTurn = msg.turnId;
      ring.clear();
      bufferedSamples = 0;
      return;
    }
    if (msg is _PushPcm) {
      if (msg.turnId != activeTurn) return;
      final f32 = pcm16ToF32(msg.pcm.materialize().asUint8List());
      ring.add(f32);
      bufferedSamples += f32.length;
      while (bufferedSamples > maxRingSamples && ring.isNotEmpty) {
        bufferedSamples -= ring.removeAt(0).length;
      }
      return;
    }
    if (msg is _EnrollExtract) {
      try {
        final f32 = pcm16ToF32(msg.pcm.materialize().asUint8List());
        reply.send(_OpReply(computeSegEmbedding(f32)));
      } catch (e) {
        reply.send(_OpError(e.toString()));
      }
      return;
    }
    if (msg is _VerifySnapshot) {
      final sw = Stopwatch()..start();
      final p = profile;
      if (p == null) {
        reply.send(SpeakerVerdict(
          turnId: msg.turnId,
          decision: SpeakerDecision.unenrolled,
          score: 0,
          rawCos: 0,
          inferTimeMs: 0,
          isOverlapped: msg.overlapSuspected,
        ));
        return;
      }
      final samples = gatherRecent((msg.windowMs * 16).clamp(2560, maxRingSamples));
      if (samples.length < 2560) {
        sw.stop();
        reply.send(SpeakerVerdict(
          turnId: msg.turnId,
          decision: SpeakerDecision.uncertain,
          score: 0.5,
          rawCos: 0,
          inferTimeMs: sw.elapsedMicroseconds / 1000.0,
          isOverlapped: msg.overlapSuspected,
        ));
        return;
      }

      final emb = computeSegEmbedding(samples);
      final refs = <Float32List>[p.rootCentroid, if (p.adaptiveCentroid != null) p.adaptiveCentroid!, ...p.prototypes];
      var rawMax = -1.0;
      for (final r in refs) {
        final c = cosine(emb, r);
        if (c > rawMax) rawMax = c;
      }
      final z = (rawMax - p.enrollMean) / math.max(0.05, p.enrollStd);
      var score = 1.0 / (1.0 + math.exp(-(z - 1.2) * 0.9));

      // 240ms micro-window scan when overlapping speakers are suspected
      if (msg.overlapSuspected && samples.length >= 3840) {
        var bestMicro = 0.0;
        for (var start = 0; start + 3840 <= samples.length; start += 1920) {
          final sub = Float32List.sublistView(samples, start, start + 3840);
          final subEmb = computeSegEmbedding(sub);
          var subRaw = -1.0;
          for (final r in refs) {
            final c = cosine(subEmb, r);
            if (c > subRaw) subRaw = c;
          }
          final sz = (subRaw - p.enrollMean) / math.max(0.05, p.enrollStd);
          final sScore = 1.0 / (1.0 + math.exp(-(sz - 1.2) * 0.9));
          if (sScore > bestMicro) bestMicro = sScore;
        }
        if (bestMicro >= thAccept) {
          score = 0.35 * score + 0.65 * bestMicro;
        }
      }

      final decision = score >= thAccept
          ? SpeakerDecision.owner
          : (score < thReject ? SpeakerDecision.nonOwner : SpeakerDecision.uncertain);

      sw.stop();
      reply.send(SpeakerVerdict(
        turnId: msg.turnId,
        decision: decision,
        score: score,
        rawCos: rawMax,
        inferTimeMs: sw.elapsedMicroseconds / 1000.0,
        isOverlapped: msg.overlapSuspected,
        embedding: emb,
      ));
    }
  });
}
