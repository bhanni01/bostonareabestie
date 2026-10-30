"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { readSignupEmail, rememberSignupEmail, withoutParam } from "@/lib/link-handoff";
import { ChatSignup } from "./chat-signup";

const noopSubscribe = () => () => {};

/**
 * Picks the email the chat starts with, without leaving it in the address bar. The landing form
 * hands it over in sessionStorage. An old link or a no-JavaScript submit brings `?email=`
 * instead (`serverEmail`): it is kept in sessionStorage, so a refresh still works, and removed
 * from the address bar, history and any later Referer.
 */
export function SignupEntry({ serverEmail, fallback }: { serverEmail: string; fallback: ReactNode }) {
  // null in the server HTML and during hydration, then the stored email or "".
  const handoff = useSyncExternalStore(noopSubscribe, readSignupEmail, () => null);

  useEffect(() => {
    const { pathname, search, hash } = window.location;
    if (!new URLSearchParams(search).has("email")) return;
    if (serverEmail) rememberSignupEmail(serverEmail);
    try {
      window.history.replaceState(window.history.state, "", withoutParam(pathname, search, hash, "email"));
    } catch {
      // No replaceState: the address keeps the email, as before this change.
    }
  }, [serverEmail]);

  if (!serverEmail && handoff === null) return fallback;
  const email = serverEmail || handoff || "";
  // Keyed so a handoff read after hydration starts the chat fresh with that email.
  return <ChatSignup key={email} initialEmail={email} />;
}
