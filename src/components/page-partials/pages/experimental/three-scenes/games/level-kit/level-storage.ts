import type { LevelDocument } from "./level.types";

export const DRAFT_KEY = "level-kit:draft";

export function loadDraftLevel(): LevelDocument | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LevelDocument;
  } catch {
    return null;
  }
}

export function saveDraftLevel(doc: LevelDocument): void {
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify({ ...doc, updatedAt: new Date().toISOString() }),
  );
}

export function downloadLevelJson(doc: LevelDocument): void {
  const payload = { ...doc, updatedAt: new Date().toISOString() };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${doc.name.replace(/\s+/g, "-").toLowerCase() || "level"}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function parseLevelFile(file: File): Promise<LevelDocument> {
  const text = await file.text();
  const parsed = JSON.parse(text) as LevelDocument;
  if (parsed.version !== 1 || !Array.isArray(parsed.objects)) {
    throw new Error("Unsupported level file");
  }
  return parsed;
}
