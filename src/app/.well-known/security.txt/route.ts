import { site } from "@/config/site";

// /.well-known/security.txt (RFC 9116): where to report a security problem. Rendered per request,
// so Expires is always a year ahead and never goes stale.

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export function securityTxt(now: Date): string {
  return [
    `Contact: mailto:${site.legal.email}`,
    `Expires: ${new Date(now.getTime() + YEAR_MS).toISOString()}`,
    "Preferred-Languages: en",
    `Canonical: ${new URL("/.well-known/security.txt", site.url).toString()}`,
    "",
  ].join("\n");
}

export function GET() {
  return new Response(securityTxt(new Date()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
