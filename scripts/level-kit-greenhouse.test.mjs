// node_modules/.bin/esbuild scripts/level-kit-greenhouse.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { at, gardenerRoute } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/layout.ts";
import { startGreenhouse } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/run.ts";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { fromTemplate } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/world-templates.ts";
import { validWorld } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/worlds.ts";

const demo = levelDemo("greenhouse");
const level = JSON.parse(JSON.stringify(fromTemplate("greenhouse","obrii")));
assert.ok(validWorld({level}));
assert.notEqual(level.id,demo.id);
assert.deepEqual(level.objects,demo.objects);
assert.equal(new Set(level.objects.map(o=>o.id)).size, level.objects.length);
const part = name => level.objects.find(o=>o.greenhouse===name);
assert.deepEqual(level.spawn,at(11,10,1.3));
for (const [id, x, y, w, d, h] of [
  ["lookout",11,10,14,12,0], ["depot",34,21,24,18,0], ["gallery",52,54,48,8,2],
  ["service",62,8,48,8,0], ["lift",76,24,8,8,-4], ["shortcut",55,24,18,4,0], ["exit",92,24,8,8,0],
]) {
  const o = part(id);
  assert.deepEqual(o.position, at(x,y,h-.22));
  assert.deepEqual(o.scale,[w,.44,d]);
}
assert.deepEqual(level.objects.filter(o=>o.type==="ramp").map(o=>o.scale),[[8,2,20],[8,2,12]]);
assert.equal(level.objects.filter(o=>o.greenhouse==="wall").length,16);
assert.deepEqual(gardenerRoute[1],at(72,56.5,2));
assert.deepEqual(level.objects.filter(o=>o.type==="enemy").map(o=>o.enemyKind),["guard","stalker"]);

// Sample the deck, not the rails or props, at quarter-metre intervals.
function deck(x,y) {
  const [px,,pz] = at(x,y);
  return level.objects.find(o=>{
    if ((o.scale[1]!==.44 && o.type!=="ramp") || o.greenhouse==="lift") return false;
    return Math.abs(px-o.position[0])<=o.scale[0]/2 && Math.abs(pz-o.position[2])<=o.scale[2]/2;
  });
}
function path(points) {
  for (let i=1;i<points.length;i++) {
    const [x,y] = points[i-1], [u,v] = points[i];
    const n = Math.ceil(4*Math.hypot(x-u,y-v));
    for (let j=0;j<=n;j++) {
      const a = x+(u-x)*j/n, b = y+(v-y)*j/n;
      assert.ok(deck(a,b),"missing floor at "+a+","+b);
      for (const wall of level.objects.filter(o=>o.greenhouse==="wall")) {
        assert.ok(Math.abs(a-48-wall.position[0]) > wall.scale[0]/2+.4 ||
          Math.abs(36-b-wall.position[2]) > wall.scale[2]/2+.4,"blocked at "+a+","+b);
      }
    }
  }
}
path([[11,10],[12,14],[12,20],[32,20],[32,54],[72,54],[72,36],[79,36]]);
path([[32,20],[42,20],[42,8],[82,8],[82,30]]);
path([[66,24],[39,24]]);
assert.equal(deck(76,24),undefined);
assert.equal(deck(50,40),undefined);
console.log("PASS greenhouse template, service route, gallery, shortcut and shaft");

const here=(x,y)=>new Vector3(...at(x,y,1.2));
const initial = structuredClone(level);
for (const rate of [30,60,120]) {
  const r = startGreenhouse(level);
  const advance = (stage,p) => {
    for(let i=0;i<rate*14 && r.stage!==stage;i++) r.step(1/rate,p);
    assert.equal(r.stage,stage);
  };
  const pump=here(79,34), panel=here(71,34), release=here(66,27), car=here(43,24), seat=here(37.25,24);
  for(const spot of [car,release,panel]) assert.equal(r.interact(spot),false);
  assert.equal(r.interact(here(27,24)),true);
  assert.equal(r.stage,"pump");
  assert.equal(r.interact(pump),true);
  assert.equal(r.interact(panel),false);
  advance("power",panel);
  assert.equal(r.drained,1);
  assert.equal(r.raised,0);
  assert.equal(r.interact(panel),true);
  assert.equal(r.interact(release),false);
  advance("release",release);
  assert.equal(r.raised,1);
  assert.equal(r.open,0);
  assert.equal(r.interact(here(63,26)),false);
  assert.equal(r.interact(release),true);
  assert.equal(r.interact(car),false);
  advance("cart",car);
  assert.equal(r.open,1);
  assert.equal(r.interact(car),true);
  advance("travel",seat);
  assert.ok(r.riding);
  advance("load",seat);
  assert.equal(r.cartX,r.loadX);
  assert.equal(r.cargoHeight,.68);
  advance("exit",seat);
  advance("done",seat);
  assert.equal(r.cartX,part("exit").position[0]);
  assert.ok(Math.abs(part("module").position[0]+r.cargoTravel-r.cartX-.9)<.001);
  assert.deepEqual(level,initial);
}
assert.equal(startGreenhouse(level).stage,"pump");
assert.equal(startGreenhouse({...level,objects:level.objects.filter(o=>o.greenhouse!=="lift")}),undefined);
console.log("PASS interlocks, pump, switch, inside release, loading, exit and restart at 30/60/120 Hz");
