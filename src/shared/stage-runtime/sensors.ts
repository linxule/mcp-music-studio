// =============================================================================
// Device sensors — tilt() and mic()
//
// Field test 2026-10-02: inside the claude.ai widget both are blocked by the
// host's frame (no permission policy for them); on a share page the mic works
// and tilt needs iOS's DeviceOrientationEvent.requestPermission() called
// INSIDE a gesture. So nothing is asked up front: a piece that declares tilt()
// or mic() gets a control on the strip that the performer plays by hand, and
// the first tap asks for the sensor. If readings arrive, the sensor takes the
// control over; if not, the hand keeps it. The state is reported either way.
// =============================================================================

import type {
  BrowserSensors,
  BrowserSensorWindow,
  MediaStreamLike,
  SensorAnalyserNodeLike,
  SensorAudioNodeLike,
  SensorFeed,
  SensorKind,
  SensorState,
  SensorStatus,
  SensorTimerHandle,
} from "./types.js";

/** Smoothing for readings (0..1 of the gap closed per reading). */
const SENSOR_SMOOTHING = 0.25;
/** Degrees of tilt from level to the edge of the range. */
const TILT_RANGE_DEG = 35;
/** RMS → 0..1: speech near a phone mic sits around 0.05–0.2 RMS. */
const MIC_GAIN = 5;

interface OrientationEventReading {
  readonly beta?: unknown;
  readonly gamma?: unknown;
}

function hasRequestPermission(
  value: unknown,
): value is { requestPermission(): Promise<string> | string } {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { requestPermission?: unknown }).requestPermission === "function"
  );
}

function errorName(err: unknown): string {
  if (err && typeof err === "object") {
    const name = (err as { name?: unknown }).name;
    if (name !== undefined && name !== null) return String(name);
  }
  return String(err);
}

function errorNameOrMessage(err: unknown): string {
  if (err && typeof err === "object") {
    const rec = err as { name?: unknown; message?: unknown };
    if (rec.name !== undefined && rec.name !== null) return String(rec.name);
    if (rec.message !== undefined && rec.message !== null) return String(rec.message);
  }
  return String(err);
}

export function createBrowserSensors<
  TStream extends MediaStreamLike = MediaStreamLike,
  TAnalyser extends SensorAnalyserNodeLike = SensorAnalyserNodeLike,
  TTimer = SensorTimerHandle,
>(w: BrowserSensorWindow<TStream, TAnalyser, TTimer>): BrowserSensors {
  let want: Record<SensorKind, boolean> = { tilt: false, mic: false };
  let feed: SensorFeed = () => undefined;
  let report: SensorStatus = () => undefined;
  const state: Record<SensorKind, SensorState> = {
    tilt: { state: "off" },
    mic: { state: "off" },
  };
  const set = (sensor: SensorKind, next: SensorState) => {
    if (state[sensor].state === next.state && state[sensor].detail === next.detail) return;
    state[sensor] = next;
    report(sensor, next);
  };

  // ── tilt ──
  let orientationOn = false;
  let tilt: [number, number] | null = null;
  let baseBeta: number | null = null;
  const onOrientation = (rawEvent: unknown) => {
    const e =
      typeof rawEvent === "object" && rawEvent !== null
        ? (rawEvent as OrientationEventReading)
        : undefined;
    const beta = Number(e?.beta);
    const gamma = Number(e?.gamma);
    // Desktop browsers fire one event of nulls: that is "no sensor", not a reading.
    if (
      !Number.isFinite(beta) ||
      !Number.isFinite(gamma) ||
      (e?.beta === null && e?.gamma === null)
    ) {
      return;
    }
    if (baseBeta === null) baseBeta = beta; // "level" is however the phone was held at first
    const x = Math.min(1, Math.max(0, 0.5 + gamma / (2 * TILT_RANGE_DEG)));
    const y = Math.min(1, Math.max(0, 0.5 + (baseBeta - beta) / (2 * TILT_RANGE_DEG)));
    tilt = tilt
      ? [
          tilt[0] + (x - tilt[0]) * SENSOR_SMOOTHING,
          tilt[1] + (y - tilt[1]) * SENSOR_SMOOTHING,
        ]
      : [x, y];
    if (state.tilt.state !== "live") set("tilt", { state: "live" });
    feed("tilt", tilt);
  };
  const listenOrientation = (on: boolean) => {
    if (on === orientationOn) return;
    orientationOn = on;
    if (on) w.addEventListener?.("deviceorientation", onOrientation);
    else {
      w.removeEventListener?.("deviceorientation", onOrientation);
      tilt = null;
      baseBeta = null;
    }
  };
  const tiltNeedsPermission = () => hasRequestPermission(w.DeviceOrientationEvent);
  let tiltAsked = false;

  // ── mic ──
  let micStream: TStream | null = null;
  let micTimer: TTimer | null = null;
  let micNodes: SensorAudioNodeLike[] = [];
  let micAsked = false;
  let micLevel = 0;
  // Each request gets a generation; a grant that arrives for an older one
  // (the piece dropped mic() and asked again while the prompt was up) is
  // stopped, not adopted — two overlapping grants leaked a live stream
  // (Codex + Kimi review).
  let micGen = 0;
  const stopMic = () => {
    micGen++;
    if (micTimer !== null) w.clearInterval?.(micTimer);
    micTimer = null;
    for (const n of micNodes) {
      try {
        n.disconnect();
      } catch {
        /* already gone */
      }
    }
    micNodes = [];
    micStream?.getTracks?.().forEach((t) => t.stop());
    micStream = null;
    micAsked = false;
    micLevel = 0;
  };
  const startMic = () => {
    const gen = ++micGen;
    micAsked = true;
    set("mic", { state: "listening" });
    Promise.resolve()
      .then(() =>
        w.navigator!.mediaDevices!.getUserMedia!({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        }),
      )
      .then((stream) => {
        if (gen !== micGen || !want.mic) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        micStream = stream;
        try {
          const AudioCtor = w.AudioContext ?? w.webkitAudioContext;
          const ctx =
            (typeof w.getAudioContext === "function" ? w.getAudioContext() : null) ??
            (AudioCtor ? new AudioCtor() : null);
          if (!ctx) throw new TypeError("AudioContext is not available");
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          // Analysed only: never connected to the speakers, never recorded.
          source.connect(analyser);
          micNodes = [source, analyser];
          const buf = new Float32Array(analyser.fftSize);
          micTimer =
            w.setInterval?.(() => {
              analyser.getFloatTimeDomainData(buf);
              let sum = 0;
              for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
              const target = Math.min(1, Math.sqrt(sum / buf.length) * MIC_GAIN);
              micLevel += (target - micLevel) * SENSOR_SMOOTHING;
              feed("mic", micLevel);
            }, 50) ?? null;
        } catch (err) {
          // Granted, but the analysis graph could not be built: release the
          // microphone rather than leave it open behind a "denied" (Codex review).
          stream.getTracks().forEach((t) => t.stop());
          micStream = null;
          throw err;
        }
        set("mic", { state: "live" });
      })
      .catch((err: unknown) => {
        // Not asked again in this frame: a host that blocks the mic blocks it
        // on every tap, and a person who said no meant it.
        set("mic", { state: "denied", detail: errorNameOrMessage(err) });
      });
  };

  // ── permission on a gesture ──
  // Capture phase, synchronous: iOS honours requestPermission() only inside
  // the gesture's own task.
  let gestureOn = false;
  const onGesture = () => {
    if (want.tilt && hasRequestPermission(w.DeviceOrientationEvent) && !tiltAsked) {
      tiltAsked = true;
      set("tilt", { state: "listening" });
      try {
        Promise.resolve(w.DeviceOrientationEvent.requestPermission()).then(
          (answer: string) => {
            if (answer === "granted") listenOrientation(want.tilt);
            else set("tilt", { state: "denied", detail: answer });
          },
          (err: unknown) => set("tilt", { state: "denied", detail: errorName(err) }),
        );
      } catch (err: unknown) {
        set("tilt", { state: "denied", detail: errorName(err) });
      }
    }
    if (want.mic && !micAsked && !micStream && w.navigator?.mediaDevices?.getUserMedia) {
      startMic();
    }
  };
  const listenGestures = (on: boolean) => {
    if (on === gestureOn) return;
    gestureOn = on;
    for (const type of ["pointerup", "keydown", "touchend"]) {
      if (on) w.addEventListener?.(type, onGesture, true);
      else w.removeEventListener?.(type, onGesture, true);
    }
  };

  return {
    sync(next: Record<SensorKind, boolean>, nextFeed: SensorFeed, nextReport: SensorStatus) {
      want = { ...next };
      feed = nextFeed;
      report = nextReport;
      // tilt
      if (!want.tilt) {
        listenOrientation(false);
        tiltAsked = false;
        set("tilt", { state: "off" });
      } else if (!w.DeviceOrientationEvent) {
        set("tilt", { state: "unsupported" });
      } else if (tiltNeedsPermission() && !tiltAsked) {
        set("tilt", { state: "waiting" });
      } else if (state.tilt.state !== "live" && state.tilt.state !== "denied") {
        listenOrientation(true);
        set("tilt", { state: "listening" });
      }
      // mic
      if (!want.mic) {
        stopMic();
        set("mic", { state: "off" });
      } else if (!w.navigator?.mediaDevices?.getUserMedia) {
        set("mic", { state: "unsupported" });
      } else if (!micStream && !micAsked && state.mic.state !== "denied") {
        set("mic", { state: "waiting" });
      }
      listenGestures(want.tilt || want.mic);
    },
    states: () => ({ tilt: { ...state.tilt }, mic: { ...state.mic } }),
  };
}
