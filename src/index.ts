//src/index.ts


export { SilentWatch, initSilentWatch, createSilentWatch } from "./core/watcher";
export type { Event, TrackedEvent, ActionEvent, SilentFailureEvent, SilentWatchConfig } from "./types";
export { attachSilentWatchDetectors } from "./core/detector";
