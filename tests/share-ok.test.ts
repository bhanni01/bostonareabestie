import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeStore } from "./admin-fakes";
import { captureLogs, jsonRequest, rawRequest } from "./helpers";

vi.mock("@/lib/server/matching-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/matching-store")>()),
  getMatchingStore: vi.fn(),
}));

const { getMatchingStore } = await import("@/lib/server/matching-store");
const route = await import("@/app/api/share-ok/route");
const page = await import("@/app/share-ok/page");
const { SharePanel } = await import("@/components/share-ok/share-panel");
const { generateToken } = await import("@/lib/server/verification");
const { StoreWriteError } = await import("@/lib/server/store");

const URL_ = "http://localhost/api/share-ok";
let logs: ReturnType<typeof captureLogs>;
let store: ReturnType<typeof fakeStore>;

beforeEach(() => {
  store = fakeStore();
  vi.mocked(getMatchingStore).mockReturnValue(store);
  logs = captureLogs();
});
afterEach(() => logs.restore());

async function call(req: Request) {
  const res = await route.POST(req);
  return { res, body: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/share-ok", () => {
  it.each(["ok", "expired", "used", "invalid"] as const)("200 {status: %s}, hashing the token", async (status) => {
    store.consumeShareToken.mockResolvedValue(status);
    const { token, tokenHash } = generateToken();
    const { res, body } = await call(jsonRequest(URL_, { token }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, status });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(store.consumeShareToken).toHaveBeenCalledWith(tokenHash);
    expect(logs.text()).not.toContain(token);
    expect(logs.text()).not.toContain(tokenHash);
  });

  it.each([{}, { token: "short" }, { token: 7 }, { token: "a".repeat(44) }])("bad shape %j is invalid without the store", async (p) => {
    const { body } = await call(jsonRequest(URL_, p));
    expect(body).toEqual({ ok: true, status: "invalid" });
    expect(store.consumeShareToken).not.toHaveBeenCalled();
  });

  it("refuses non-JSON, big and broken bodies", async () => {
    expect((await route.POST(jsonRequest(URL_, { token: "x" }, { contentType: "text/plain" }))).status).toBe(415);
    expect((await route.POST(rawRequest(URL_, JSON.stringify({ token: "x".repeat(2000) })))).status).toBe(413);
    expect((await route.POST(rawRequest(URL_, "{nope"))).status).toBe(400);
  });

  it("503 without a store or when the store is unreachable", async () => {
    vi.mocked(getMatchingStore).mockReturnValueOnce(null);
    const { token } = generateToken();
    expect((await route.POST(jsonRequest(URL_, { token }))).status).toBe(503);
    store.consumeShareToken.mockRejectedValue(new StoreWriteError("supabase", undefined, "timeout"));
    const res = await route.POST(jsonRequest(URL_, { token }));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("30");
  });

  it("rate limits per IP", async () => {
    const ip = "10.77.0.1";
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await route.POST(jsonRequest(URL_, {}, { ip }))).status;
    expect(last).toBe(429);
  });

  it("answers GET with 405", async () => {
    expect(route.GET(new Request(URL_)).status).toBe(405);
  });
});

type AnyProps = Record<string, unknown> & { children?: ReactNode };

function walk(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const n of node) walk(n, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  const el = node as ReactElement<AnyProps>;
  out.push(el);
  if (typeof el.type === "function" && el.type !== SharePanel) {
    walk((el.type as (p: AnyProps) => ReactNode)(el.props), out);
  } else {
    walk(el.props.children, out);
  }
  return out;
}

describe("GET /share-ok", () => {
  it("is static: no request data, no props to the panel, no store calls", () => {
    vi.mocked(getMatchingStore).mockClear();
    expect(page.default.length).toBe(0);
    const els = walk(page.default());
    const panel = els.find((e) => e.type === SharePanel);
    expect(panel).toBeDefined();
    expect(Object.keys((panel?.props ?? {}) as object)).toEqual([]);
    expect(getMatchingStore).not.toHaveBeenCalled();
    expect(page.metadata.robots).toEqual({ index: false, follow: false });
    expect(page.metadata.referrer).toBe("no-referrer");
  });
});
