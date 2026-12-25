// =============================================================================
// The stage runtime — public re-export barrel
//
// Pattern code in the widget is real browser JavaScript. The widget and share
// page publish the stage globals (`cycle`, `onFrame`, `onEvent`, `onTap`,
// `say`, `sing`, `fader`, `pad`, `xy`, `tilt`, `mic`, `remember`, `openStage`),
// while the QuickJS validator imports `stageEvent` without pulling in any
// browser or DOM wiring.
//
// Focused slices live under `./stage-runtime/`:
//   - `types.ts`: shared `StageEnv`, control/sensor/speech contracts
//   - `event.ts`: pure, DOM-free `stageEvent` normalization (tree-shaken for `dist/sealed.txt`)
//   - `core.ts`: `createStage(env)` evaluation-scoped dispatch, voice & `remember` state
//   - `speech-guard.ts`: `guardBrowserSpeech` WebKit gesture unlock & teardown cancel
//   - `browser-env.ts`: `createBrowserStageEnv` and accessible DOM control strip
//   - `sensors.ts`: `createBrowserSensors` gesture-gated `tilt()` & `mic()` readers
// =============================================================================

export {
  MAX_CONTROLS,
  type BrowserSensors,
  type BrowserSensorWindow,
  type BrowserSpeechSynthesisLike,
  type BrowserSpeechUtteranceCtor,
  type BrowserSpeechUtteranceLike,
  type ControlHandle,
  type ControlInput,
  type ControlKind,
  type ControlSource,
  type ControlSpec,
  type ControlValue,
  type FaderOptions,
  type MediaStreamLike,
  type MediaStreamTrackLike,
  type PadOptions,
  type RememberChange,
  type RememberedEntry,
  type RememberHandle,
  type RememberOptions,
  type SayOptions,
  type SensorAnalyserNodeLike,
  type SensorAudioContextLike,
  type SensorAudioNodeLike,
  type SensorAudioSourceNodeLike,
  type SensorFeed,
  type SensorKind,
  type SensorMediaDevicesLike,
  type SensorState,
  type SensorStatus,
  type SensorTimerHandle,
  type SingOptions,
  type SpeechGuard,
  type Stage,
  type StageArcSpan,
  type StageEnv,
  type StageEvent,
  type StageFrame,
  type StageHapLike,
  type StageQueryPattern,
  type StageTap,
  type SungClip,
  type XyControlHandle,
} from "./stage-runtime/types.js";
export { stageEvent } from "./stage-runtime/event.js";
export { createStage } from "./stage-runtime/core.js";
export { guardBrowserSpeech } from "./stage-runtime/speech-guard.js";
export {
  TAP_EXCLUDE,
  createBrowserStageEnv,
  type BrowserStage,
  type BrowserStageOptions,
} from "./stage-runtime/browser-env.js";
export { createBrowserSensors } from "./stage-runtime/sensors.js";
