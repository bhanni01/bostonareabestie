"use client";

import { useCallback, useEffect, useRef } from "react";
import { TURNSTILE_SCRIPT_URL, TURNSTILE_SITE_KEY, type TurnstileAction } from "@/lib/turnstile";

// Browser side of the Turnstile bot check. The form renders an empty <div ref={containerRef}/>;
// the widget lives there, invisible unless Cloudflare needs the person to click something.
// Call getToken() right before posting: it runs the challenge then (execution "execute"), so the
// token is fresh even after a long chat (tokens last 300 s and work once).
//
// getToken never throws and never hangs: it resolves null when there is no site key, the script
// won't load (a blocker, no network), the widget errors or times out, or nothing happens in 60 s.
// The form posts anyway and the server decides (src/lib/server/turnstile.ts).

type TurnstileApi = {
  render(container: HTMLElement, options: Record<string, unknown>): string | null | undefined;
  execute(container: HTMLElement): void;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Long enough for an interactive challenge, short enough that a stuck widget can't hang the form. */
const TOKEN_GUARD_MS = 60_000;

let loading: Promise<TurnstileApi | null> | null = null;

/** Loads Cloudflare's script once per page. Resolves null (and allows a later retry) if it fails. */
function loadTurnstile(): Promise<TurnstileApi | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve(window.turnstile ?? null);
    script.onerror = () => {
      script.remove();
      loading = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });
  return loading;
}

type WidgetState = {
  id: string | null;
  /** True once a token was handed out: the next getToken() resets the widget first. */
  used: boolean;
  /** The getToken() call waiting for a callback, if any. */
  pending: ((token: string | null) => void) | null;
};

export function useTurnstile(action: TurnstileAction) {
  const containerRef = useRef<HTMLDivElement>(null);
  const state = useRef<WidgetState>({ id: null, used: false, pending: null });

  const settle = useCallback((token: string | null) => {
    const pending = state.current.pending;
    state.current.pending = null;
    pending?.(token);
  }, []);

  /** Renders the widget into the container once. Returns false if it can't. */
  const ensureWidget = useCallback(
    (api: TurnstileApi, el: HTMLElement): boolean => {
      const s = state.current;
      if (s.id) return true;
      try {
        s.id =
          api.render(el, {
            sitekey: TURNSTILE_SITE_KEY,
            action,
            execution: "execute",
            appearance: "interaction-only",
            size: "flexible",
            "response-field": false,
            callback: (token: unknown) => settle(typeof token === "string" ? token : null),
            "error-callback": () => {
              settle(null);
              // Tell Turnstile the error is handled, so it doesn't throw it to the console.
              return true;
            },
            "timeout-callback": () => settle(null),
          }) ?? null;
      } catch {
        s.id = null;
      }
      return s.id !== null;
    },
    [action, settle],
  );

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    const s = state.current;
    let cancelled = false;
    void loadTurnstile().then((api) => {
      const el = containerRef.current;
      if (!cancelled && api && el) ensureWidget(api, el);
    });
    // Unmount, or Cache Components hiding the route: drop the widget and release any waiter.
    return () => {
      cancelled = true;
      if (s.id) {
        try {
          window.turnstile?.remove(s.id);
        } catch {
          // Already gone.
        }
      }
      s.id = null;
      s.used = false;
      settle(null);
    };
  }, [ensureWidget, settle]);

  const getToken = useCallback(async (): Promise<string | null> => {
    if (!TURNSTILE_SITE_KEY) return null;
    const api = await loadTurnstile();
    const el = containerRef.current;
    if (!api || !el || !ensureWidget(api, el)) return null;
    const s = state.current;
    settle(null);
    return new Promise<string | null>((resolve) => {
      const guard = setTimeout(() => settle(null), TOKEN_GUARD_MS);
      s.pending = (token) => {
        clearTimeout(guard);
        resolve(token);
      };
      try {
        if (s.used && s.id) api.reset(s.id);
        s.used = true;
        api.execute(el);
      } catch {
        settle(null);
      }
    });
  }, [ensureWidget, settle]);

  return { containerRef, getToken };
}
