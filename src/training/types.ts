// Training videos: Tools > Training. See ./README.md.

export const PLAYLIST_ID = "PLAPHFVUimC7mpBHeOgxGXtQH3BWwewjBp";

/** A video counts as watched once 90% of it has been played through. */
export const WATCHED_SHARE = 0.9;

export type TrainingVideo = { id: string; title: string; seconds: number };

/**
 * The playlist as of Dec 1, 2026, each video once (the playlist lists six of
 * them twice). Used whenever YouTube can't be read; the server refreshes the
 * list from the playlist itself so new videos appear on their own.
 */
export const FALLBACK_VIDEOS: TrainingVideo[] = [
  { id: "0hOZLk3BXlE", title: "Driven Auto Care Onboarding Series 1: Introduction to Driven Auto Care", seconds: 1005 },
  { id: "WgMFYZIssmw", title: "Driven Auto Care Onboarding Series: Every Car Process", seconds: 692 },
  { id: "qgTPqL50daY", title: "Confidence Inspection Demo - November 2026", seconds: 745 },
  { id: "7tHRRUeEMuA", title: "Driven Auto Care Onboarding Series: Our Diagnostic Process", seconds: 1730 },
  { id: "Y3iNwP2kzDs", title: "Driven Auto Care Training for Managers: Customer Communication", seconds: 1398 },
  { id: "wDrmO75yWLY", title: "Manager Training: Delivering the DAC Customer Experience", seconds: 1961 },
  { id: "txtOoCxkTrA", title: "Driven Auto Care Onboarding Series: Metrics for Managers", seconds: 1675 },
  { id: "BzI1kIZ-dC0", title: "Driven Auto Care Performance Standards Training", seconds: 700 },
  { id: "NyMxJ6gl7cw", title: "Driven Auto Care Loaner Car Training", seconds: 1234 },
  { id: "btDl4oRyp_w", title: "Driven Auto Care Manager Training: Personnel 101", seconds: 2264 },
  { id: "_2UIt67wbCA", title: "Driven Auto Care Onboarding Series: Accessing and Updating Service Clocks", seconds: 191 },
  { id: "3ZY5jkbvJQs", title: "Oil Change Stickers - Training", seconds: 191 },
  { id: "WwdFp05-eqU", title: "Manager Training: How to Complete the Service History Review", seconds: 611 },
];

export type MyProgress = {
  videoId: string;
  furthest: number;
  watched: boolean;
};

export type TrainingState = {
  videos: TrainingVideo[];
  mine: MyProgress[];
  /** Only for Darin and Arun: everyone's counts, by shop. */
  team: TeamPerson[] | null;
};

export type TeamPerson = {
  id: string;
  name: string;
  role: "owner" | "manager" | "technician";
  shopName: string;
  watched: number;
  lastWatched: string | null;
};
