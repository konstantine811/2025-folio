import { Button } from "@/components/ui/button";
import SoundHoverElement from "@/components/ui-abc/sound-hover-element";
import { HoverStyleElement, SoundTypeElement } from "@/types/sound";
import { Play } from "lucide-react";
import { CSSProperties, RefObject } from "react";
import { MatrixTypewriter, SciFiHeroTitle } from "./sci-fi-typography";

type SciFiScrollOverlayProps = {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  onStart: () => void;
};

const titleLines = ["DIGITAL", "ARCHITECT"];

const systemVersion = "ВЕРСІЯ СИСТЕМИ: 1.0.114";

const heroDescription =
  "Перетворюю мільйони точок даних на інтерактивні 3D веб-проекти. Спеціалізуюся на WebGL, React Three Fiber та високопродуктивних картографічних системах.";

const projectStats = [
  { value: "12+", label: "WebGL сцен", tone: "cyan" },
  { value: "3D", label: "React Three Fiber", tone: "mint" },
  { value: "60fps", label: "інтерактивні карти", tone: "sky" },
] as const;

const statLabelNeonClass: Record<
  (typeof projectStats)[number]["tone"],
  string
> = {
  cyan: "text-cyan-300 drop-shadow-[0_0_10px_rgba(103,232,249,0.75)]",
  mint: "text-emerald-300 drop-shadow-[0_0_10px_rgba(110,231,183,0.7)]",
  sky: "text-sky-300 drop-shadow-[0_0_10px_rgba(125,211,252,0.75)]",
};

const ScrollGlyphs = () => (
  <div className="pointer-events-none absolute top-0 left-1/2 z-0 min-h-full w-screen max-w-none -translate-x-1/2 overflow-hidden opacity-20">
    {Array.from({ length: 8 }).map((_, index) => (
      <span
        key={index}
        className="absolute font-mono text-[10px] text-cyan-200/45"
        style={
          {
            left: `${(index * 37) % 100}%`,
            top: `${8 + ((index * 19) % 82)}%`,
          } as CSSProperties
        }
      >
        {index % 3 === 0 ? "0101" : index % 3 === 1 ? "SYS" : "R3F"}
      </span>
    ))}
  </div>
);

export const SciFiScrollOverlay = ({
  onStart,
}: SciFiScrollOverlayProps) => {
  return (
    <div className="sci-fi-overlay-enter relative min-h-[300vh] text-zinc-100">
      <div
        className="pointer-events-none absolute inset-0 left-1/2 z-0 w-screen max-w-none -translate-x-1/2"
        aria-hidden
      >
        <div className="absolute inset-0 bg-black/20" />
        <div className="sci-fi-scanline absolute inset-0 opacity-25" />
      </div>
      <ScrollGlyphs />

      <section className="relative z-10 flex min-h-[var(--sci-fi-viewport-height)] flex-col pt-12 pb-8">
        <div className="relative flex flex-1 flex-col px-5 sm:px-8 lg:px-[11vw]">
        <div className="flex items-start gap-6 font-mono text-[10px] tracking-[0.28em] text-zinc-500 sm:text-xs">
          <div className="mt-1 h-1 w-1 rounded-full bg-blue-400 shadow-[0_0_14px_rgba(96,165,250,0.9)]" />
          <div className="border-l border-white/10 pl-4 uppercase leading-relaxed sm:pl-5">
            {systemVersion}
          </div>
        </div>

        <div className="mt-auto w-full max-w-[1180px] pb-[10vh] pt-[14vh]">
          <SciFiHeroTitle lines={titleLines} label="Digital Architect" />

          <div className="mt-12 grid max-w-5xl gap-8 border-l border-white/10 pl-5 sm:ml-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:pl-8">
            <MatrixTypewriter text={heroDescription} />

            <div className="grid grid-cols-3 gap-3 sm:min-w-[360px]">
              {projectStats.map(({ value, label, tone }) => (
                <div key={label} className="border-t border-white/10 pt-3">
                  <div className="font-display text-2xl text-zinc-200">
                    {value}
                  </div>
                  <div
                    className={`mt-1 font-mono text-[9px] uppercase tracking-[0.22em] ${statLabelNeonClass[tone]}`}
                  >
                    {label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        </div>
      </section>

      <section className="relative z-10 flex min-h-[var(--sci-fi-viewport-height)] items-center px-5 py-24 sm:px-8 lg:px-[11vw]">
        <div className="grid w-full gap-12 lg:grid-cols-[minmax(0,0.72fr)_minmax(280px,0.28fr)]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.34em] text-cyan-200/70">
              selected systems
            </p>
            <h2 className="mt-5 max-w-4xl font-display text-5xl leading-[0.95] text-zinc-100 uppercase sm:text-7xl lg:text-8xl">
              spatial interfaces for data-heavy products
            </h2>
          </div>

          <div className="self-end border-l border-white/10 pl-6 font-mono text-xs leading-7 tracking-[0.18em] text-zinc-500 uppercase">
            3D dashboards, point-cloud visualisation, procedural worlds,
            realtime controls and cinematic product scenes.
          </div>
        </div>
      </section>

      <section className="relative z-10 flex min-h-[var(--sci-fi-viewport-height)] items-center justify-center px-5 py-24 sm:px-8 lg:px-[11vw]">
        <div className="max-w-xl text-center">
          <p className="font-mono text-xs uppercase tracking-[0.34em] text-zinc-500">
            interactive mode
          </p>
          <h2 className="mt-5 font-display text-5xl leading-none text-zinc-100 uppercase sm:text-7xl">
            enter the ship
          </h2>
          <p className="mx-auto mt-6 max-w-md font-mono text-xs leading-7 tracking-[0.18em] text-zinc-500 uppercase">
            Запусти сцену, щоб перейти від scroll-презентації до керування
            персонажем всередині sci-fi середовища.
          </p>

          <SoundHoverElement
            className="mt-8 inline-flex rounded-full"
            hoverTypeElement={SoundTypeElement.SELECT_2}
            hoverStyleElement={HoverStyleElement.quad}
          >
            <Button
              variant="default"
              className="h-12 cursor-pointer rounded-full bg-zinc-100 px-6 font-mono text-xs uppercase tracking-[0.22em] text-black hover:bg-cyan-200"
              onClick={onStart}
            >
              <Play className="mr-2 h-4 w-4 fill-current" />
              Play
            </Button>
          </SoundHoverElement>
        </div>
      </section>

      <style>{`
        .sci-fi-overlay-enter {
          animation: sci-fi-overlay-enter 0.85s ease-out both;
        }

        @keyframes sci-fi-overlay-enter {
          from {
            opacity: 0;
          }

          to {
            opacity: 1;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .sci-fi-overlay-enter {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
};
