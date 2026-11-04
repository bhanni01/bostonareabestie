import { ImageResponse } from "next/og";
import { LogoMark } from "@/components/brand/logo-mark";
import { site } from "@/config/site";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

// White rounded tile so the mark reads on light and dark browser tabs.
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
          background: site.colors.paper,
          borderRadius: 8,
        }}
      >
        <LogoMark size={30} />
      </div>
    ),
    { ...size },
  );
}
