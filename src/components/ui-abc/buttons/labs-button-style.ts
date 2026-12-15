import { cn } from "@/lib/utils";

// Shared by the Labs category filters and controls inside the experiments.
export function labsButtonStyle(selected: boolean, className?: string) {
  return cn(
    "px-4 py-1.5 rounded-md border font-mono text-[10px] uppercase font-bold tracking-wide transition-all duration-200 cursor-pointer",
    selected
      ? "border-foreground/20 bg-foreground/70 text-background"
      : "border-foreground/10 text-muted-foreground hover:border-foreground/20 hover:text-foreground bg-background",
    className,
  );
}
