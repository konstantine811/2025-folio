import { execFile, spawn } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { describeMotion } from "./commands.mjs";

const execute = promisify(execFile);
const rigs = { obrii: "obrii/pilot.glb", hub: "characters/sample-hub-character.glb" };
const endpoints = ["/__kimodo/status", "/__kimodo/generate"];
const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const failure = message => Object.assign(new Error(message), { publicMessage: message });

export function localRequest(req) {
  const { host, origin } = req.headers;
  return loopback.has(req.socket.remoteAddress) && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)
    && (!origin || origin === "http://" + host || origin === "https://" + host)
    && req.headers["x-level-kit"] === "kimodo";
}

async function installation() {
  const app = process.env.FORMA_APP || "/Applications/Forma.app/Contents/Resources/app";
  const data = process.env.FORMA_DATA || join(homedir(), "Library/Application Support/Forma");
  const home = process.env.FORMA_KIMODO || join(data, "kimodo");
  const python = join(home, "venv/bin/python");
  // Follow Forma when the author moves the model to an external drive.
  const settings = await readFile(join(data, "settings.json"), "utf8").then(JSON.parse).catch(() => null);
  const weights = process.env.FORMA_WEIGHTS || (settings?.storage
    ? join(settings.storage, "kimodo/weights") : join(home, "weights"));
  const env = {
    ...process.env, FORMA_KIMODO: home, FORMA_WEIGHTS: weights,
    CHECKPOINT_DIR: weights, PYTHONPATH: join(home, "repo"),
    HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_HUB_DISABLE_TELEMETRY: "1",
  };
  const offline = { ready: false, llama: false };
  if (!existsSync(python) || !existsSync(join(home, "repo/kimodo"))
    || !existsSync(join(app, "lib/motion.mjs")) || !existsSync(join(app, "lib/gltf.mjs"))) return offline;
  // Forma validates the actual byte counts, including partial Llama downloads.
  const status = await execute(python, ["-B", join(app, "kimodo/gen.py"), "--status"], { env, timeout: 6000 })
    .then(({ stdout }) => JSON.parse(stdout)).catch(() => null);
  if (!status?.motion) return offline;
  return { ready: true, llama: !!(status.text && status.adapters), python, app, env };
}

async function requestData(req) {
  if (req.method !== "POST" || req.headers["content-type"] !== "application/json" || !req.headers.origin) return null;
  req.setEncoding("utf8");
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) return null;
  }
  const job = JSON.parse(body);
  if (!job || typeof job.prompt !== "string" || !/\p{L}/u.test(job.prompt) || job.prompt.length > 400
    || !Number.isInteger(job.seconds) || job.seconds < 2 || job.seconds > 10
    || !["text", "poses"].includes(job.mode)
    || typeof job.rig !== "string" || !Object.hasOwn(rigs, job.rig)) return null;
  return { prompt: job.prompt.trim(), seconds: job.seconds, rig: job.rig, mode: job.mode };
}

// Keep scripts, models and arbitrary file paths out of the browser.
function infer(install, script, file, signal, emit) {
  return new Promise((resolve, reject) => {
    const child = spawn(install.python, ["-B", "-u", script, file], {
      signal, timeout: 30 * 60 * 1000, stdio: ["ignore", "pipe", "pipe"],
      env: install.env,
    });
    child.stderr.resume();
    createInterface({ input: child.stdout }).on("line", line => {
      if (!line.startsWith("FORMA ")) return;
      try {
        const { progress } = JSON.parse(line.slice(6));
        if (Number.isFinite(progress)) emit({ progress });
      } catch { /* Ignore diagnostics from third-party libraries. */ }
    });
    child.once("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(failure(
      child.killed ? "Генерація тривала понад 30 хвилин. Спробуйте коротший рух."
        : "Не вдалося запустити Kimodo. Перевірте встановлення Forma та доступ до диска з моделлю.")));
  });
}

export async function retargetMotion(app, root, file, rig) {
  const load = name => import(/* @vite-ignore */ pathToFileURL(join(app, "lib", name + ".mjs")).href);
  const [mo, gltf, bytes] = await Promise.all([load("motion"), load("gltf"), readFile(file)]);
  const source = await mo.readMotion(bytes, file);
  const nodes = mo.skeletonFromDoc(await gltf.read(join(root, "public/3d-models", rigs[rig])));
  const raw = mo.retarget(source, nodes, mo.guessBones(nodes));
  const motion = mo.fix(raw, { inPlace: true });
  const t = mo.tracks(motion);
  const rotations = {};
  // 16-bit unit quaternions keep saved worlds small. No prompt or file path in the level.
  for (const { node, values } of t.rot) {
    const bone = nodes[node].name.replace(/^mixamorig[:_]?/i, "").toLowerCase();
    rotations[bone] = Array.from(values, n => Math.round(n * 32767));
  }
  return {
    id: "motion." + randomUUID(), frames: motion.frames, rotations,
    hips: Array.from(t.hips.values, n => +n.toFixed(5)),
  };
}

async function generate(root, install, job, emit, signal) {
  const text = job.mode === "text";
  if (text && !install.llama) throw failure("Завершіть завантаження Llama 3 у Forma або виберіть «За позами».");
  const plan = text ? null : describeMotion(job.prompt);
  if (!text && !plan) throw failure("Не вдалося розпізнати дію. Спробуйте один із прикладів або розділіть дії словом «потім».");
  const work = await mkdtemp(join(tmpdir(), "level-kit-motion-"));
  try {
    const file = join(work, "job.json"), output = join(work, "take.npz");
    const script = text ? join(install.app, "kimodo/gen.py") : join(root, "scripts/kimodo/generate.py");
    // Match Kimodo's sentence normalization for the common single-sentence case.
    // Forma pre-encodes the prompt and reads the 16 GB encoder again on a cache miss.
    let prompt = job.prompt.replace(/\s+/g, " ");
    if (text && /^[a-z]/i.test(prompt) && !/[?!.].+/.test(prompt)) {
      prompt = prompt[0].toUpperCase() + prompt.slice(1).toLowerCase();
      if (/[a-z0-9]$/i.test(prompt)) prompt += ".";
    }
    await writeFile(file, JSON.stringify({
      ...(text ? { prompt } : { plan }), seconds: job.seconds, steps: 60, seed: randomInt(2147483647), output,
    }), { mode: 0o600 });
    emit({ progress: .03 });
    await infer(install, script, file, signal, emit);
    signal.throwIfAborted();
    emit({ progress: .98 });
    return await retargetMotion(install.app, root, output, job.rig);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export function localKimodo() {
  let active;
  return {
    name: "level-kit-local-kimodo",
    apply: "serve",
    configureServer(server) {
      server.httpServer?.once("close", () => active?.abort());
      server.middlewares.use(async (req, res, next) => {
        if (!endpoints.includes(req.url)) return next();
        res.setHeader("Cache-Control", "no-store");
        if (!localRequest(req)) return res.writeHead(403).end();
        res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
        const emit = data => { if (!res.destroyed) res.write(JSON.stringify(data) + "\n"); };
        let task;
        try {
          if (req.url === endpoints[0]) {
            if (req.method !== "GET") return res.writeHead(405).end();
            const install = await installation();
            emit({ ready: install.ready, llama: install.llama });
            return;
          }
          const job = await requestData(req).catch(() => null);
          if (!job) throw failure("Перевірте опис, тривалість і персонажа.");
          const install = await installation();
          if (!install.ready) throw failure("Підключіть диск із Kimodo для Forma й оновіть стан.");
          if (active) throw failure("Kimodo вже генерує рух. Дочекайтеся завершення.");
          if (res.destroyed) return;
          task = active = new AbortController();
          res.once("close", () => task.abort());
          emit({ clip: await generate(server.config.root, install, job, emit, task.signal) });
        } catch (err) {
          emit({ error: err.publicMessage || "Не вдалося підготувати рух. Перевірте файли Kimodo та Forma." });
        } finally {
          if (task && active === task) active = undefined;
          res.end();
        }
      });
    },
  };
}
