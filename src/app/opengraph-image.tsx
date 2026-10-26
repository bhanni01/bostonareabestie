import { ImageResponse } from "next/og";
import { site } from "@/config/site";
import { hero } from "@/content/landing";

const { bg: BG, ink: INK, inkSoft: INK_SOFT, accentStrong: ACCENT_STRONG, paper: PAPER } = site.colors;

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
          background: BG,
          backgroundImage: `repeating-linear-gradient(135deg, rgba(74,22,34,0.04) 0px, rgba(74,22,34,0.04) 1px, transparent 1px, transparent 8px)`,
          color: INK,
        }}
      >
        <div style={{ display: "flex", fontSize: 36, color: ACCENT_STRONG, fontStyle: "italic" }}>
          {hero.kicker}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 112,
            fontWeight: 700,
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
          <div style={{ display: "flex", fontSize: 28, color: INK_SOFT }}>{hero.microcopy}</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
