import { ImageResponse } from "next/og";

export const alt = "Pearl — Personal workspace for thinking, research, writing, and life admin.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 84px",
          background: "#0B0B0C",
          color: "#F7F7F8",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "22px",
              background:
                "radial-gradient(circle at 35% 30%, #FFFFFF 0%, #D9DCE3 55%, #8D92A0 100%)",
            }}
          />
          <span
            style={{
              fontSize: "28px",
              fontWeight: 600,
              letterSpacing: "-0.02em",
            }}
          >
            Pearl
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            maxWidth: "900px",
          }}
        >
          <div
            style={{
              fontSize: "64px",
              fontWeight: 600,
              lineHeight: 1.08,
              letterSpacing: "-0.035em",
            }}
          >
            One calm home base for thinking, making, and life admin.
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#A1A4AE",
              lineHeight: 1.4,
            }}
          >
            Chat, research, writing, projects, encrypted wiki, specialists, and finances — with you in control.
          </div>
        </div>

        <div
          style={{
            fontSize: "20px",
            color: "#6E717C",
            letterSpacing: "0.02em",
          }}
        >
          pearl.diy
        </div>
      </div>
    ),
    size,
  );
}
