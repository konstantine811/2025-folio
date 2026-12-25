// node --experimental-transform-types scripts/level-kit-shadows.test.mjs
import assert from "node:assert/strict";
import { DirectionalLight, Group, Mesh, SpotLight, PerspectiveCamera, Scene, WebGPUCoordinateSystem, WebGLCoordinateSystem } from "three";
import { bindFlashlightCasters, FLASHLIGHT_SHADOW_MASK, TERRAIN_SHADOW_MASK, LEVEL_SHADOW_MASK } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/shadow-layers.ts";
import { SunShadows } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/sun-shadows.ts";

for (const coordinateSystem of [WebGPUCoordinateSystem,WebGLCoordinateSystem]) {
  for (const mode of ["editor","play"]) {
    const camera=new PerspectiveCamera(60,1.4,.05,400);
    camera.coordinateSystem=coordinateSystem;
    const scene=new Scene();
    const sun=new DirectionalLight();
    scene.add(sun,sun.target);
    sun.position.set(0,1,1);
    const csm=new SunShadows(sun,mode);
    csm._init({camera,renderer:{coordinateSystem}});
    assert.equal(csm.fade,true);
    assert.deepEqual(csm.breaks,[.25,1]);
    assert.equal(csm.maxFar,mode==="play"?56:88);
    const [near,far]=csm.lights.map(light=>light.shadow);
    assert.deepEqual([near.mapSize.x,far.mapSize.x],[1536,768]);
    // A quality transition in Play must not resize either allocated texture.
    const bias=near.normalBias;
    for (const level of [1,2,0,2,0]) {
      csm.setQuality(level);
      csm.updateFrustums();
      assert.deepEqual([near.mapSize.x,far.mapSize.x],[1536,768]);
    }
    assert.equal(near.normalBias,bias);
    assert.equal(near.autoUpdate,true);
    assert.equal(far.autoUpdate,false);
    for (const shadow of [near,far]) {
      assert.ok(shadow.camera.layers.isEnabled(0));
      assert.ok(shadow.camera.layers.isEnabled(6));
      assert.ok(!shadow.camera.layers.isEnabled(7));
    }
    csm.syncCamera(camera);
    let refreshes=0;
    for(let frame=0;frame<60;frame++){
      far.needsUpdate=false;
      csm.syncCamera(camera,1/60);
      if (far.needsUpdate) refreshes++;
    }
    assert.equal(refreshes,15);
    // Pause only after the initial allocation. Returning to sunlight must
    // refresh both maps even if the camera hasn't moved in the meantime.
    sun.intensity=0;
    csm.syncCamera(camera);
    assert.ok(near.autoUpdate);
    const map={dispose(){}};
    near.map=far.map=map;
    csm.syncCamera(camera,1);
    assert.ok(!near.autoUpdate && !near.needsUpdate && !far.needsUpdate);
    sun.intensity=1;
    csm.syncCamera(camera);
    assert.ok(near.autoUpdate && near.needsUpdate && far.needsUpdate);
    assert.ok(near.map===map && far.map===map);
    near.map=far.map=null;
    for (const change of [
      ()=>camera.position.setZ(5),
      ()=>camera.rotateY(.2),
      ()=>sun.position.setX(1),
    ]) {
      far.needsUpdate=false;
      change();
      csm.syncCamera(camera,1/120);
      assert.ok(far.needsUpdate);
    }
    camera.position.set(0,0,0);
    camera.quaternion.identity();
    sun.position.set(0,1,1);
    const texel=near.camera.right*2/near.mapSize.x;
    assert.ok(texel<far.camera.right*2/far.mapSize.x);
    csm.updateBefore();
    const x=csm.lights[0].position.x;
    camera.position.x+=texel*.2;
    camera.updateMatrixWorld();
    csm.updateBefore();
    assert.ok(Math.abs(csm.lights[0].position.x-x)<1e-6);
    far.needsUpdate=false;
    camera.aspect=2;
    camera.updateProjectionMatrix();
    csm.syncCamera(camera);
    assert.ok(far.needsUpdate);
    assert.ok(near.camera.right*2/near.mapSize.x>texel);
    csm.dispose();
    assert.equal(scene.children.length,2);
    csm.updateBefore();
    assert.equal(scene.children.length,6);
    csm.dispose();

    // Starting a new rig at lower quality still saves texture memory.
    const low=new SunShadows(sun,mode);
    low.setQuality(2);
    low._init({camera,renderer:{coordinateSystem}});
    const [close,distant]=low.lights.map(light=>light.shadow);
    assert.deepEqual([close.mapSize.x,distant.mapSize.x],[1024,512]);
    assert.ok(close.normalBias>near.normalBias);
    low.syncCamera(camera);
    distant.needsUpdate=false;
    low.syncCamera(camera,.12);
    assert.equal(distant.needsUpdate,false);
    low.setQuality(0);
    low.syncCamera(camera,.01);
    assert.equal(distant.needsUpdate,true,"live far refresh rate follows quality");
    camera.fov=48;
    camera.updateProjectionMatrix();
    low.syncCamera(camera);
    assert.deepEqual([close.mapSize.x,distant.mapSize.x],[1024,512]);
    low.updateBefore();
    low.dispose();
  }
}
console.log("PASS: shadow splits, texel snapping, resize, detach and reconnect on both backends");

const world = new Group(), player = new Group(), terrain = new Mesh(), prop = new Mesh();
terrain.layers.mask = TERRAIN_SHADOW_MASK;
world.add(terrain, new Group());
const torch = new SpotLight().shadow.camera;
torch.layers.mask = FLASHLIGHT_SHADOW_MASK;
const sun = new DirectionalLight().shadow.camera;
sun.layers.mask = LEVEL_SHADOW_MASK;
const unbind = bindFlashlightCasters(world);
const tile = new Group();
world.children[1].add(tile);
prop.layers.enable(7);
tile.add(prop);
assert.ok(torch.layers.test(terrain.layers));
assert.ok(torch.layers.test(prop.layers));
player.add(prop);
assert.ok(!torch.layers.test(prop.layers));
assert.ok(sun.layers.test(prop.layers));
assert.equal(prop.layers.mask, 1 | (1 << 7));
world.add(prop);
assert.ok(torch.layers.test(prop.layers));
unbind();
assert.ok(!torch.layers.test(prop.layers));
tile.add(new Mesh());
assert.ok(!torch.layers.test(tile.children[0].layers));
console.log("PASS: flashlight shadows follow streamed objects, pickups and drops");
