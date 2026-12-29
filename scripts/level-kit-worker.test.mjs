import assert from "node:assert/strict";
import { buildDesert } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { unpackField } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-data.ts";

// Exercise the actual message handler with browser-style transferable buffers.
let result;
globalThis.self={postMessage(data, options) {
  result=structuredClone(data,options);
  for (const buffer of options.transfer) assert.equal(buffer.byteLength,0);
}};
await import("../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.worker.ts");
for (const args of [[120,120,{infinite:1},-4,3],[180,113,{resolution:384,seed:77},0,0],[360,448,{resolution:192},0,0,true]]) {
  const expected=buildDesert(...args);
  self.onmessage({data:args});
  const field=unpackField(result);
  assert.deepEqual(field.heights,expected.heights);
  assert.deepEqual(field.settings,expected.settings);
  assert.equal(field.tx,args[3]);
  assert.equal(field.tz,args[4]);
  assert.deepEqual(field.geometry.boundingBox,expected.geometry.boundingBox);
  assert.deepEqual(field.geometry.index.array,expected.geometry.index.array);
  for (const name of ["position","normal","uv"]) {
    assert.deepEqual(field.geometry.attributes[name].array,expected.geometry.attributes[name].array);
  }
}
console.log("PASS: transferred terrain matches the original for dunes, streamed tiles and glacier");

const { requestField }=await import("../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-loader.ts");
const generated=[], received=[];
globalThis.Worker=class {
  postMessage(args) {
    generated.push(args[3]);
    self.onmessage({data:args});
    const data=result;
    setTimeout(()=>this.onmessage({data}),0);
  }
  terminate() {}
};
const request=(x,priority)=>requestField([30,30,{resolution:32},x,0],priority,f=>received.push(f.tx));
request(4,4);
request(2,2);
request(3,1)();
const cancel=request(1,1);
await Promise.resolve();
cancel();
await new Promise(resolve=>requestField([30,30,{resolution:32},5,0],5,resolve));
assert.deepEqual(generated,[1,2,4,5]);
assert.deepEqual(received,[2,4]);
console.log("PASS: nearby tiles first, queued cancellation and late results discarded");
