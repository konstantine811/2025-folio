import { useState } from "react";
import { placeContentAtViewCenter } from "../editor-runtime";
import { CONTENT_ITEMS, type ContentItem } from "../level-objects";

export const CONTENT_DRAG_MIME = "application/x-level-kit-item";

const CATEGORIES: Array<ContentItem["category"] | "All"> = [
  "All",
  "Shapes",
  "Building",
  "Lights",
  "Models",
];

export function LevelContentBrowser() {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const items = CONTENT_ITEMS.filter((i) => category === "All" || i.category === category);

  return (
    <div className="flex h-full">
      <nav className="flex w-28 shrink-0 flex-col gap-0.5 border-r border-white/10 p-1.5">
        <p className="px-1.5 pb-1 text-[10px] font-semibold tracking-wide text-white/60 uppercase">
          Content
        </p>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`rounded px-1.5 py-1 text-left text-[11px] ${
              category === c ? "bg-sky-700/70 text-white" : "text-white/70 hover:bg-white/10"
            }`}
          >
            {c}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto p-2">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1.5">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              draggable
              title={`${item.label} — перетягніть у сцену або клікніть`}
              onDragStart={(e) => {
                e.dataTransfer.setData(CONTENT_DRAG_MIME, item.key);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => placeContentAtViewCenter(item.key)}
              className="group flex aspect-square flex-col items-center justify-center gap-1 rounded-md border border-white/10 bg-white/5 p-1 text-white/85 hover:border-sky-500/70 hover:bg-sky-900/40 active:cursor-grabbing"
            >
              <span className="text-2xl leading-none">{item.icon}</span>
              <span className="w-full truncate text-center text-[10.5px]">{item.label}</span>
              <span className="text-[9px] text-white/35">{item.category}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
