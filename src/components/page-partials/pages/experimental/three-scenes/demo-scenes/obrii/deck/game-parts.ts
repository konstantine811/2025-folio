import { lazy } from "react";

// One chunk for the physics world and everything that requires its context.
const game = () => import("./play-world");
export const PlayWorld = lazy(() => game().then(m => ({ default: m.PlayWorld })));
export const DeckColliders = lazy(() => game().then(m => ({ default: m.DeckColliders })));
export const Companion = lazy(() => game().then(m => ({ default: m.Companion })));
export const ShipSystems = lazy(() => game().then(m => ({ default: m.ShipSystems })));
export const Terminal = lazy(() => game().then(m => ({ default: m.Terminal })));
export const FreePilot = lazy(() => game().then(m => ({ default: m.FreePilot })));
