import { useState } from "react";
import { editorRuntime, placeContentAtViewCenter } from "../editor-runtime";
import { CONTENT_ITEMS, type ContentItem } from "../level-objects";

export const CONTENT_DRAG_MIME = "application/x-level-kit-item";

const CATEGORIES: Array<ContentItem["category"] | "All"> = [
  "All",
  "Shapes",
  "Building",
  "Landscape",
  "Surfaces",
  "Lights",
  "Models",
  "Items",
];

export function LevelContentBrowser() {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const items = CONTENT_ITEMS.filter((i) => category === "All" || i.category === category);

  return (
    <div className="flex h-full">
      <nav className="flex w-28 shrink-0 overflow-y-auto flex-col gap-0.5 border-r border-border/20 p-1.5">
        <p className="px-1.5 pb-1 text-[10px] font-mono tracking-[0.15em] text-muted-foreground uppercase">
          Content
        </p>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`rounded px-1.5 py-1 text-left text-[11px] ${
              category === c ? "bg-primary/25 text-foreground" : "text-foreground/70 hover:bg-foreground/10"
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
                editorRuntime.dragContentKey = item.key;
              }}
              onDragEnd={() => {
                editorRuntime.dragContentKey = null;
                editorRuntime.preview = null;
              }}
              onClick={() => placeContentAtViewCenter(item.key)}
              className="group flex aspect-square flex-col items-center justify-center gap-1 rounded-md border border-border/20 bg-foreground/5 p-1 text-foreground/90 hover:border-primary/60 hover:bg-primary/10 active:cursor-grabbing"
            >
              {item.thumbnail
                ? <img className="h-10 w-full object-contain" draggable={false} src={item.thumbnail} alt="" />
                : <span className="text-2xl leading-none">{item.icon}</span>}
              <span className="w-full line-clamp-2 text-center text-[10.5px] leading-tight">{item.label}</span>
              <span className="text-[9px] text-muted-foreground/80">{item.category}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
