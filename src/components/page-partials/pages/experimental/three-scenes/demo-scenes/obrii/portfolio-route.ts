import type { TFunction } from "i18next";

// The same chapter identifies the projected shape, portfolio entries and pad.
// Allocate more of the existing walk to work with a longer story.
export type ProjectionKind = "frontend" | "dna" | "telemetry" | "terrain" | "globe" | "gamepad";

export type Chapter = {
  kind: ProjectionKind;
  metres: number;
} & ({
  title: string;
  skills: [string, string, string];
  work: string;
  study?: string;
} | {
  offer: "gamification";
  example: string;
});

export const chapters: Chapter[] = [
  {
    work: "computools", kind: "frontend", title: "Computools", metres: 3,
    skills: ["HTML / SCSS", "JavaScript", "Angular / TypeScript"],
  },
  {
    work: "ixlayer", study: "ixlayer_landing", kind: "dna", title: "ixlayer", metres: 3.4,
    skills: ["Vue.js", "Storybook", "Cypress"],
  },
  {
    work: "kernel", study: "dashboard_fields", kind: "telemetry", title: "Kernel", metres: 3.65,
    skills: ["Angular", "GPS", "NDVI"],
  },
  {
    work: "kernel", study: "passport_field", kind: "terrain", title: "Field Passport", metres: 3.25,
    skills: ["ArcGIS", "Raster tiles", "GIS"],
  },
  {
    work: "u_studio", study: "map_dream", kind: "globe", title: "DREAM", metres: 3.8,
    skills: ["React", "Mapbox GL", "D3.js"],
  },
  {
    offer: "gamification", example: "cubic_worlds", kind: "gamepad", metres: 3.05,
  },
];

export function chapterKey(chapter: Chapter) {
  return "portfolio.tour.chapters." + ("offer" in chapter ? chapter.offer : chapter.study ?? chapter.work);
}

export function chapterTitle(chapter: Chapter, t: TFunction) {
  if ("offer" in chapter) return t(chapterKey(chapter) + ".title");
  return chapter.study === "passport_field" ? t("portfolio.tour.passport") : chapter.title;
}

export function chapterCopy(chapter: Chapter, t: TFunction) {
  const key = chapterKey(chapter);
  return { topic: t(key + ".topic"), summary: t(key + ".summary") };
}

export function chapterSkills(chapter: Chapter, t: TFunction) {
  if ("skills" in chapter) return chapter.skills;
  const key = chapterKey(chapter);
  return [t(key + ".topic"), t(key + ".quests"), t(key + ".tours")];
}
