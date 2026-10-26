import { vi } from "vitest";

let ipCounter = 0;

/** A fresh x-forwarded-for value, so the module-level rate limiters never bleed across tests. */
export function freshIp(): string {
  ipCounter += 1;
  return `10.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

type PostOptions = {
  ip?: string;
  contentType?: string | null;
  headers?: Record<string, string>;
};

export function jsonRequest(url: string, body: unknown, opts: PostOptions = {}): Request {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return rawRequest(url, raw, opts);
}

export function rawRequest(url: string, raw: string, opts: PostOptions = {}): Request {
  const headers = new Headers(opts.headers);
  if (opts.contentType !== null) headers.set("content-type", opts.contentType ?? "application/json");
  headers.set("x-forwarded-for", opts.ip ?? freshIp());
  return new Request(url, { method: "POST", headers, body: raw });
}

/** Captures every console line the server code writes. */
export function captureLogs() {
  const lines: string[] = [];
  const push = (...args: unknown[]) => {
    lines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  };
  const spies = [
    vi.spyOn(console, "info").mockImplementation(push),
    vi.spyOn(console, "warn").mockImplementation(push),
    vi.spyOn(console, "error").mockImplementation(push),
    vi.spyOn(console, "log").mockImplementation(push),
  ];
  return {
    lines,
    text: () => lines.join("\n"),
    restore: () => spies.forEach((s) => s.mockRestore()),
  };
}
