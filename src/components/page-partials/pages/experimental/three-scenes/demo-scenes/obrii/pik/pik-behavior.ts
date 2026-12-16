import { condition, selector, sequence, type Behavior } from "../../../game-ai/behavior-tree";
import { alarmPostFor, type CompanionTrail } from "./companion-trail";

export type PikAction = "explore" | "follow" | "alarm" | "reader" | "portal";
export type PikStep = "walk" | "inspect" | "follow" | "yield" | "lead" | "wait" | "terminal" | "turn" | "point" | "lower";
type Point = { x: number; z: number };
type Tick = {
  brain: { action: PikAction; step: PikStep };
  path: CompanionTrail;
  destination?: Point;
  pilot: Point;
  intent: Point;
  now: number;
  elapsed: number;
  dt: number;
  hatchClosed: boolean;
};

const hold = (step: PikStep): Behavior<Tick> => ({ brain }) => {
  brain.step = step;
  return "running";
};

// Both branches take exactly one physics step. Read arrival, waiting and
// yielding afterwards so a reversal can interrupt a gesture on that same step.
const move: Behavior<Tick> = ({ path, pilot, intent, dt, now, hatchClosed }) => {
  path.follow(pilot.x, pilot.z, dt, now, hatchClosed, intent.x, intent.z);
  return "success";
};
const giveWay = sequence<Tick>(condition(t => t.path.yielding > 0), hold("yield"));

const emergency = sequence<Tick>(
  condition(t => t.brain.action === "alarm"),
  ({ path, pilot }) => {
    path.goal = alarmPostFor(pilot, path.goal);
    return "success";
  },
  move,
  selector(
    giveWay,
    sequence(condition(t => t.path.arrived), hold("terminal")),
    sequence(condition(t => t.path.waiting), hold("wait")),
    hold("lead"),
  ),
);

export const gestureSeconds = 3;
function until(step: PikStep, end: number): Behavior<Tick> {
  const run = hold(step);
  return t => t.elapsed < end ? run(t) : "success";
}

const hint = sequence<Tick>(
  condition(t => t.brain.action === "reader" || t.brain.action === "portal"),
  until("turn", .4),
  until("point", gestureSeconds - .45),
  hold("lower"),
);

export const tickPik = selector<Tick>(
  emergency,
  sequence(
    condition(t => t.brain.action === "explore" && !!t.destination),
    t => {
      t.path.goal = t.destination;
      return "success";
    },
    move,
    selector(giveWay, sequence(condition(t => t.path.arrived), hold("inspect")), hold("walk")),
  ),
  sequence(
    ({ path }) => {
      path.goal = undefined;
      return "success";
    },
    move,
    selector(giveWay, hint, hold("follow")),
  ),
);
