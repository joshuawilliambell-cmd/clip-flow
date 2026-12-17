import { AbsoluteFill, Img, useVideoConfig } from "remotion";
import type { VideoOrientation } from "@/lib/template";

type IntroThumbnailProps = {
  src: string;
  /** Landscape team card letterboxes on a portrait export canvas. */
  orientation?: VideoOrientation;
  /** Fake translucent play button, shown only while the thumbnail is up. */
  playButton?: boolean;
};

/** Full-frame opening card — shown only for the first second of the video. */
export function IntroThumbnail({
  src,
  orientation = "landscape",
  playButton = false,
}: IntroThumbnailProps) {
  const { width, height } = useVideoConfig();
  const size = Math.round(Math.min(width, height) * 0.22);
  return (
    <AbsoluteFill style={{ backgroundColor: "#FFD400", zIndex: 20 }}>
      <Img
        src={src}
        style={{
          width: "100%",
          height: "100%",
          objectFit: orientation === "portrait" ? "contain" : "cover",
        }}
      />
      {playButton ? (
        <AbsoluteFill
          style={{ alignItems: "center", justifyContent: "center" }}
        >
          <svg
            width={size}
            height={size}
            viewBox="0 0 100 100"
            style={{ filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.35))" }}
          >
            <circle
              cx="50"
              cy="50"
              r="47"
              fill="rgba(255,255,255,0.35)"
              stroke="rgba(255,255,255,0.85)"
              strokeWidth="3"
            />
            <polygon points="40,30 40,70 72,50" fill="rgba(255,255,255,0.9)" />
          </svg>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
}
