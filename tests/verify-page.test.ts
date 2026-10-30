// GET /verify must never consume a token: mail scanners prefetch every link in an email.
// Renders the server side of the page with every store and network path spied on. The page
// is static: the token is in the URL fragment, which never reaches the server.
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

describe("GET /verify", () => {
  it("is static: takes no request data, passes nothing to the panel, never touches the store or network", async () => {
    // No searchParams prop: the token lives in the URL fragment and is read in the browser.
    expect(page.default.length).toBe(0);
    const els = await render(page.default());
    const panel = els.find((e) => e.type === VerifyPanel);
    expect(panel?.props).toEqual({});
    expect(verification.getVerificationStore).not.toHaveBeenCalled();
    expect(verification.hashToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is noindex with a no-referrer policy", () => {
    expect(page.metadata.robots).toEqual({ index: false, follow: false });
    expect(page.metadata.referrer).toBe("no-referrer");
  });
});
