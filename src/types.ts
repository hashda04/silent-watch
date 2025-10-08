//src/types.ts

// Configuration options for SilentWatch
export interface SilentWatchConfig {
  backendUrl?: string;         // URL to send logs
  apiKey?: string;             // API key for backend auth
  logToBackend?: boolean;      // Should logs be sent to backend
  batchSize?: number;          // Number of events per batch
  flushInterval?: number;      // Time in ms between flushes
  debug?: boolean;             // Show debug logs
  ignoreSelectors?: string[];  // CSS selectors to ignore
}

// Base tracked event
export interface TrackedEvent {
  timestamp: number;
  description?: string;
}

// Action events (click, form submit, etc.)
export interface ActionEvent extends TrackedEvent {
  type: "click" | "form_submit" | "input" | "change";
  tag?: string;
  text?: string | null;
  id?: string | null;
  className?: string | null;
}

// Silent failure events
export interface SilentFailureEvent extends TrackedEvent {
  type: "silentFailure";
  failureType:
    | "unresponsiveElement"
    | "formSubmissionFailure"
    | "staleUI"
    | "scriptError"
    | "networkFailure";
  target?: string;
}

// Union type for events
export type Event = ActionEvent | SilentFailureEvent;
