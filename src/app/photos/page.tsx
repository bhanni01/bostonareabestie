import type { Metadata } from "next";
import { FaceCheckShell } from "@/components/face-check/page-shell";
import { PhotosPanel } from "@/components/face-check/photos-panel";
import { site } from "@/config/site";
import { photosPage } from "@/content/face-check";

// Step one of the face check, reached from /verify. Static shell: the panel reads the face-check
// token from sessionStorage after hydration, so nothing here depends on the request.

export const metadata: Metadata = {
  title: `${photosPage.title} · ${site.name}`,
  robots: { index: false, follow: false },
  alternates: { canonical: "/photos" },
};

export default function PhotosPage() {
  return (
    <FaceCheckShell>
      <PhotosPanel />
    </FaceCheckShell>
  );
}
