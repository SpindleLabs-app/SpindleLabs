// @fission/video: the Video workspace (VideoLab). PLACEHOLDER: nothing here works yet.
//
// A simple video editor for build videos, product clips and tutorials: one
// timeline whose main track closes gaps by itself, overlays and audio below,
// trim and split, text, transitions, music, and MP4 export, all in the
// browser (nothing is uploaded). Its own clips come live from the other
// workspaces: a part turning, the part building itself feature by feature,
// the print preview as a time-lapse, a TestLab result, a laser job's path.
// The plan, its order and every substep's test plan: docs/progress/video.md.
// The page turns on with its own switch from F4s; until then, this.

import type { WorkspacePlugin } from "@fission/core";
import { showPlaceholder, workspaceEta } from "@fission/ui";

const summary = "Simple video editing: trim, text, transitions and music, with clips made live from your designs, prints and tests.";

/** DRAFT: one clip on a track. Media is referenced by its fingerprint, never copied into the project. */
export interface Clip {
  id: string;
  /** The media's fingerprint, or the id of a live clip from another workspace. */
  source: { kind: "media"; fingerprint: string } | { kind: "linked"; workspace: "design" | "slice" | "simulate" | "laser" | "image" | "layout" | "render"; id: string };
  /** Source in and out and timeline start, in flicks (705,600,000 a second, whole numbers only). */
  sourceIn: number;
  sourceOut: number;
  start: number;
}

/** DRAFT: one sequence (a video being edited). */
export interface Sequence {
  id: string;
  /** Frame rate as a fraction, e.g. 30000/1001, never 29.97. */
  rate: { num: number; den: number };
  width: number;
  height: number;
  tracks: { kind: "main" | "overlay" | "audio"; clips: Clip[] }[];
}

/** Writes a sequence as an MP4 file. Not implemented yet. */
export function exportMp4(_sequence: Sequence): Uint8Array {
  throw new Error("not implemented");
}

export const videoWorkspace: WorkspacePlugin = {
  id: "video",
  title: "VideoLab",
  summary,
  status: "placeholder",
  representations: { produces: [], accepts: [] },
  commands: [],
  mount(ctx) {
    showPlaceholder(ctx.properties, {
      eta: workspaceEta("video"),
      title: "VideoLab",
      summary,
      plans: [
        "One simple timeline: clips end to end, with pictures and text above and music below",
        "Split, trim, move and delete, every edit undoable",
        "Text, transitions and fades, and music with its own volume",
        "Clips made live from your project: a part turning, the part building itself step by step, the print preview as a time-lapse, a TestLab result, a laser job",
        "MP4 export straight from the browser, with nothing uploaded",
      ],
      startsAfter: "now, one small step at a time beside the CAD work",
    });
    return { unmount: () => ctx.properties.replaceChildren() };
  },
};

export { VideoError, type VideoErrorCode } from "./errors.ts";
export * from "./time.ts";
export * from "./mp4/index.ts";
