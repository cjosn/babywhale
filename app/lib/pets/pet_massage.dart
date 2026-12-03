// Kinematic touch/stroke/massage recognizer for dsh-Go pets (in-chat & overlay).
// Mirrors @dsh/pet-protocol's TouchMassageEngine so desktop & mobile behave identically.

import 'dart:math' as math;

import 'package:flutter/foundation.dart';

enum PetHitZone {
  ahoge,
  head,
  earFinL,
  earFinR,
  face,
  belly,
  tail,
  body,
}

enum PetTouchGesture {
  none,
  tap,
  tickle,
  drag,
  stroke,
  massage,
}

enum PetHapticKind {
  pulse,
  burst,
  softWave,
  breathWave,
}

@immutable
class PetHapticCue {
  const PetHapticCue({
    required this.kind,
    required this.amplitude,
    this.durationMs = 14,
    this.periodMs = 260,
  });

  final PetHapticKind kind;
  final int amplitude; // 1..255
  final int durationMs;
  final int periodMs;
}

@immutable
class PetMassageFrame {
  const PetMassageFrame({
    required this.gesture,
    required this.zone,
    required this.comfortScore,
    required this.dx,
    required this.dy,
    required this.squash,
    required this.eyeSmile,
    required this.blush,
    required this.earDroop,
    this.haptic,
    this.sfxCue,
  });

  final PetTouchGesture gesture;
  final PetHitZone zone;
  final double comfortScore;
  final double dx;
  final double dy;
  final double squash;
  final double eyeSmile;
  final double blush;
  final double earDroop;
  final PetHapticCue? haptic;
  final String? sfxCue;
}

class PetMassageRecognizer {
  PetMassageRecognizer({
    this.tickleWindowMs = 1100,
    this.tapMaxMoveDp = 6.0,
    this.tapMaxDurationMs = 260,
    this.strokeMinDistDp = 36.0,
    this.massageAngularDeg = 250.0,
  });

  final int tickleWindowMs;
  final double tapMaxMoveDp;
  final int tapMaxDurationMs;
  final double strokeMinDistDp;
  final double massageAngularDeg;

  bool _active = false;
  int _downMs = 0;
  double _downX = 0;
  double _downY = 0;
  double _lastX = 0;
  double _lastY = 0;
  int _lastMs = 0;
  double _maxDistFromDown = 0;
  double _totalPathDp = 0;
  int _reversals = 0;
  double _prevVx = 0;
  double _prevVy = 0;
  double _cumAngleRad = 0;
  double _centerX = 0;
  double _centerY = 0;
  double? _prevAngle;
  final List<int> _tapTimes = [];
  double _comfortScore = 0;
  PetTouchGesture _gesture = PetTouchGesture.none;
  PetHitZone _zone = PetHitZone.head;

  double get comfortScore => _comfortScore;

  static double _hypot(double dx, double dy) => math.sqrt(dx * dx + dy * dy);

  static PetHitZone zoneFromNormalized(double nx, double ny) {
    if (ny < 0.14 && nx >= 0.28 && nx <= 0.56) return PetHitZone.ahoge;
    if (ny >= 0.14 && ny < 0.34 && nx >= 0.24 && nx <= 0.76) return PetHitZone.head;
    if (ny >= 0.30 && ny < 0.50 && nx >= 0.08 && nx < 0.24) return PetHitZone.earFinL;
    if (ny >= 0.30 && ny < 0.50 && nx > 0.74 && nx <= 0.90) return PetHitZone.earFinR;
    if (ny >= 0.34 && ny < 0.56 && nx >= 0.26 && nx <= 0.74) return PetHitZone.face;
    if (ny >= 0.58 && ny <= 0.92 && nx >= 0.68 && nx <= 0.95) return PetHitZone.tail;
    if (ny >= 0.56 && ny <= 0.86 && nx >= 0.30 && nx < 0.68) return PetHitZone.belly;
    return PetHitZone.body;
  }

  void reset() {
    _active = false;
    _downMs = 0;
    _downX = _downY = _lastX = _lastY = _centerX = _centerY = 0;
    _lastMs = 0;
    _maxDistFromDown = 0;
    _totalPathDp = 0;
    _reversals = 0;
    _prevVx = _prevVy = 0;
    _cumAngleRad = 0;
    _prevAngle = null;
    _tapTimes.clear();
    _comfortScore = 0;
    _gesture = PetTouchGesture.none;
    _zone = PetHitZone.head;
  }

  PetMassageFrame tickIdle(double dtMs) {
    if (!_active && _comfortScore > 0) {
      _comfortScore = math.max(0.0, _comfortScore - (dtMs / 1000.0) * 0.55);
      if (_comfortScore == 0 && (_gesture == PetTouchGesture.stroke || _gesture == PetTouchGesture.massage)) {
        _gesture = PetTouchGesture.none;
      }
    }
    return _snapshot(0, 0);
  }

  PetMassageFrame onDown(double x, double y, int tMs, {PetHitZone zone = PetHitZone.head}) {
    _active = true;
    _zone = zone;
    _downMs = tMs;
    _downX = _lastX = _centerX = x;
    _downY = _lastY = _centerY = y;
    _lastMs = tMs;
    _maxDistFromDown = 0;
    _totalPathDp = 0;
    _reversals = 0;
    _prevVx = _prevVy = 0;
    _cumAngleRad = 0;
    _prevAngle = null;
    _gesture = PetTouchGesture.none;
    return _snapshot(0, 0);
  }

  PetMassageFrame onMove(double x, double y, int tMs, {PetHitZone? zone, bool forceDrag = false}) {
    if (zone != null) _zone = zone;
    if (!_active) return _snapshot(0, 0);

    final dt = math.max(1, tMs - _lastMs);
    final dx = x - _lastX;
    final dy = y - _lastY;
    final step = _hypot(dx, dy);
    final fromDown = _hypot(x - _downX, y - _downY);

    _maxDistFromDown = math.max(_maxDistFromDown, fromDown);
    _totalPathDp += step;

    if (forceDrag) {
      _gesture = PetTouchGesture.drag;
      _lastX = x;
      _lastY = y;
      _lastMs = tMs;
      return _snapshot(dx, dy);
    }

    final speed = (step / dt) * 1000.0;
    if (step >= 1.5) {
      final vx = dx / dt;
      final vy = dy / dt;
      if (_prevVx != 0 || _prevVy != 0) {
        if (vx * _prevVx + vy * _prevVy < -0.0001) {
          _reversals++;
        }
      }
      _prevVx = vx;
      _prevVy = vy;

      _centerX = _centerX * 0.85 + x * 0.15;
      _centerY = _centerY * 0.85 + y * 0.15;
      final radius = _hypot(x - _centerX, y - _centerY);
      if (radius >= 4 && radius <= 45) {
        final angle = math.atan2(y - _centerY, x - _centerX);
        if (_prevAngle != null) {
          var dTheta = angle - _prevAngle!;
          while (dTheta > math.pi) dTheta -= 2 * math.pi;
          while (dTheta < -math.pi) dTheta += 2 * math.pi;
          _cumAngleRad += dTheta;
        }
        _prevAngle = angle;
      }
    }

    final absDeg = _cumAngleRad.abs() * 180.0 / math.pi;
    if (absDeg >= massageAngularDeg || (_reversals >= 2 && _comfortScore >= 0.5)) {
      _gesture = PetTouchGesture.massage;
      _comfortScore = math.min(1.0, _comfortScore + (dt / 1000.0) * 0.6);
    } else if (_totalPathDp >= strokeMinDistDp && speed >= 15 && speed <= 380 && (_reversals >= 1 || _maxDistFromDown <= 42)) {
      _gesture = PetTouchGesture.stroke;
      _comfortScore = math.min(1.0, _comfortScore + (dt / 1000.0) * 0.45);
    } else if (_maxDistFromDown > 48 && _reversals == 0) {
      _gesture = PetTouchGesture.drag;
    }

    _lastX = x;
    _lastY = y;
    _lastMs = tMs;
    return _snapshot(dx, dy);
  }

  PetMassageFrame onUp(double x, double y, int tMs) {
    if (!_active) return _snapshot(0, 0);
    _active = false;
    final dur = tMs - _downMs;
    if (_maxDistFromDown <= tapMaxMoveDp && dur <= tapMaxDurationMs) {
      _tapTimes.removeWhere((ts) => tMs - ts > tickleWindowMs);
      _tapTimes.add(tMs);
      _gesture = _tapTimes.length >= 3 ? PetTouchGesture.tickle : PetTouchGesture.tap;
    } else if (_gesture != PetTouchGesture.drag && _gesture != PetTouchGesture.stroke && _gesture != PetTouchGesture.massage) {
      _gesture = PetTouchGesture.none;
    }
    return _snapshot(0, 0);
  }

  PetMassageFrame _snapshot(double dx, double dy) {
    final c = _comfortScore;
    PetHapticCue? haptic;
    String? sfx;

    switch (_gesture) {
      case PetTouchGesture.tap:
        haptic = const PetHapticCue(kind: PetHapticKind.pulse, amplitude: 75);
        sfx = _zone == PetHitZone.ahoge ? 'boing' : 'chirp_soft';
      case PetTouchGesture.tickle:
        haptic = const PetHapticCue(kind: PetHapticKind.burst, amplitude: 135, durationMs: 22);
        sfx = 'giggle';
      case PetTouchGesture.stroke:
        haptic = PetHapticCue(kind: PetHapticKind.softWave, amplitude: (35 + c * 50).round(), periodMs: 260);
        sfx = c >= 0.35 ? 'purr_soft' : null;
      case PetTouchGesture.massage:
        haptic = PetHapticCue(kind: PetHapticKind.breathWave, amplitude: (70 + c * 80).round(), periodMs: 420);
        sfx = 'purr_deep';
      case PetTouchGesture.drag:
      case PetTouchGesture.none:
        break;
    }

    return PetMassageFrame(
      gesture: _gesture,
      zone: _zone,
      comfortScore: c,
      dx: (dx * 0.45).clamp(-12.0, 12.0),
      dy: (dy * 0.45).clamp(-12.0, 12.0),
      squash: c * 0.14,
      eyeSmile: (c * 1.15).clamp(0.0, 1.0),
      blush: (c * 0.95).clamp(0.0, 1.0),
      earDroop: (_zone == PetHitZone.earFinL || _zone == PetHitZone.earFinR) ? (0.4 + c * 0.6) : 0.0,
      haptic: haptic,
      sfxCue: sfx,
    );
  }
}
