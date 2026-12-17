export type TeamPhotoPronoun = "he" | "she" | "";

export type TeamPhoto = {
  id: string;
  /** Null until the employee uploads a headshot into this slot. */
  url: string | null;
  fileName: string;
  name: string;
  title: string;
  /** he / she for the teleprompter script. */
  pronoun: TeamPhotoPronoun;
  /** Short “things like…” phrase for the teleprompter script. */
  duties: string;
  department: string;
  startSeconds: number;
  durationSeconds: number;
  /** Optional YouTube id for a muted PIP video (preview); url is the poster. */
  youtubeId?: string | null;
};

export type SourceVideo = {
  url: string;
  fileName: string;
  durationSeconds: number;
  width: number;
  height: number;
};

export type MusicTrack = {
  id: string;
  label: string;
  src: string;
};

export type StudioStep = 1 | 2;

import type { PipSide, VideoOrientation } from "@/lib/template";

export type CompositionProps = {
  videoSrc: string;
  trimStartSeconds: number;
  durationInSeconds: number;
  photos: Array<{
    id: string;
    src: string;
    name: string;
    title: string;
    department: string;
    startSeconds: number;
    durationSeconds: number;
    youtubeId?: string | null;
  }>;
  pipSide: PipSide;
  /** Landscape 16:9 or portrait 4:3 — drives canvas size and PIP %. */
  orientation: VideoOrientation;
  /** Source frame size — used to keep PIP on the contain-fitted picture. */
  videoWidth: number;
  videoHeight: number;
  /** Optional Love's Team thumbnail shown for the first second. */
  introThumbnailSrc: string | null;
  introThumbnailEnabled: boolean;
  /** Override how long the thumbnail shows (rounded up to at least one frame). */
  introThumbnailSeconds?: number;
  /** Draw a fake play button over the thumbnail while it is showing. */
  introPlayButton?: boolean;
  videoVolume: number;
  musicSrc: string | null;
  musicVolume: number;
  musicEnabled: boolean;
};
