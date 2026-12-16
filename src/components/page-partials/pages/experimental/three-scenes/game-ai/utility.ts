/** Zero disables an action. Ties keep the current action, then declaration order. */
export function chooseAction<Action extends string>(scores: Record<Action, number>, current: Action): Action {
  let best = current;
  for (const action in scores) {
    if (scores[action] > scores[best]) best = action;
  }
  return best;
}

/** Per-agent memory. Use simulation seconds so a pause cannot consume a cooldown. */
export class ActionMemory<Action extends string> {
  private readonly started = new Map<Action, number>();

  start(action: Action, now: number) {
    this.started.set(action, now);
  }

  elapsed(action: Action, now: number) {
    return now - (this.started.get(action) ?? -Infinity);
  }
}
