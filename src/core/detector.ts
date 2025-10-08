//src/core/detector.ts

import type { SilentWatchConfig, Event, SilentFailureEvent } from "../types";
import { createSilentWatch } from "./watcher";

/**
 * Automatically attaches silent error detectors to the page.
 * Currently detects:
 * - Stale UI elements removed
 * - Unresponsive elements
 * - Script errors
 * - Network/form submission failures (extendable)
 */
export function attachSilentWatchDetectors(config?: SilentWatchConfig) {
  const watcher = createSilentWatch(config);

  watcher.start();
  watcher.log("Watcher initialized");

  // Detect stale UI elements
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.removedNodes.forEach((node) => {
        if (node instanceof HTMLElement) {
          const event: SilentFailureEvent = {
            timestamp: Date.now(),
            type: "silentFailure",
            failureType: "staleUI",
            description: "Stale UI element removed",
            target: node.tagName,
          };
          watcher.trackEvent(event);
        }
      });
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // Detect unresponsive elements (example: buttons that don't trigger clicks)
  document.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target && target.tagName === "BUTTON") {
      // Example: if button is disabled or has no click listener
      if (target.hasAttribute("disabled") || !target.onclick) {
        const event: SilentFailureEvent = {
          timestamp: Date.now(),
          type: "silentFailure",
          failureType: "unresponsiveElement",
          description: "Clicked button is unresponsive",
          target: target.tagName,
        };
        watcher.trackEvent(event);
      }
    }
  });

  // Extendable: network / form submission failures
  window.addEventListener("unhandledrejection", (err) => {
    const event: SilentFailureEvent = {
      timestamp: Date.now(),
      type: "silentFailure",
      failureType: "scriptError",
      description: "Unhandled promise rejection: " + err.reason,
    };
    watcher.trackEvent(event);
  });

  window.addEventListener("error", (err) => {
    const event: SilentFailureEvent = {
      timestamp: Date.now(),
      type: "silentFailure",
      failureType: "scriptError",
      description: "Script error: " + err.message,
    };
    watcher.trackEvent(event);
  });

  return watcher;
}
