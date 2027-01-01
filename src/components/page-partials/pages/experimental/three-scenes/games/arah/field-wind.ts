import type { RapierContext } from "@react-three/rapier";
import { MathUtils, Vector3, type Object3D } from "three";
import { SCENERY_QUERY } from "../level-kit/physics-layers";

// The hood and the hair feel the same gust, with different inertia.
export function fieldGust(t: number) {
  return 1.45 + .65 * Math.sin(t * 2.1) + .4 * Math.sin(t * 4.7);
}

/** Sample shelter at head height. Only solid scenery blocks the wind. */
export class WindExposure {
  /** Hair stops receiving gusts under a ceiling, even in a tall hall. */
  underRoof = false;
  private readonly ray;
  private readonly filter;
  private readonly upwind;
  private readonly up = new Vector3(0, 1, 0);
  private readonly point = new Vector3();
  private readonly last = new Vector3();
  private next = 0;
  private target = 1;
  private value = 1;

  constructor(private readonly world: RapierContext["world"], rapier: RapierContext["rapier"], heading: number) {
    this.upwind = new Vector3(-Math.cos(heading), 0, -Math.sin(heading));
    this.ray = new rapier.Ray(this.point, this.upwind);
    this.filter = rapier.QueryFilterFlags.EXCLUDE_SENSORS;
  }

  update(head: Object3D, dt: number) {
    head.getWorldPosition(this.point);
    const reset = this.next === 0 || this.last.distanceToSquared(this.point) > 4 || dt > .4;
    this.next -= dt;
    if (reset || this.next <= 0) {
      this.last.copy(this.point);
      this.next = .18;
      this.ray.origin = this.point;
      this.ray.dir = this.upwind;
      const wall = this.world.castRay(this.ray, 8, true, this.filter, SCENERY_QUERY);
      this.ray.dir = this.up;
      const roof = this.world.castRay(this.ray, 32, true, this.filter, SCENERY_QUERY);
      this.underRoof = !!roof;
      this.target = MathUtils.smoothstep(wall?.timeOfImpact ?? 8, .6, 8) * (roof && roof.timeOfImpact <= 7 ? .15 : 1);
    }
    this.value = reset ? this.target : MathUtils.damp(this.value, this.target, 6, dt);
    return this.value;
  }
}
