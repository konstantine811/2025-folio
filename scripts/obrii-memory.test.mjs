// Start the Firestore emulator with firestore.rules and project demo-pik.
// FIRESTORE_EMULATOR_HOST=127.0.0.1:18361 node scripts/obrii-memory.test.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { initializeApp, deleteApp } from "firebase/app";
import * as firestore from "firebase/firestore";
import ts from "typescript";

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? "", /^127\.0\.0\.1:\d+$/, "Requires a local Firestore emulator");
const { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, deleteDoc } = firestore;
const apps = [], connections = [];
function device(uid) {
  const app = initializeApp({ projectId: "demo-pik" }, randomUUID());
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", Number(host.split(":")[1]), uid ? { mockUserToken: { sub: uid } } : {});
  return db;
}
function load(name, imports) {
  const url = new URL("../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/pik/" + name + ".ts", import.meta.url);
  const js = ts.transpileModule(readFileSync(url, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", js)(exports, id => imports[id]);
  return exports;
}
const learning = load("pik-learning");
const { connectMemory } = load("pik-cloud", { "firebase/firestore": firestore, "./pik-learning": learning });
const uid = randomUUID();
async function waitFor(check) {
  for (let i = 0; i < 250; i++) {
    if (check()) return;
    await delay(40);
  }
  assert.fail("Firestore did not converge");
}
async function connect(db) {
  let status;
  const c = connectMemory(db, uid, value => { status = value; });
  connections.push(c);
  await waitFor(() => status === "synced");
  return c.profile;
}
try {
  const a = device(uid), b = device(uid);
  const [one, two] = await Promise.all([connect(a), connect(b)]);
  const start = { door: "locked", portal: "off" };
  one.observe(start);
  two.observe(start);
  one.pointed("reader");
  one.observe({ ...start, door: "opening" });
  two.observe({ ...start, door: "open" });
  const both = profile => profile.counts.readerHint === 1 && profile.counts.readerSolo === 1;
  await waitFor(() => both(one) && both(two));
  one.observe({ door: "open", portal: 0 });
  one.observe({ door: "open", portal: 2 });
  await waitFor(() => two.counts.portalSolo === 1);
  assert.equal(two.personality, "balanced");
  one.select("caring");
  two.remember("creatorTalks");
  await waitFor(() => two.personality === "caring" && one.talks.creatorTalks === 1);
  one.remember("pikTalks");
  two.remember("pikTalks");
  await waitFor(() => one.talks.pikTalks === 2 && two.talks.pikTalks === 2);
  const restored = await connect(device(uid));
  assert.equal(restored.personality, "caring");
  assert.equal(restored.rhythm, one.rhythm);
  assert.deepEqual(restored.habits, two.habits);
  assert.equal(restored.habits.social, true);
  assert.deepEqual(restored.talks, { creatorTalks: 1, pikTalks: 2 });
  assert.equal(restored.delayFor("reader"), 3);
  assert.deepEqual(restored.counts, { readerSolo: 1, readerHint: 1, portalSolo: 1, portalHint: 0 });
  assert.ok(learning.hintDelay(restored.counts, "portal") > 4);
  const ref = doc(a, "pik-memory", uid);
  const denied = { code: "permission-denied" };
  await assert.rejects(setDoc(ref, { personality: "invalid" }, { merge: true }), denied);
  await assert.rejects(setDoc(ref, { pikTalks: 7 }, { merge: true }), denied);
  for (const db of [device(randomUUID()), device()]) {
    const other = doc(db, "pik-memory", uid);
    await assert.rejects(getDoc(other), denied);
    await assert.rejects(setDoc(other, { ...restored.counts, readerSolo: 2 }), denied);
    await assert.rejects(deleteDoc(other), denied);
  }
  await assert.rejects(setDoc(ref, { ...restored.counts, readerSolo: 3 }), denied);
  await assert.rejects(setDoc(ref, { ...restored.counts, readerSolo: 2, extra: true }), denied);
  await deleteDoc(ref);
  await waitFor(() => one.talks.pikTalks === 0);
  one.select("reserved");
  await waitFor(() => two.personality === "reserved");
  assert.equal(two.delayFor("portal"), 6);
  await deleteDoc(ref);
  console.log("PASS: Two devices, restored profile, isolated accounts, guest and malformed writes denied");
} finally {
  connections.forEach(c => c.close());
  await Promise.all(apps.map(app => deleteApp(app)));
}
