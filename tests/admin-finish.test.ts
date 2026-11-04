import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { basic, fakeStore, PASSWORD } from "./admin-fakes";

const store = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/server/matching-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/matching-store")>();
  return { ...actual, getMatchingStore: () => store.current };
});

const route = await import("@/app/admin/finish/route.local");

const people = [
  { id: 3, email: "gabi@example.com", firstName: "Gabi", age: null, gender: null, meet: "everyone" },
  { id: 7, email: "mar@example.com", firstName: "Mar", age: null, gender: null, meet: "women" },
];

function post(fields: Record<string, string>) {
  return new Request("http://localhost/admin/finish", {
    method: "POST",
    headers: {
      authorization: basic(PASSWORD),
      "content-type": "application/x-www-form-urlencoded",
      "sec-fetch-site": "same-origin",
      host: "localhost",
    },
    body: new URLSearchParams(fields).toString(),
  });
}
const result = (res: Response) => new URL(res.headers.get("location") ?? "", "http://localhost").searchParams.get("result");

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
  vi.stubEnv("ADMIN_LOCAL", "1");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ id: "abc" }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /admin/finish", () => {
  it("sends one email per early signup, with the photo their answers pick", async () => {
    const s = fakeStore();
    s.listFinishProfile.mockResolvedValue(people);
    store.current = s;
    const res = await route.POST(post({ confirm: "1", expected: "2" }));
    expect(result(res)).toBe("finish_sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse(String(c[1]?.body)) as { to: string[]; html: string });
    expect(bodies.find((b) => b.to[0] === "gabi@example.com")?.html).toContain("bostonareabestie-walk.jpg");
    expect(bodies.find((b) => b.to[0] === "mar@example.com")?.html).toContain("bostonareabestie-friends.jpg");
    const keys = fetchMock.mock.calls.map((c) => new Headers(c[1]?.headers).get("idempotency-key"));
    expect(keys.sort()).toEqual(["finish-3", "finish-7"]);
  });

  it("never sends to someone another click already claimed", async () => {
    const s = fakeStore();
    s.listFinishProfile.mockResolvedValue(people);
    s.claimFinishProfile.mockResolvedValue(false);
    store.current = s;
    await route.POST(post({ confirm: "1", expected: "2" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("needs the checkbox and the count the page showed", async () => {
    const s = fakeStore();
    s.listFinishProfile.mockResolvedValue(people);
    store.current = s;
    expect(result(await route.POST(post({ expected: "2" })))).toBe("not_confirmed");
    expect(result(await route.POST(post({ confirm: "1", expected: "3" })))).toBe("count_mismatch");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("releases a person whose email Resend refused, so the next click retries", async () => {
    const s = fakeStore();
    s.listFinishProfile.mockResolvedValue([people[0]!]);
    store.current = s;
    fetchMock.mockImplementation(async () => new Response("{}", { status: 422 }));
    await route.POST(post({ confirm: "1", expected: "1" }));
    expect(s.releaseFinishProfile).toHaveBeenCalledWith(3);
  });
});
