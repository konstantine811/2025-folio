// node scripts/obrii-learning.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import * as tf from "@tensorflow/tfjs";
import { build } from "vite";
import ts from "typescript";

const folder = new URL("../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/pik/", import.meta.url);
function load(file) {
  const source = readFileSync(new URL(file, folder), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", js)(exports, id => {
    assert.equal(id, "@tensorflow/tfjs-core");
    return tf;
  });
  return exports;
}
const { PikLearning, hintDelay } = load("pik-learning.ts");
const { fitHintModel } = load("pik-model.ts");
await tf.setBackend("cpu");
const baseline = tf.memory().numTensors;
const profile = new PikLearning();
const counts = { readerSolo: 8, readerHint: 0, portalSolo: 0, portalHint: 8 };
profile.restore(counts);
const key = profile.trainingKey;
const forecast = fitHintModel(counts);
assert.ok(forecast.reader > .75 && forecast.portal < .25);
profile.acceptForecast(key, forecast);
assert.ok(profile.delayFor("reader") > 4 && profile.delayFor("portal") < 4);
for (const goal of ["reader", "portal"]) {
  const diff = Math.abs(profile.delayFor(goal) - hintDelay(counts, goal));
  assert.ok(diff > .01 && diff <= 1);
}
profile.select("caring");
assert.equal(profile.trainingKey, key);
profile.remember("creatorTalks");
assert.equal(profile.trainingKey, key);
profile.restore({ readerSolo: 1, portalSolo: 8, portalHint: 8 });
const second = fitHintModel(profile.counts);
profile.acceptForecast(profile.trainingKey, second);
assert.equal(profile.prediction("reader"), undefined);
assert.equal(profile.delayFor("reader"), 5);
profile.acceptForecast(key, forecast);
assert.equal(profile.prediction("portal"), second.portal, "Ignore outdated worker");
profile.acceptForecast(profile.trainingKey, { reader: NaN, portal: 2 });
assert.equal(profile.modelState, "fallback");
assert.equal(profile.delayFor("portal"), 4);
for (let i = 0; i < 8; i++) assert.deepEqual(fitHintModel(counts), forecast);
assert.equal(tf.memory().numTensors, baseline);
console.log("PASS: Model learns opposite outcomes, preserves cold starts, ignores stale results and releases tensors");

// Exercise the actual production ES module bundle in an isolated JS thread.
const bundle = await build({
  configFile: false, publicDir: false, logLevel: "error",
  build: { write: false, rollupOptions: { input: fileURLToPath(new URL("pik-model.worker.ts", folder)) } },
});
const entry = bundle.output.find(chunk => chunk.isEntry);
const url = "data:text/javascript;base64," + Buffer.from(entry.code).toString("base64");
const worker = new Worker(`
  const { parentPort } = require("node:worker_threads");
  globalThis.self = { postMessage: value => parentPort.postMessage(value) };
  import("${url}").then(() => parentPort.on("message", data => self.onmessage({ data })));
`, { eval: true });
try {
  const received = once(worker, "message", { signal: AbortSignal.timeout(15000) });
  worker.postMessage(counts);
  const [value] = await received;
  assert.ok(value && Math.abs(value.reader - forecast.reader) < 1e-5 && Math.abs(value.portal - forecast.portal) < 1e-5);
  console.log("PASS: Bundled TensorFlow.js worker predicts the same probabilities", value, entry.code.length, "bytes");
} finally {
  await worker.terminate();
}
