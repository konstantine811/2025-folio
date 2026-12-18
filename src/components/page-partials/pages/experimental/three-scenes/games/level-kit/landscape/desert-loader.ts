import { buildDesert, type DesertField } from "./desert.ts";
import { unpackField, type FieldData } from "./desert-data.ts";

type Job = {
  args: Parameters<typeof buildDesert>;
  priority: number;
  receive?: (field: DesertField) => void;
};

// Keep only one job in flight so camera changes can discard queued work.
const queue: Job[]=[];
let active: Job | undefined;
let worker: Worker | undefined;
let fallback=false;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function finish(data?: FieldData) {
  const job=active!;
  active=undefined;
  job.receive?.(data ? unpackField(data) : buildDesert(...job.args));
  queueMicrotask(pump);
}

function failed() {
  worker?.terminate();
  worker=undefined;
  fallback=true;
  console.warn("Desert worker unavailable. Generating terrain locally.");
  if (active) setTimeout(finish,0);
}

function pump() {
  if (active) return;
  clearTimeout(idleTimer);
  active=queue.shift();
  if (!active) {
    if (worker) idleTimer=setTimeout(()=>{
      worker?.terminate();
      worker=undefined;
    },10000);
    return;
  }
  if (fallback) {
    setTimeout(finish,0);
    return;
  }
  try {
    if (!worker) {
      worker=new Worker(new URL("./desert.worker.ts",import.meta.url),{type:"module"});
      worker.onmessage=({data}: MessageEvent<FieldData>)=>finish(data);
      worker.onerror=worker.onmessageerror=failed;
    }
    worker.postMessage(active.args);
  } catch {
    failed();
  }
}

export function requestField(args: Job["args"], priority: number, receive: Job["receive"]) {
  const job: Job={args,priority,receive};
  queue.push(job);
  queue.sort((a,b)=>a.priority-b.priority);
  queueMicrotask(pump);
  return ()=>{
    job.receive=undefined;
    const index=queue.indexOf(job);
    if (index>=0) queue.splice(index,1);
  };
}
