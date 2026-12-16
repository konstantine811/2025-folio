
// The component the pilot types, then runs with ENTER. Power-on writes the
// portal from scratch; a later visit writes the retune hook for a new channel.
export type Mode = "power" | "retune";

export const programs: Record<Mode, { file: string; code: string[]; output: string[] }> = {
  power: {
    file: "open-portal.tsx",
    code: [
      'import { useEffect } from "react";',
      'import { usePortal } from "@obrii/rift";',
      "",
      "export function OpenPortal() {",
      "  const rift = usePortal({ deck: 3 });",
      "  useEffect(() => {",
      "    rift.charge(1.21);",
      "    return rift.open();",
      "  }, [rift]);",
      "  return null;",
      "}",
      "",
      "mount(<OpenPortal />);",
    ],
    output: ["rift.charge(1.21)   1.21 ГВт", "✓ ПОРТАЛ ВІДКРИТО  ·  ОБЕРИ СВІТ"],
  },
  retune: {
    file: "retune.tsx",
    code: [
      'import { useCallback } from "react";',
      'import { usePortal } from "@obrii/rift";',
      "",
      "export function useRetune() {",
      "  const rift = usePortal({ deck: 3 });",
      "  return useCallback((channel: number) => {",
      "    rift.release();",
      "    rift.align(rift.channels[channel]);",
      "  }, [rift]);",
      "}",
      "",
      "const retune = useRetune();",
      "retune(next);",
    ],
    output: ["rift.release()   канал вільний", "✓ КІЛЬЦЕ ГОТОВЕ  ·  ОБЕРИ СВІТ"],
  },
};

const syntax = {
  keyword: "#c9a8ff", call: "#8cc8ff", string: "#b4e2a0", number: "#f4b183",
  tag: "#7fe0d6", plain: "#e6e9e2", punctuation: "#8d9aa1",
};

const keywords = new Set(["import", "from", "export", "function", "const", "return", "null", "number"]);

const token = /(\s+)|("[^"]*")|(\d+(?:\.\d+)?)|(<\/?[A-Z][\w]*|\/>)|([A-Za-z_$][\w$]*)|(.)/g;

// Split each line into coloured runs once; typing only slices them.
function highlight(line: string) {
  const runs: { text: string; color: string }[] = [];
  for (const m of line.matchAll(token)) {
    const [text, space, string, number, tag, word] = m;
    const next = line[m.index + text.length];
    const color = space ? syntax.plain : string ? syntax.string : number ? syntax.number : tag ? syntax.tag
      : word ? keywords.has(word) ? syntax.keyword : next === "(" || /^use[A-Z]/.test(word) ? syntax.call : syntax.plain
      : syntax.punctuation;
    runs.push({ text, color });
  }
  return runs;
}

// The pilot types up to the last line; the visitor runs that call from the terminal.
export const sources = Object.fromEntries(Object.entries(programs).map(([mode, { code }]) => [mode, {
  lines: code.map(highlight),
  total: code.reduce((sum, line) => sum + line.length + 1, 0),
  pilot: code.slice(0, -1).reduce((sum, line) => sum + line.length + 1, 0),
}])) as Record<Mode, { lines: ReturnType<typeof highlight>[]; total: number; pilot: number }>;
