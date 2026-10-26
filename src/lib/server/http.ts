import "server-only";

/** JSON response that no cache (browser, CDN) may store. Every API response uses it. */
export function reply<T>(status: number, body: T, headers?: HeadersInit): Response {
  const h = new Headers(headers);
  h.set("Cache-Control", "no-store");
  return Response.json(body, { status, headers: h });
}

/**
 * Handler for the methods a route doesn't support. Next's built-in 405 has no body
 * and no Cache-Control: no-store. Reading `request.headers` keeps Next from
 * prerendering the GET export at build time (cacheComponents would otherwise bake a
 * static 405 into the build output).
 */
export function methodNotAllowed(allow: string) {
  return function handler(request: Request): Response {
    void request.headers.get("accept");
    return reply(405, { ok: false, reason: "method_not_allowed" }, { Allow: allow });
  };
}
