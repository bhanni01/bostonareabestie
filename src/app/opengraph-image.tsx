import { ImageResponse } from "next/og";
import { site } from "@/config/site";
import { hero } from "@/content/landing";

// The hero's look: a flat deep sky panel, white type, a pink mark.
const { skyDeep: SKY_DEEP, accentStrong: ACCENT_STRONG, paper: PAPER } = site.colors;
const SOFT_SKY = "#9bdcf2";

export const alt = `${site.name}: ${hero.headline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: SKY_DEEP,
          color: PAPER,
        }}
      >
        <div style={{ display: "flex", fontSize: 36, fontWeight: 600, color: SOFT_SKY }}>
          {hero.kicker}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 112,
            fontWeight: 600,
            lineHeight: 0.95,
            letterSpacing: "-0.03em",
            maxWidth: 940,
          }}
        >
          {hero.headline}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 16,
                background: ACCENT_STRONG,
                color: PAPER,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 46,
                fontWeight: 700,
                paddingBottom: 6,
              }}
            >
              b
            </div>
            <div style={{ display: "flex", fontSize: 36, fontWeight: 700 }}>
              {site.name.toLowerCase()}
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 28, color: SOFT_SKY }}>{hero.microcopy}</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
