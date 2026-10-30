import { adminChallenge, checkAdminAuth } from "@/lib/server/admin-auth";
import { methodNotAllowed } from "@/lib/server/http";
import { getSupabaseStore, logServer, storeErrorFields } from "@/lib/server/store";

// GET /admin/file?id=42&name=photo-1.jpg: one face-check image from the private bucket, for the
// owner only. The name must be a photo or selfie file name, so this can't read anything else.

const FILE_NAME = /^(?:photo-[1-3]|selfie-[1-9]-(?:straight|left|right))\.jpg$/;

function notFound() {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const auth = checkAdminAuth(request.headers);
  if (!auth.ok) return adminChallenge(auth.reason);

  const params = new URL(request.url).searchParams;
  const id = Number(params.get("id"));
  const name = params.get("name") ?? "";
  if (!Number.isSafeInteger(id) || id < 1 || !FILE_NAME.test(name)) return notFound();

  const store = getSupabaseStore();
  if (!store) return notFound();
  try {
    const bytes = await store.getFaceFile(`${id}/${name}`);
    if (!bytes) return notFound();
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (err) {
    logServer("error", "admin_file_failed", storeErrorFields(err));
    return new Response("Couldn't load the file", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

const notAllowed = methodNotAllowed("GET");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
