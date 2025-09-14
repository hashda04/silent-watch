export interface SilentWatchConfig {
  backendUrl?: string;
  debug?: boolean;
  silentFailureTimeoutMs?: number; // default 700ms
  ignoreSelectors?: string[];      // CSS selectors to ignore
}

interface UserEvent {
  eventInfo: any;
  timestamp: number;
  timerId?: number;
}

export class SilentWatch {
  private config: SilentWatchConfig;
  private pendingEvents: UserEvent[] = [];
  private networkCallDetected = false;
  private originalFetch: typeof window.fetch | null = null;

  constructor(config: SilentWatchConfig) {
    this.config = {
      silentFailureTimeoutMs: 700,
      ...config,
    };

    this.originalFetch = window.fetch.bind(window);
    this.patchNetworkCalls();
    this.patchNavigation();
    this.patchHistory();
    this.patchDomObserver(); // ✅ new: DOM mutation detection
  }

  private debugLog(...args: any[]) {
    if (this.config.debug) {
      console.log("[SilentWatch Debug]", ...args);
    }
  }

  private markLatestEventSatisfied(source: string, status?: number | string) {
    this.debugLog("Action satisfied by:", source, status || "");
    this.networkCallDetected = true;
  }

  // --- Patch fetch / XHR ---
  private patchNetworkCalls() {
    const self = this;

    if (this.originalFetch) {
      window.fetch = function (
        this: typeof window,
        ...args: Parameters<typeof window.fetch>
      ): ReturnType<typeof window.fetch> {
        const url = args[0] instanceof Request ? args[0].url : String(args[0]);

        if (self.config.backendUrl && url.includes(self.config.backendUrl)) {
          return self.originalFetch!(...args);
        }

        return self.originalFetch!(...args)
          .then((response) => {
            self.markLatestEventSatisfied("fetch", response.status);
            return response;
          })
          .catch((err) => {
            self.markLatestEventSatisfied("fetch", "FETCH_ERROR");
            throw err;
          });
      };
    }

    const originalXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (
      this: XMLHttpRequest,
      ...args: Parameters<typeof originalXhrOpen>
    ): ReturnType<typeof originalXhrOpen> {
      const url = String(args[1]);

      if (self.config.backendUrl && url.includes(self.config.backendUrl)) {
        return originalXhrOpen.apply(this, args);
      }

      this.addEventListener("loadend", function () {
        self.markLatestEventSatisfied("xhr", this.status);
      });

      return originalXhrOpen.apply(this, args);
    } as typeof originalXhrOpen;
  }

  // --- Full-page navigation ---
  private patchNavigation() {
    const self = this;
    const markNavigation = (type: string) => {
      self.markLatestEventSatisfied(type);
    };

    window.addEventListener("beforeunload", () => markNavigation("beforeunload"));
    window.addEventListener("popstate", () => markNavigation("popstate"));
    window.addEventListener("hashchange", () => markNavigation("hashchange"));
  }

  // --- SPA routing (React, Vue, Next.js) ---
  private patchHistory() {
    const self = this;

    const wrap = (method: "pushState" | "replaceState") => {
      const original = history[method];
      history[method] = function (
        data: any,
        unused: string,
        url?: string | URL | null
      ): void {
        self.markLatestEventSatisfied(`history.${method}`);
        return original.apply(this, [data, unused, url]);
      };
    };

    wrap("pushState");
    wrap("replaceState");

    // back/forward button
    window.addEventListener("popstate", () => {
      self.markLatestEventSatisfied("history.popstate");
    });
  }

  // --- Detect DOM changes for SPA-only updates ---
  private patchDomObserver() {
    const self = this;
    const targetNode = document.body;
    const config = { childList: true, subtree: true };

    const callback = (mutationsList: MutationRecord[]) => {
      if (mutationsList.length > 0) {
        self.debugLog("DOM change detected, marking action as handled");
        self.networkCallDetected = true;
      }
    };

    const observer = new MutationObserver(callback);
    observer.observe(targetNode, config);
  }

  private sendLog(event: any) {
    this.debugLog("Sending log:", event);
    if (this.config.backendUrl) {
      fetch(this.config.backendUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event }),
      }).catch((err) =>
        console.error("[SilentWatch] Failed to send log:", err)
      );
    }
  }

  private processEvent(userEvent: UserEvent) {
    if (!this.networkCallDetected) {
      this.sendLog({ ...userEvent.eventInfo, silentFailure: true });
    } else {
      this.debugLog(
        "Action satisfied by network/navigation/SPA route/DOM change:",
        userEvent.eventInfo
      );
    }
    this.networkCallDetected = false;
  }

  public start() {
    const self = this;

    this.sendLog({
      type: "startup",
      message: "SilentWatch started",
      timestamp: new Date().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      }),
    });

    const queueEvent = (eventInfo: any) => {
      const timestamp = Date.now();
      self.networkCallDetected = false;

      if (self.pendingEvents.length > 0) {
        self.pendingEvents.forEach((e) => {
          if (e.timerId) clearTimeout(e.timerId);
        });
        self.pendingEvents = [];
      }

      const timerId = window.setTimeout(() => {
        self.processEvent({ eventInfo, timestamp });
        self.pendingEvents = self.pendingEvents.filter(
          (e) => e.timerId !== timerId
        );
      }, self.config.silentFailureTimeoutMs);

      self.pendingEvents.push({ eventInfo, timestamp, timerId });
    };

    // --- Clicks ---
    document.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      const tag = target.tagName.toLowerCase();

      const actionableTags = ["button", "a"];
      if (!actionableTags.includes(tag)) {
        self.debugLog("Ignored click on non-actionable element:", tag);
        return;
      }

      if (
        self.config.ignoreSelectors &&
        self.config.ignoreSelectors.some((sel) => target.matches(sel))
      ) {
        self.debugLog("Ignored click due to ignoreSelectors:", target);
        return;
      }

      if ((target as HTMLButtonElement).disabled) {
        self.debugLog("Click on disabled element — may be a silent failure");
      }

      const eventInfo = {
        type: "click",
        tag: target.tagName,
        text: target.innerText?.trim() || null,
        id: target.id || null,
        className: target.className || null,
        timestamp: new Date().toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
      };

      self.debugLog("Actionable click detected:", eventInfo);
      queueEvent(eventInfo);
    });

    // --- Form submissions ---
    document.addEventListener("submit", (e) => {
      const form = e.target as HTMLFormElement;

      if (
        self.config.ignoreSelectors &&
        self.config.ignoreSelectors.some((sel) => form.matches(sel))
      ) {
        self.debugLog("Ignored form due to ignoreSelectors:", form);
        return;
      }

      const eventInfo = {
        type: "form_submit",
        id: form.id || null,
        className: form.className || null,
        timestamp: new Date().toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
      };

      self.debugLog("Form submit detected:", eventInfo);
      queueEvent(eventInfo);
    });
  }

  public log(message: any) {
    this.sendLog({
      type: "log",
      payload: message,
      timestamp: new Date().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      }),
    });
  }
}

export function createSilentWatch(config: SilentWatchConfig) {
  return new SilentWatch(config);
}
