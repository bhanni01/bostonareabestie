import "server-only";

/**
 * True for `application/json`, with or without parameters, as long as any charset
 * is UTF-8 (the only encoding we decode). A substring check is not enough:
 * "text/plain; x=application/json" is a CORS-simple type, so a cross-site page
 * could send it without a preflight.
 */
export function isJsonContentType(header: string | null): boolean {
  if (!header) return false;
  const [essence, ...params] = header.split(";");
  if (essence?.trim().toLowerCase() !== "application/json") return false;
  for (const p of params) {
    const [name, value] = p.split("=");
    if (name?.trim().toLowerCase() === "charset") {
      const cs = (value ?? "").trim().replace(/^"|"$/g, "").toLowerCase();
      if (cs !== "utf-8" && cs !== "utf8") return false;
    }
  }
  return true;
}

export type JsonBodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413 };

/**
 * Reads a JSON body with a hard byte cap. Checks Content-Length first, then counts bytes
 * while streaming, because clients can omit or lie about the header. Route handlers have no
 * built-in body limit in Next 16.
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<JsonBodyResult> {
  // A missing or non-numeric Content-Length is fine: the streaming count below is the
  // real limit. The header only lets us refuse early.
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413 };
  if (!request.body) return { ok: false, status: 400 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return { ok: false, status: 413 };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400 };
  }
}
