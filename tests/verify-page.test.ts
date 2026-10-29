// GET /verify must never consume a token: mail scanners prefetch every link in an email.
// Renders the server side of the page (the page and its Suspense child) with every store
// and network path spied on, and checks the token never leaves the URL.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/verification", () => ({
  getVerificationStore: vi.fn(),
  issueVerification: vi.fn(),
  hashToken: vi.fn(),
}));

const page = await import("@/app/verify/page");
const { VerifyPanel } = await import("@/components/verify/verify-panel");
const verification = await import("@/lib/server/verification");
const { generateToken } = await vi.importActual<typeof import("@/lib/server/verification")>(
  "@/lib/server/verification",
);

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

type AnyProps = Record<string, unknown> & { children?: ReactNode };

/** Walks a server element tree, calling function components (async ones too). */
async function render(node: ReactNode, out: ReactElement[] = []): Promise<ReactElement[]> {
  if (Array.isArray(node)) {
    for (const n of node) await render(n, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  const el = node as ReactElement<AnyProps>;
  out.push(el);
  if (typeof el.type === "function" && el.type !== VerifyPanel) {
    const rendered = await (el.type as (p: AnyProps) => ReactNode | Promise<ReactNode>)(el.props);
    await render(rendered, out);
  } else {
    await render(el.props.children, out);
    if (isValidElement(el.props.fallback)) await render(el.props.fallback, out);
  }
  return out;
}

async function renderWith(params: Record<string, string | string[] | undefined>) {
  const tree = page.default({ searchParams: Promise.resolve(params) });
  return render(tree);
}

describe("GET /verify", () => {
  it("renders a button for a well-formed token without touching the store or network", async () => {
    const { token } = generateToken();
    const els = await renderWith({ token });
    const panel = els.find((e) => e.type === VerifyPanel);
    expect(panel?.props).toEqual({ hasToken: true });
    // The token is not passed anywhere in the server tree (so not in HTML or RSC payload).
    const strings: string[] = [];
    for (const e of els) {
      for (const [k, v] of Object.entries(e.props as AnyProps)) {
        if (k === "searchParams") continue; // the request itself, only awaited server side
        if (typeof v === "string") strings.push(v);
        if (typeof v === "boolean" || typeof v === "number") strings.push(String(v));
      }
    }
    expect(strings.join("\n")).not.toContain(token);
    expect(verification.getVerificationStore).not.toHaveBeenCalled();
    expect(verification.hashToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([{}, { token: "short" }, { token: ["a", "b"] }])("hasToken=false for %j", async (params) => {
    const els = await renderWith(params);
    expect(els.find((e) => e.type === VerifyPanel)?.props).toEqual({ hasToken: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is noindex with a no-referrer policy", () => {
    expect(page.metadata.robots).toEqual({ index: false, follow: false });
    expect(page.metadata.referrer).toBe("no-referrer");
  });
});
