import type { Metadata } from "next";
import { FaceCheckShell } from "@/components/face-check/page-shell";
import { SelfiePanel } from "@/components/face-check/selfie-panel";
import { site } from "@/config/site";
import { selfiePage } from "@/content/face-check";

// Step two of the face check, after /photos. Static shell: the panel reads the face-check token
// from sessionStorage after hydration and only asks for the camera when the person taps the button.
// This is the one route where Permissions-Policy allows the camera (next.config.ts).

export const metadata: Metadata = {
  title: `${selfiePage.title} · ${site.name}`,
  robots: { index: false, follow: false },
  alternates: { canonical: "/selfie" },
};

export default function SelfiePage() {
  return (
    <FaceCheckShell>
      <SelfiePanel />
    </FaceCheckShell>
  );
}
