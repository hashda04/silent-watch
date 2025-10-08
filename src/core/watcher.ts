// src/core/watcher.ts
import type { SilentWatchConfig, Event } from "../types";

export class SilentWatch {
  private pendingEvents: Event[] = [];
  private flushTimer: any = null;
  private config: SilentWatchConfig;
  private fetchFn: ((input: RequestInfo, init?: RequestInit) => Promise<Response>) | null = null;

  constructor(config: SilentWatchConfig = {}) {
    this.config = {
      debug: false,
      flushInterval: 5000,
      logToBackend: true,
      ignoreSelectors: [],
      ...config,
    };

    // Node.js support
    if (typeof window === "undefined") {
      (async () => {
        try {
          const fetchModule = await import("node-fetch");
          this.fetchFn = fetchModule.default as any;
        } catch {
          this.fetchFn = null;
        }
      })();
    } else {
      this.fetchFn = window.fetch.bind(window);
    }

    if (this.config.debug) console.log("[SilentWatch] Initialized");
  }

  trackEvent(event: Event) {
    if (this.config.ignoreSelectors?.some((sel) => event.description?.includes(sel))) {
      if (this.config.debug) console.log("[SilentWatch] Ignored event:", event);
      return;
    }

    this.pendingEvents.push(event);
    if (this.config.debug) console.log("[SilentWatch] Event queued:", event);
    this.scheduleFlush();
  }

  log(description: string) {
    this.trackEvent({
      timestamp: Date.now(),
      description,
      type: "silentFailure",
      failureType: "scriptError",
    } as Event);
  }

  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flushNow(), this.config.flushInterval);
  }

  async flushNow() {
    if (!this.pendingEvents.length) return;

    const eventsToSend = [...this.pendingEvents];
    this.pendingEvents = [];
    clearTimeout(this.flushTimer);
    this.flushTimer = null;

    if (this.config.logToBackend && this.config.backendUrl && this.fetchFn) {
      try {
        await this.fetchFn(this.config.backendUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": this.config.apiKey || "",
          },
          body: JSON.stringify({ events: eventsToSend }),
        });
      } catch (err) {
        if (this.config.debug) console.error("[SilentWatch] Flush error:", err);
      }
    }

    if (this.config.debug)
      console.log(`[SilentWatch] Flushed ${eventsToSend.length} events`);
  }

  start() {
    if (this.config.debug) console.log("[SilentWatch] Watcher started");
  }

  stop() {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.config.debug) console.log("[SilentWatch] Watcher stopped");
  }
}

// Utilities
export const initSilentWatch = (config?: SilentWatchConfig) => new SilentWatch(config);
export const createSilentWatch = initSilentWatch;
