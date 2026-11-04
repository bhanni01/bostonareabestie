"use client"; // Replaces the root layout when it throws, so it brings its own <html> and styles.

import { site } from "@/config/site";
import { errorPage } from "@/content/landing";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const c = site.colors;
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: c.bg,
          color: c.ink,
          fontFamily: "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          textAlign: "center",
          padding: "1rem",
        }}
      >
        <title>{`${errorPage.globalTitle} · ${site.name}`}</title>
        <main>
          <h1 style={{ fontSize: "2rem", margin: 0 }}>{errorPage.heading}</h1>
          <p style={{ color: c.inkSoft, maxWidth: "28rem" }}>{errorPage.body}</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              marginTop: "1rem",
              border: 0,
              borderRadius: 999,
              padding: "0.75rem 1.5rem",
              background: c.accentStrong,
              color: c.paper,
              font: "inherit",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {errorPage.retryLabel}
          </button>
        </main>
      </body>
    </html>
  );
}
