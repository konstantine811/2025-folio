import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Ray, Sphere, Vector2, Vector3, type Camera } from "three";
import { earthConfig } from "../sci-fi/ship/earth.config";
import { shipPulse, useShipLife } from "./ship-life";
import {
  cities, cityPoint, countryAt, earthCentre, earthSeconds, extraAt, globePointer, latLonAt, loadCountries,
  windowOverlay, windowShot, type Country,
} from "./ship-view";

const hemisphere = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? "пн. ш." : "пд. ш."} · ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? "сх. д." : "зх. д."}`;

export function ShipExtras({ actor, playing }: { actor: Vector3; playing: boolean }) {
  const tools = useMemo(() => ({
    point: new Vector3(), toEye: new Vector3(), normal: new Vector3(), ndc: new Vector2(), ray: new Ray(),
    globe: new Sphere(earthCentre, earthConfig.radius), hit: new Vector3(),
    countries: undefined as Country[] | undefined,
  }), []);
  const viewing = useShipLife(s => s.viewing);
  useEffect(() => {
    if (viewing && !tools.countries) void loadCountries().then(list => { tools.countries = list; });
  }, [viewing, tools]);

  useFrame(({ camera, clock, size }) => {
    const life = useShipLife.getState();
    const extra = playing ? extraAt(actor.x, actor.z, life.alarm) : undefined;
    if (extra !== life.extra) useShipLife.setState({ extra });
    shipPulse.pilot = playing ? actor : undefined;
    const overlay = windowOverlay.current;
    if (!overlay) return;
    const shown = windowShot.mix > .85;
    overlay.dataset.shown = String(shown);
    if (!shown) return;
    camera.updateMatrixWorld();
    const seconds = earthSeconds(clock.elapsedTime);
    const { point, toEye, normal } = tools;
    // A point on the globe in CSS pixels; undefined on the far side.
    const screen = (lat: number, lon: number) => {
      cityPoint(lat, lon, seconds, point);
      const facing = toEye.subVectors(camera.position, point).normalize().dot(normal.subVectors(point, earthCentre).normalize());
      point.project(camera);
      if (facing <= .02 || point.z >= 1) return;
      return [(1 + point.x) * size.width / 2, (1 - point.y) * size.height / 2] as const;
    };

    for (const label of overlay.querySelectorAll<HTMLElement>("[data-city]")) {
      const city = cities[Number(label.dataset.city)];
      const at = screen(city.lat, city.lon);
      const visible = !!at && at[0] > 0 && at[0] < size.width && at[1] > 0 && at[1] < size.height;
      label.hidden = !visible;
      if (at && visible) label.style.transform = `translate3d(${at[0].toFixed(1)}px,${at[1].toFixed(1)}px,0)`;
    }

    // Hover: the country under the cursor, its border and the coordinates.
    const tip = overlay.querySelector<HTMLElement>(".obrii-globe-tip");
    const path = overlay.querySelector<SVGPathElement>(".obrii-globe-border path");
    if (!tip || !path) return;
    const surface = globePointer.active ? aimAt(camera, tools.ndc.set(globePointer.x, globePointer.y), tools) : undefined;
    if (!surface) {
      tip.hidden = true;
      path.setAttribute("d", "");
      return;
    }
    const { lat, lon } = latLonAt(surface, seconds);
    const country = tools.countries && countryAt(tools.countries, lat, lon);
    tip.hidden = false;
    tip.style.transform = `translate3d(${((1 + globePointer.x) * size.width / 2 + 16).toFixed(0)}px,${((1 - globePointer.y) * size.height / 2 + 16).toFixed(0)}px,0)`;
    (tip.firstElementChild as HTMLElement).textContent = country ? country.name : "Світовий океан";
    (tip.lastElementChild as HTMLElement).textContent = hemisphere(lat, lon);
    let d = "";
    for (const ring of country?.rings ?? []) {
      let pen = false;
      for (const [x, y] of ring) {
        const at = screen(y, x);
        if (!at) { pen = false; continue; }
        d += `${pen ? "L" : "M"}${at[0].toFixed(1)} ${at[1].toFixed(1)}`;
        pen = true;
      }
    }
    path.setAttribute("d", d);
  });
  return null;
}

// Cast the cursor from the camera onto the globe; the unit normal at the hit.
function aimAt(camera: Camera, ndc: Vector2, tools: { ray: Ray; globe: Sphere; hit: Vector3 }) {
  tools.ray.origin.setFromMatrixPosition(camera.matrixWorld);
  tools.ray.direction.set(ndc.x, ndc.y, .5).unproject(camera).sub(tools.ray.origin).normalize();
  const hit = tools.ray.intersectSphere(tools.globe, tools.hit);
  return hit ? hit.sub(earthCentre).normalize() : undefined;
}
