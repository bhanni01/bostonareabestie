import { ImageResponse } from "next/og";
import { site } from "@/config/site";

const { accentStrong: ACCENT_STRONG, paper: PAPER } = site.colors;

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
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
          borderRadius: 8,
          color: PAPER,
          fontSize: 24,
          fontWeight: 700,
          lineHeight: 1,
          paddingBottom: 3,
        }}
      >
        b
      </div>
    ),
    { ...size },
  );
}
