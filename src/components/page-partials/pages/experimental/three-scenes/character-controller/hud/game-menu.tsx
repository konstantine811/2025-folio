import { useTranslation } from "react-i18next";
import { Menu } from "lucide-react";
import { DeckButton } from "../../demo-scenes/obrii/hud/deck-button";
import { DeckLanguage } from "../../demo-scenes/obrii/hud/deck-language";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type MenuKey = { keys: string[]; label: string };
export type MenuItemAction = { key?: string; label: string; onClick: () => void; active?: boolean };
export type MenuItem = { id: string; name: string; state: string; actions?: MenuItemAction[] };

type Tab = "items" | "keys" | "settings";
const TABS: Tab[] = ["items", "keys", "settings"];

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-6 min-w-6 place-items-center rounded-[4px] border border-white/15 bg-white/10 px-1.5 font-mono text-[11px] font-semibold text-white">
      {children}
    </kbd>
  );
}

/** The button that opens the menu, for the HUD (and touch screens). */
export function GameMenuButton({ onClick, open, hotkey = "Tab" }: { onClick: () => void; open: boolean; hotkey?: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  return (
    <DeckButton className="game-menu-trigger" aria-expanded={open} aria-keyshortcuts={hotkey}
      aria-label={t("menu")} onClick={onClick}>
      <Menu size={15} aria-hidden /><span>{t("menu")}</span><Kbd>{hotkey}</Kbd>
    </DeckButton>
  );
}

/**
 * Game menu: what the player carries, every key, settings. Opened with Tab
 * (useGameMenu) or the HUD button; the scene pauses its controls while open.
 */
export function GameMenu({
  open,
  onClose,
  items,
  keys,
  settings,
}: {
  open: boolean;
  onClose: () => void;
  items: MenuItem[];
  keys: MenuKey[];
  settings?: ReactNode;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const [tab, setTab] = useState<Tab>("items");
  if (!open) return null;
  // a portal: HUD bars use backdrop-filter, which would trap a fixed overlay inside them
  return createPortal(
    <div
      className="pointer-events-auto fixed inset-0 z-[60] grid place-items-center bg-black/45 p-4 backdrop-blur-[2px]"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={t("menuLabel")}
    >
      <div className="w-full max-w-[460px] rounded-xl border border-white/12 bg-[#0c0d10]/92 font-mono text-white shadow-2xl">
        <div className="flex items-center gap-1 border-b border-white/10 p-1.5">
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-pressed={tab === id}
              className={`rounded-md px-1.5 sm:px-3 py-2 text-[10px] sm:text-[11px] tracking-[0.06em] uppercase ${tab === id ? "bg-white/12 text-white" : "text-white/55 hover:text-white/85"}`}
            >
              {t(id)}
            </button>
          ))}
          <button type="button" aria-label={t("close")} onClick={onClose} className="ml-auto flex items-center gap-2 px-2 text-[11px] text-white/55 hover:text-white">
            <Kbd>Esc</Kbd>
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-3 text-[12px]">
          {tab === "items" &&
            (items.length ? (
              <ul className="flex flex-col gap-2">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2.5">
                    <div className="mr-auto">
                      <div className="text-[13px] text-white">{t(item.name)}</div>
                      <div className="text-[11px] text-white/50">{t(item.state)}</div>
                    </div>
                    {item.actions?.map((a) => (
                      <button
                        key={a.label}
                        type="button"
                        onClick={a.onClick}
                        aria-pressed={a.active}
                        className={`flex items-center gap-2 rounded-md border border-white/12 py-1 pr-2.5 pl-1 text-[11px] uppercase hover:bg-white/10 ${a.active ? "bg-white/12" : ""}`}
                      >
                        {a.key && <Kbd>{a.key}</Kbd>}
                        {t(a.label)}
                      </button>
                    ))}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-white/45">{t("empty")}</p>
            ))}

          {tab === "keys" && (
            <ul className="grid gap-1.5">
              {keys.map((k) => (
                <li key={k.label} className="flex items-center gap-3 py-0.5">
                  <span className="flex min-w-[112px] flex-wrap gap-1">
                    {k.keys.map((key) => (
                      <Kbd key={key}>{key.startsWith("$") ? t(key.slice(1)) : key}</Kbd>
                    ))}
                  </span>
                  <span className="text-white/75">{t(k.label)}</span>
                </li>
              ))}
            </ul>
          )}

          {tab === "settings" && <>
            <div className="flex items-center justify-between gap-3 p-3">
              <span>{t("language")}</span><DeckLanguage />
            </div>
            {settings}
          </>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
