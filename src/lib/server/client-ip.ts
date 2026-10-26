import "server-only";

// Client IP for rate limiting. Never log the value.
//
// On Vercel (process.env.VERCEL === "1") the edge sets x-vercel-forwarded-for,
// x-real-ip and x-forwarded-for to the real client IP and overwrites anything the
// client sent. We checked this against production on 2026-10-25: 8 requests with
// different spoofed values in all three headers still hit 429 on the 6th.
//
// Self-hosted (`next start`), the route handler can't see the socket address, so
// we can only trust what the reverse proxy in front of it writes:
//   - x-real-ip, if the proxy sets it (nginx: `proxy_set_header X-Real-IP $remote_addr;`)
//   - else the LAST x-forwarded-for hop, the one the nearest proxy appended.
// With no proxy at all every header is client-controlled and the limiter is
// advisory only. Don't expose `next start` directly.
//
// IPv6 clients usually own a whole /64, so they're keyed by that prefix; otherwise
// one laptop could rotate through billions of addresses.

export function getClientIp(headers: Headers, onVercel = process.env.VERCEL === "1"): string {
  const candidates = onVercel
    ? [
        headers.get("x-vercel-forwarded-for")?.split(",")[0],
        headers.get("x-real-ip"),
        headers.get("x-forwarded-for")?.split(",")[0],
      ]
    : [headers.get("x-real-ip"), headers.get("x-forwarded-for")?.split(",").at(-1)];

  for (const raw of candidates) {
    const key = raw ? rateLimitAddress(raw) : null;
    if (key) return key;
  }
  return "unknown";
}

/** Normalizes one header value to a rate-limit key: IPv4 as is, IPv6 as its /64. Null if not an IP. */
export function rateLimitAddress(raw: string): string | null {
  let ip = raw.trim().toLowerCase();
  if (!ip || ip.length > 64) return null;

  // "[2001:db8::1]:443" or "203.0.113.7:8080"
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracketed?.[1]) ip = bracketed[1];
  else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(":"));

  // IPv4-mapped IPv6, e.g. "::ffff:203.0.113.7"
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mapped?.[1]) ip = mapped[1];

  if (isIpv4(ip)) return ip;
  const prefix = ipv6Prefix64(ip.split("%")[0] ?? "");
  return prefix;
}

function isIpv4(ip: string): boolean {
  const parts = ip.split(".");
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

function ipv6Prefix64(ip: string): string | null {
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  let groups: string[];
  if (halves.length === 2) {
    const tail = halves[1] ? halves[1].split(":") : [];
    const fill = 8 - head.length - tail.length;
    if (fill < 1) return null;
    groups = [...head, ...Array<string>(fill).fill("0"), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return `${groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(":")}::/64`;
}
