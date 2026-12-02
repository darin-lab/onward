// Training videos, server functions. See ./README.md.
import { createServerFn } from "@tanstack/react-start";
import type { TrainingState } from "@/training/types";

export const trainingState = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const d = (input ?? {}) as { team?: unknown };
    return { team: d.team === true };
  })
  .handler(async ({ data }): Promise<TrainingState> => {
    const s = await import("@/training/training.server");
    const { requireViewer } = await import("@/lib/board/darin.server");
    const viewer = await requireViewer();
    return s.buildState(await s.trainingSql(), viewer, data.team);
  });

/** For the Tools menu: never throws, so the menu still opens. */
export const trainingLeft = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ left: number; total: number } | null> => {
    try {
      const s = await import("@/training/training.server");
      const { currentViewer } = await import("@/lib/board/darin.server");
      const viewer = await currentViewer();
      if (!viewer) return null;
      return await s.leftFor(await s.trainingSql(), viewer.personId);
    } catch {
      return null;
    }
  },
);

export const trainingProgress = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const d = (input ?? {}) as { videoId?: unknown; furthest?: unknown; duration?: unknown };
    const videoId = typeof d.videoId === "string" ? d.videoId : "";
    if (!/^[\w-]{11}$/.test(videoId)) throw new Error("Unknown video");
    const furthest = Number(d.furthest);
    const duration = Number(d.duration);
    return {
      videoId,
      furthest: Number.isFinite(furthest) ? Math.max(0, Math.min(furthest, 6 * 3600)) : 0,
      duration: Number.isFinite(duration) ? Math.max(0, Math.min(duration, 6 * 3600)) : 0,
    };
  })
  .handler(async ({ data }) => {
    const s = await import("@/training/training.server");
    const { requireViewer } = await import("@/lib/board/darin.server");
    const viewer = await requireViewer();
    return s.saveProgress(await s.trainingSql(), viewer.personId, data.videoId, data.furthest, data.duration);
  });
