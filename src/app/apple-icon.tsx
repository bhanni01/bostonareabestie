import { ImageResponse } from "next/og";
import { site } from "@/config/site";

const { accentStrong: ACCENT_STRONG, paper: PAPER } = site.colors;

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
          background: ACCENT_STRONG,
          color: PAPER,
          fontSize: 132,
          fontWeight: 700,
          lineHeight: 1,
          paddingBottom: 16,
        }}
      >
        b
      </div>
    ),
    { ...size },
  );
}
