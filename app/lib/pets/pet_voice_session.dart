// Full-duplex low-latency voice conversation controller attached directly to
// dsh-Go's existing pet (大肥鱼 / PetStage / PetOverlay).
//
// Reuses ChatCallConversation, SpeechAudio, StreamingAsr, StreamingPcmCapture,
// OverWords, and speechOutFor/LocalStreamingSpeechOut — bypassing the slow cloud
// whole-WAV upload whenever the local streaming ASR model is ready.

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../companion/companion_voice.dart';
import '../l10n/l10n.dart';
import '../speech/call/chat_call.dart';
import '../speech/call/turn_words.dart';
import '../speech/call/voice_call.dart';
import '../speech/deepseek_speech.dart';
import '../speech/speech_audio.dart';
import '../speech/speech_out.dart';
import '../speech/speech_settings.dart';
import '../speech/voice_cloud.dart';
import '../state/app_notes.dart';
import '../state/notify_state.dart';
import '../state/sessions_state.dart';
import '../state/streaming_asr_model_state.dart';
import '../state/streaming_asr_state.dart';
import '../state/streaming_pcm_state.dart';
import '../voice/live_words.dart';
import '../voice/speaker_verifier.dart';
import '../voice/streaming_pcm.dart';

enum PetVoicePhase { idle, starting, listening, hearing, thinking, speaking, error }

@immutable
class PetVoiceSessionState {
  const PetVoiceSessionState({
    this.active = false,
    this.phase = PetVoicePhase.idle,
    this.partialText = '',
    this.replyPreview = '',
    this.voiceLevel = 0.0,
    this.svDecision = SpeakerDecision.unenrolled,
    this.fastPath = false,
    this.errorText,
  });

  final bool active;
  final PetVoicePhase phase;
  final String partialText;
  final String replyPreview;
  final double voiceLevel;
  final SpeakerDecision svDecision;
  final bool fastPath;
  final String? errorText;

  PetVoiceSessionState copyWith({
    bool? active,
    PetVoicePhase? phase,
    String? partialText,
    String? replyPreview,
    double? voiceLevel,
    SpeakerDecision? svDecision,
    bool? fastPath,
    String? errorText,
  }) => PetVoiceSessionState(
    active: active ?? this.active,
    phase: phase ?? this.phase,
    partialText: partialText ?? this.partialText,
    replyPreview: replyPreview ?? this.replyPreview,
    voiceLevel: voiceLevel ?? this.voiceLevel,
    svDecision: svDecision ?? this.svDecision,
    fastPath: fastPath ?? this.fastPath,
    errorText: errorText,
  );
}

class PetVoiceSessionController extends Notifier<PetVoiceSessionState> {
  static const _voiceChannel = MethodChannel('dsh/voice');

  ChatCallConversation? _conversation;
  SpeechOut? _out;
  LiveWords? _live;
  SpeakerVerifier? _sv;
  StreamSubscription<SpeechAudioEvent>? _audioSub;
  StreamSubscription<CallReply>? _replySub;
  StreamSubscription<SpeechOutEvent>? _outSub;
  StreamSubscription<Uint8List>? _svPcmSub;

  String? _targetSessionId;
  String _liveText = '';
  String? _cutAt;
  int _spokenChars = 0;
  int _turnSeq = 0;
  bool _replyDone = true;
  bool _over = false;
  bool _hinted = false;
  String? _spokenHint;
  Timer? _overTimer;

  @override
  PetVoiceSessionState build() {
    ref.onDispose(() => unawaited(_teardown()));
    return const PetVoiceSessionState();
  }

  Future<void> toggle({String? sessionId}) async {
    if (state.active) {
      await stop();
    } else {
      await start(sessionId: sessionId);
    }
  }

  Future<bool> start({String? sessionId}) async {
    if (state.active) return true;
    _targetSessionId = sessionId;
    state = const PetVoiceSessionState(active: true, phase: PetVoicePhase.starting);

    // Ask RECORD_AUDIO directly via dsh/voice channel (keeps pets/ free of ui/ imports)
    final perm = await _voiceChannel.invokeMethod<String>('requestPermission').catchError((Object _) => 'denied');
    if (!ref.mounted || perm != 'granted') {
      state = const PetVoiceSessionState(active: false, phase: PetVoicePhase.error, errorText: 'permission');
      return false;
    }

    final audio = ref.read(speechAudioProvider);
    final callCfg = await ref.read(callSettingsProvider.notifier).ready();
    if (!ref.mounted || !state.active) return false;
    _spokenHint = callCfg.spoken ? appNote(appL10n.speechCallHint) : null;

    final conv = ChatCallConversation(ref.container, () async {
      if (_targetSessionId != null) return _targetSessionId;
      final current = ref.read(currentSessionProvider);
      if (current != null) return current;
      final created = await ref.read(sessionsProvider.notifier).create();
      _targetSessionId = created;
      return created;
    });
    _conversation = conv;
    _replySub = conv.replies.listen(_onReply);
    _audioSub = audio.events.listen(_onAudio);

    final started = await audio.startCall(bargeIn: callCfg.bargeIn);
    if (!ref.mounted || !state.active) {
      if (started == CallStart.ok) unawaited(audio.stopCall());
      return false;
    }
    if (started != CallStart.ok) {
      await _teardown();
      state = PetVoiceSessionState(active: false, phase: PetVoicePhase.error, errorText: started.name);
      return false;
    }
    await audio.speaker(callCfg.speaker);

    // Warm up streaming local ASR fast-path when installed on device
    var fast = false;
    try {
      final models = await ref.read(streamingAsrModelStoreProvider.future);
      final model = await models.installed();
      if (model != null && ref.mounted && state.active) {
        final pcm = ref.read(streamingPcmCaptureProvider);
        final asr = ref.read(streamingAsrProvider);
        _live = LiveWords(pcm, asr, model, StreamingPcmSource.call, _onLiveWords, trial: models.trial);
        await _live!.start();
        fast = true;
      }
    } catch (_) {
      _live = null;
    }

    if (!ref.mounted || !state.active) return false;
    state = state.copyWith(phase: PetVoicePhase.listening, fastPath: fast, errorText: null);
    return true;
  }

  /// Attach an optional local ONNX speaker model (e.g., CAM++ / ERes2Net) for parallel <=30ms locking.
  Future<void> enableSpeakerLock({required String modelPath, VoiceprintProfileData? profile}) async {
    _sv ??= SpeakerVerifier();
    await _sv!.start(modelPath: modelPath, profile: profile);
    _svPcmSub ??= ref.read(streamingPcmCaptureProvider).frames.listen((frame) {
      if (state.active && (state.phase == PetVoicePhase.hearing || _over)) {
        _sv?.pushPcm16(_turnSeq, frame);
      }
    });
  }

  void _onLiveWords(String text) {
    if (!state.active) return;
    _liveText = text.trim();
    if (_over && _liveText.runes.length >= 4 && overWords(_liveText) == OverWords.speech) {
      unawaited(_cutIn());
    }
    if (_liveText.isNotEmpty) {
      state = state.copyWith(partialText: _liveText);
    }
  }

  void _onAudio(SpeechAudioEvent event) {
    if (!state.active) return;
    switch (event) {
      case MicLevel(:final value):
        if (state.phase == PetVoicePhase.hearing || state.phase == PetVoicePhase.listening) {
          state = state.copyWith(voiceLevel: value);
        }
      case SpeechStart(:final over):
        _turnSeq++;
        _liveText = '';
        _sv?.beginTurn(_turnSeq);
        final out = _out;
        if ((over || state.phase == PetVoicePhase.speaking) && out != null) {
          _over = true;
          if (!out.canDuck) {
            unawaited(_cutIn());
            return;
          }
          out.duck(true);
          _overTimer?.cancel();
          _overTimer = Timer(const Duration(milliseconds: 1400), () => unawaited(_cutIn()));
          return;
        }
        state = state.copyWith(phase: PetVoicePhase.hearing, partialText: '');
      case Utterance(:final wav, :final duration):
        _overTimer?.cancel();
        unawaited(_handleUtterance(wav, duration));
      case CallError(:final reason):
        state = state.copyWith(phase: PetVoicePhase.error, errorText: reason);
        unawaited(stop());
      case PlayEvent() || PlayLevel():
        break;
    }
  }

  Future<void> _handleUtterance(Uint8List wav, Duration duration) async {
    if (!state.active) return;
    final over = _over || _cutAt != null;
    if (duration < const Duration(milliseconds: 300)) {
      if (_over) {
        _carryOn();
      } else {
        state = state.copyWith(phase: PetVoicePhase.listening, voiceLevel: 0);
      }
      return;
    }

    // Parallel speaker verification check (non-blocking during speech)
    var svDecision = SpeakerDecision.unenrolled;
    if (_sv != null && _sv!.ready) {
      final verdict = await _sv!.verifySnapshot(_turnSeq, overlapSuspected: false);
      svDecision = verdict.decision;
      if (svDecision == SpeakerDecision.nonOwner) {
        if (_over) {
          _carryOn();
        } else {
          state = state.copyWith(phase: PetVoicePhase.listening, svDecision: svDecision, partialText: '');
        }
        return;
      }
    }

    // Fast path: use already-decoded streaming ASR result (0ms extra ASR latency!)
    var text = _liveText.trim();
    _liveText = '';
    if (text.isEmpty) {
      // Fallback to configured cloud/engine recognizer when streaming model is not downloaded
      final cloud = await ref.read(callRecognizerProvider)();
      if (cloud == null || !state.active) return;
      try {
        text = (await cloud.transcribe(wav)).trim();
      } catch (_) {
        if (_over) {
          _carryOn();
        } else {
          state = state.copyWith(phase: PetVoicePhase.listening);
        }
        return;
      }
    }

    if (!state.active || text.isEmpty) {
      if (_over) _carryOn();
      return;
    }

    final taken = over ? overWords(text) : OverWords.speech;
    if (taken == OverWords.backchannel && _over) {
      _carryOn();
      return;
    }
    if (_over) await _cutIn();
    if (taken != OverWords.speech) {
      state = state.copyWith(phase: _out == null ? PetVoicePhase.listening : PetVoicePhase.speaking);
      return;
    }

    final cut = _cutAt;
    _cutAt = null;
    final note = cut == null
        ? null
        : appNote(cut.isEmpty ? appL10n.speechCallCutEarly : appL10n.speechCallCutNote(cut.length > 30 ? '…${cut.substring(cut.length - 30)}' : cut));
    final message = [if (!_hinted && _spokenHint != null) _spokenHint!, ?note, text].join('\n');
    _hinted = true;
    _spokenChars = 0;
    _replyDone = false;

    state = state.copyWith(
      phase: PetVoicePhase.thinking,
      partialText: text,
      replyPreview: '',
      svDecision: svDecision,
    );

    final sent = await _conversation?.send(message) ?? false;
    if (!sent && state.active) {
      _replyDone = true;
      state = state.copyWith(phase: PetVoicePhase.listening, errorText: 'send_failed');
    }
  }

  void _onReply(CallReply reply) {
    if (!state.active || _replyDone) return;
    final text = reply.text;
    if (text.length > _spokenChars) {
      final out = _out ??= _openSpeechOut();
      out.add(text.substring(_spokenChars));
      _spokenChars = text.length;
      state = state.copyWith(replyPreview: text);
    }
    if (reply.done) {
      _replyDone = true;
      final out = _out;
      if (out == null) {
        if (state.phase == PetVoicePhase.thinking) {
          state = state.copyWith(phase: PetVoicePhase.listening);
        }
      } else {
        out.finish();
      }
    }
  }

  SpeechOut _openSpeechOut() {
    final settings = ref.read(speechVoiceSettingsProvider) ?? ref.read(speechVoiceSettingsProvider.notifier).defaults;
    final audio = ref.read(speechAudioProvider);
    final out = speechOutFor(
      settings,
      deepseek: ref.read(deepSeekSpeechProvider),
      audio: audio,
      speaker: ref.read(speechSpeakerProvider),
      call: true,
      levels: true,
      gap: ref.read(deepSeekSpeechGapProvider),
    );
    _outSub?.cancel();
    _outSub = out.events.listen((ev) {
      if (!state.active) return;
      switch (ev) {
        case SpeechOutStarted():
          state = state.copyWith(phase: PetVoicePhase.speaking);
        case SpeechOutLevel(:final value):
          state = state.copyWith(voiceLevel: value);
        case SpeechOutDone() || SpeechOutFailed():
          if (identical(_out, out)) {
            _out = null;
            unawaited(_outSub?.cancel());
            _outSub = null;
            if (state.phase == PetVoicePhase.speaking || state.phase == PetVoicePhase.thinking) {
              state = state.copyWith(phase: PetVoicePhase.listening, voiceLevel: 0);
            }
          }
      }
    });
    return out;
  }

  Future<void> _cutIn() async {
    _overTimer?.cancel();
    if (!_over) return;
    _over = false;
    final out = _out;
    if (out != null) {
      _cutAt = out.heard;
      _out = null;
      unawaited(_outSub?.cancel());
      _outSub = null;
      out.stop();
    }
    if (!_replyDone) unawaited(_conversation?.interrupt());
    _replyDone = true;
    state = state.copyWith(phase: PetVoicePhase.hearing, voiceLevel: 0);
  }

  void _carryOn() {
    _overTimer?.cancel();
    _over = false;
    final out = _out;
    if (out == null) {
      state = state.copyWith(phase: PetVoicePhase.listening);
      return;
    }
    out.duck(false);
    state = state.copyWith(phase: PetVoicePhase.speaking);
  }

  Future<void> interrupt() async {
    final out = _out;
    _out = null;
    unawaited(_outSub?.cancel());
    _outSub = null;
    out?.stop();
    _replyDone = true;
    await _conversation?.interrupt();
    if (state.active) {
      state = state.copyWith(phase: PetVoicePhase.listening, voiceLevel: 0);
    }
  }

  Future<void> stop() async {
    await _teardown();
    if (ref.mounted) state = const PetVoiceSessionState();
  }

  Future<void> _teardown() async {
    _overTimer?.cancel();
    _overTimer = null;
    _over = false;
    _replyDone = true;
    _out?.stop();
    _out = null;
    await _outSub?.cancel();
    _outSub = null;
    await _live?.stop();
    _live = null;
    await _svPcmSub?.cancel();
    _svPcmSub = null;
    await _sv?.dispose();
    _sv = null;
    await _audioSub?.cancel();
    _audioSub = null;
    await _replySub?.cancel();
    _replySub = null;
    _conversation?.dispose();
    _conversation = null;
    if (ref.mounted) {
      ref.read(callChatProvider.notifier).set(null);
      await ref.read(speechAudioProvider).stopCall();
    }
  }
}

final petVoiceSessionProvider = NotifierProvider<PetVoiceSessionController, PetVoiceSessionState>(
  PetVoiceSessionController.new,
);
