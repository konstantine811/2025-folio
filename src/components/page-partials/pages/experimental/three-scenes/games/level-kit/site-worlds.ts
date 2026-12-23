import { portalWorlds } from "./worlds";

const releases = import.meta.glob("/src/worlds/*.world.json", { eager: true, import: "default" });
export function connectedWorlds() {
  return portalWorlds(Object.values(releases));
}
