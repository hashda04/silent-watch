import type { SilentWatchConfig, SilentFailureEvent } from "../types";
import { createSilentWatch } from "./watcher";

export function attachSilentWatchDetectors(config?: SilentWatchConfig) {
  const watcher = createSilentWatch({
    ...config,
    ignoreSelectors: [
      ...(config?.ignoreSelectors || []),
      "Stale UI element removed: DIV",     // filter noisy expected logs
      "Clicked button is unresponsive",    // filter some noisy button logs
    ],
    debug: true,  // enable debug for insight; disable in production
  });

  watcher.start();
  watcher.log("Watcher initialized");

  // Detect removed/stale elements with MutationObserver
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.removedNodes.forEach((node) => {
        if (node instanceof HTMLElement) {
          watcher.trackEvent({
            timestamp: Date.now(),
            type: "silentFailure",
            failureType: "staleUI",
            description: "Stale UI element removed: " + node.tagName,
            target: node.tagName,
          } as SilentFailureEvent);
        }
      });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Detect unresponsive buttons (ignore expected disabled buttons)
  document.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target && target.tagName === "BUTTON") {
      if (target.hasAttribute("disabled") || !target.onclick) {
        watcher.trackEvent({
          timestamp: Date.now(),
          type: "silentFailure",
          failureType: "unresponsiveElement",
          description: "Clicked button is unresponsive",
          target: target.tagName,
        } as SilentFailureEvent);
      }
    }
  });

  // Detect form submission failures
  document.addEventListener("submit", (e) => {
    const form = e.target as HTMLFormElement;
    if (form && !form.checkValidity()) {
      watcher.trackEvent({
        timestamp: Date.now(),
        type: "silentFailure",
        failureType: "formSubmissionFailure",
        description: "Form submission failed validation",
        target: form.tagName,
      } as SilentFailureEvent);
    }
  });

  // Detect input validation failures
  document.querySelectorAll("input, textarea").forEach((el) => {
    el.addEventListener("invalid", (e) => {
      const input = e.target as HTMLInputElement;
      watcher.trackEvent({
        timestamp: Date.now(),
        type: "silentFailure",
        failureType: "formSubmissionFailure",
        description: `Input validation failed: ${input.name || input.id || input.tagName}`,
        target: input.tagName,
      } as SilentFailureEvent);
    });
  });

  // Detect JS errors globally
  window.addEventListener("error", (err) => {
    watcher.trackEvent({
      timestamp: Date.now(),
      type: "silentFailure",
      failureType: "scriptError",
      description: "Script error: " + err.message,
    } as SilentFailureEvent);
  });

  window.addEventListener("unhandledrejection", (err: any) => {
    watcher.trackEvent({
      timestamp: Date.now(),
      type: "silentFailure",
      failureType: "scriptError",
      description: "Unhandled promise rejection: " + err.reason,
    } as SilentFailureEvent);
  });

  // Detect failed network/API calls by overriding fetch
  if (window.fetch) {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      try {
        const res = await originalFetch(...args);
        if (!res.ok) {
          watcher.trackEvent({
            timestamp: Date.now(),
            type: "silentFailure",
            failureType: "networkFailure",
            description: `Network/API call failed: ${res.status} ${res.statusText}`,
            target: args[0]?.toString() || "fetch",
          } as SilentFailureEvent);
        }
        return res;
      } catch (err: any) {
        watcher.trackEvent({
          timestamp: Date.now(),
          type: "silentFailure",
          failureType: "networkFailure",
          description: `Network/API call error: ${err.message}`,
          target: args[0]?.toString() || "fetch",
        } as SilentFailureEvent);
        throw err;
      }
    };
  }

  // Periodic flush every flushInterval
  setInterval(() => {
    watcher.flushNow();
  }, config?.flushInterval || 5000);

  return watcher;
}
