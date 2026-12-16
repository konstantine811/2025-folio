export type Status = "success" | "failure" | "running";
export type Behavior<C> = (context: C) => Status;

export function condition<C>(check: (context: C) => boolean): Behavior<C> {
  return context => check(context) ? "success" : "failure";
}

// Reactive composites recheck earlier guards every tick, even when the
// previous tick stopped at a running child. All mutable state belongs to C.
export function sequence<C>(...children: Behavior<C>[]): Behavior<C> {
  return context => {
    for (const child of children) {
      const result = child(context);
      if (result !== "success") return result;
    }
    return "success";
  };
}

export function selector<C>(...children: Behavior<C>[]): Behavior<C> {
  return context => {
    for (const child of children) {
      const result = child(context);
      if (result !== "failure") return result;
    }
    return "failure";
  };
}
