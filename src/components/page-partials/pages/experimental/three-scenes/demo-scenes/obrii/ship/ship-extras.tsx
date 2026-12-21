import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Ray, Sphere, Vector2, Vector3, type Camera } from "three";
import { earthConfig } from "../../sci-fi/ship/earth.config";
import type { Journey } from "../tour/journey";
import { shipPulse, useShipLife } from "./ship-life";
import {
  cities, cityPoint, countryAt, earthCentre, earthSeconds, extraAt, globePointer, latLonAt, loadCountries,
  windowOverlay, windowShot, type Country,
} from "./ship-view";

const places: Record<string, string> = {
  "Муніципалітет Декелія": "Dhekelia", "Військова база Гуантанамо": "Guantánamo Bay Naval Base",
  "Бір-Тавіль": "Bir Tawil", "Скарборо": "Scarborough",
};
const hemisphere = (lat: number, lon: number, en: boolean) => en
  ? `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? "N" : "S"} · ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? "E" : "W"}`
  :
  `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? "пн. ш." : "пд. ш."} · ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? "сх. д." : "зх. д."}`;

// The same country always sounds the same.
const seedOf = (name: string) => [...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7);

export function ShipExtras({ actor, playing, trip }: { actor: Vector3; playing: boolean; trip: Journey }) {
  const regions = useMemo(() => new Intl.DisplayNames("en", { type: "region" }), []);
  const tools = useMemo(() => ({
    point: new Vector3(), toEye: new Vector3(), normal: new Vector3(), ndc: new Vector2(), ray: new Ray(),
    globe: new Sphere(earthCentre, earthConfig.radius), hit: new Vector3(), forward: new Vector3(),
    lang: "", countries: undefined as Country[] | undefined, hovered: undefined as Country | undefined, traced: 0,
  }), []);
  const viewing = useShipLife(s => s.viewing);
  useEffect(() => {
    if (viewing && !tools.countries) void loadCountries().then(list => { tools.countries = list; });
  }, [viewing, tools]);

  useFrame(({ camera, clock, size }) => {
    const life = useShipLife.getState();
    const extra = playing ? extraAt(actor.x, actor.z) : undefined;
    if (extra !== life.extra) useShipLife.setState({ extra });
    shipPulse.pilot = playing ? actor : undefined;
    const overlay = windowOverlay.current;
    if (!overlay) return;
    const shown = windowShot.mix > .85;
    overlay.dataset.shown = String(shown);
    if (!shown) return;
    camera.updateMatrixWorld();
    const seconds = earthSeconds(clock.elapsedTime);
    const { point, toEye, normal, forward } = tools;
    camera.getWorldDirection(forward);
    // A point on the globe in CSS pixels; undefined on the far side.
    const screen = (lat: number, lon: number) => {
      cityPoint(lat, lon, seconds, point);
      toEye.subVectors(camera.position, point);
      const ahead = -toEye.dot(forward);
      const facing = toEye.normalize().dot(normal.subVectors(point, earthCentre).normalize());
      // The globe lies beyond the far plane: test the side, not the depth.
      if (facing <= .02 || ahead <= 0) return;
      point.project(camera);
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
    const border = overlay.querySelector<SVGSVGElement>(".obrii-globe-border");
    if (!tip || !border) return;
    const paths = border.querySelectorAll("path");
    const outline = (d: string) => paths.forEach(path => path.setAttribute("d", d));
    const surface = globePointer.active ? aimAt(camera, tools.ndc.set(globePointer.x, globePointer.y), tools) : undefined;
    if (!surface) {
      tip.hidden = true;
      outline("");
      tools.hovered = undefined;
      return;
    }
    const { lat, lon } = latLonAt(surface, seconds);
    const country = tools.countries && countryAt(tools.countries, lat, lon);
    const entered = tip.hidden;
    tip.hidden = false;
    tip.style.transform = `translate3d(${((1 + globePointer.x) * size.width / 2 + 16).toFixed(0)}px,${((1 - globePointer.y) * size.height / 2 + 16).toFixed(0)}px,0)`;
    // A new country: restart the draw-on, the fill and the tooltip's entrance.
    const lang = document.documentElement.lang;
    if (entered || country !== tools.hovered || tools.lang !== lang) {
      tools.lang = lang;
      tools.hovered = country;
      // The border draws itself with a sound; sweeping fast across a coast stays quiet.
      const now = clock.elapsedTime;
      if (country && now - tools.traced > .35) trip.audio?.trace(seedOf(country.name));
      if (country) tools.traced = now;
      let label = country?.name ?? "Світовий океан";
      if (lang === "en") {
        if (!country) label = "World Ocean";
        else if (/^[A-Z]{2}$/.test(country.code)) label = regions.of(country.code) ?? label;
        else label = places[country.name] ?? label;
      }
      tip.querySelector("b")!.textContent = label;
      tip.querySelector("em")!.textContent = country?.code && country.code !== "-99" ? country.code : "";
      for (const el of [border, tip] as Element[]) {
        el.classList.remove("obrii-enter");
        void (el as HTMLElement).getBoundingClientRect?.();
        el.classList.add("obrii-enter");
      }
    }
    tip.querySelector("small")!.textContent = hemisphere(lat, lon, lang === "en");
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
    outline(d);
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
