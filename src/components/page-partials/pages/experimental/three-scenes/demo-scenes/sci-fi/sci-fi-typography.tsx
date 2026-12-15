import { type CSSProperties, useEffect, useMemo, useState } from "react";
import "./sci-fi-typography.css";

const matrixTypeBaseMs = 26;
const matrixTypeStartDelayMs = 1100;
const matrixScrambleChars = "アイウエオカ01239$#%&<>[]{}|/\\";

const getMatrixTypeDelay = (char: string) => {
  if (char === "." || char === ",") return matrixTypeBaseMs * 5;
  if (char === " ") return matrixTypeBaseMs * 0.55;
  return matrixTypeBaseMs;
};

const slotDigits = ["7", "2", "9", "4", "0", "6", "3", "8"];
const dialFrames = 6;
const dialFrameMs = 115;

const letterWidths: Record<string, string> = {
  A: "0.62em",
  C: "0.58em",
  D: "0.61em",
  E: "0.52em",
  G: "0.61em",
  H: "0.6em",
  I: "0.34em",
  L: "0.48em",
  R: "0.58em",
  T: "0.55em",
};

const getSlotWidth = (letter: string) => letterWidths[letter] ?? "0.58em";

const DialLetter = ({
  letter,
  index,
  lineIndex,
}: {
  letter: string;
  index: number;
  lineIndex: number;
}) => {
  const frames = useMemo(
    () =>
      Array.from({ length: dialFrames }, (_, frameIndex) => {
        return slotDigits[
          (frameIndex + index + lineIndex * 2) % slotDigits.length
        ];
      }),
    [index, lineIndex],
  );
  const [displayValue, setDisplayValue] = useState(frames[0]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplayValue(letter);
      return;
    }
    const timers: number[] = [];
    const startDelay = lineIndex * 180 + index * 55;

    frames.forEach((frame, frameIndex) => {
      timers.push(
        window.setTimeout(() => {
          setDisplayValue(frame);
        }, startDelay + frameIndex * dialFrameMs),
      );
    });

    timers.push(
      window.setTimeout(() => {
        setDisplayValue(letter);
      }, startDelay + frames.length * dialFrameMs),
    );

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [frames, index, letter, lineIndex]);

  return displayValue;
};

export const MatrixTypewriter = ({
  text,
  startDelay = matrixTypeStartDelayMs,
  charsPerTick = 1,
}: {
  text: string;
  startDelay?: number;
  charsPerTick?: number;
}) => {
  const [visibleCount, setVisibleCount] = useState(0);
  const [scrambleChar, setScrambleChar] = useState("");
  const [isActive, setIsActive] = useState(false);
  const prefersReducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  useEffect(() => {
    if (prefersReducedMotion) {
      setVisibleCount(text.length);
      return;
    }

    const startTimer = window.setTimeout(() => setIsActive(true), startDelay);
    return () => window.clearTimeout(startTimer);
  }, [prefersReducedMotion, startDelay, text.length]);

  useEffect(() => {
    if (!isActive || prefersReducedMotion) return;
    if (visibleCount >= text.length) {
      setScrambleChar("");
      return;
    }

    let cancelled = false;
    const timers: number[] = [];
    const nextChar = text[visibleCount];
    const maxScrambleTicks = nextChar === " " ? 0 : 2;
    const pauseBefore =
      visibleCount === 0
        ? 0
        : getMatrixTypeDelay(text[visibleCount - 1] ?? " ");

    const schedule = (delay: number, fn: () => void) => {
      timers.push(window.setTimeout(fn, delay));
    };

    schedule(pauseBefore, () => {
      if (cancelled) return;

      let scrambleTicks = 0;

      const runScramble = () => {
        if (cancelled) return;

        if (scrambleTicks >= maxScrambleTicks) {
          setScrambleChar("");
          setVisibleCount((count) => count + charsPerTick);
          return;
        }

        const randomIndex = Math.floor(
          Math.random() * matrixScrambleChars.length,
        );
        setScrambleChar(matrixScrambleChars[randomIndex] ?? "0");
        scrambleTicks += 1;
        schedule(matrixTypeBaseMs * 0.85, runScramble);
      };

      runScramble();
    });

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [isActive, prefersReducedMotion, text, visibleCount, charsPerTick]);

  const typedText = text.slice(0, visibleCount);
  const isComplete = visibleCount >= text.length;

  if (prefersReducedMotion) {
    return (
      <p className="sci-fi-matrix-type max-w-2xl font-mono text-xs leading-7 tracking-[0.18em] uppercase sm:text-sm">
        {text}
      </p>
    );
  }

  return (
    <p
      className="sci-fi-matrix-type max-w-2xl font-mono text-xs leading-7 tracking-[0.18em] uppercase sm:text-sm"
      aria-label={text}
    >
      {typedText}
      {!isComplete && scrambleChar ? (
        <span className="sci-fi-matrix-scramble">{scrambleChar}</span>
      ) : null}
      <span className="sci-fi-matrix-cursor" aria-hidden>
        ▌
      </span>
    </p>
  );
};

const SlotWord = ({ word, lineIndex, autoPlay }: { word: string; lineIndex: number; autoPlay: boolean }) => {
  return (
    <span className="block whitespace-nowrap">
      {word.split("").map((letter, index) => (
        <span
          key={`${word}-${index}`}
          className="sci-fi-title-letter"
          style={{ "--slot-width": getSlotWidth(letter), "--slot-index": index } as CSSProperties}
        >
          <span className="sci-fi-dial-cell">
            {autoPlay ? <DialLetter letter={letter} index={index} lineIndex={lineIndex} /> : letter}
          </span>
        </span>
      ))}
    </span>
  );
};

export function SciFiHeroTitle({ lines, label = lines.join(" "), autoPlay = true }: {
  lines: string[];
  label?: string;
  autoPlay?: boolean;
}) {
  return (
    <h1
      className="sci-fi-hero-title font-display text-[clamp(3rem,10.3vw,9.5rem)] leading-[1.02] font-normal uppercase text-zinc-200"
      aria-label={label}
    >
      {lines.map((line, index) => (
        <SlotWord key={line} word={line} lineIndex={index} autoPlay={autoPlay} />
      ))}
    </h1>
  );
}
