import { ImageResponse } from "next/og";
import { LogoMark } from "@/components/brand/logo-mark";
import { site } from "@/config/site";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

// iOS applies its own corner mask, so the square stays full-bleed.
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: site.colors.paper,
        }}
      >
        <LogoMark size={150} />
      </div>
    ),
    { ...size },
  );
}
