import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth, db } from "@/config/firebase.config";
import type { PikLink } from "./pik-dialogue";
import { connectMemory, type MemoryStatus } from "./pik-cloud";
import { minExamples, PikLearning, type Forecast } from "./pik-learning";

export function usePikMemory(link: PikLink, playing: boolean) {
  const [memory, setMemory] = useState<{ status: MemoryStatus; profile?: PikLearning }>({ status: "loading" });
  useEffect(() => {
    if (!playing) return;
    const notify = (status: MemoryStatus) => setMemory({ status, profile: link.learning });
    let cloud: ReturnType<typeof connectMemory> | undefined;
    const stop = onAuthStateChanged(auth, user => {
      cloud?.close();
      cloud = undefined;
      if (!user) {
        link.learning = new PikLearning(() => notify("guest"));
        notify("guest");
        return;
      }
      cloud = connectMemory(db, user.uid, notify);
      link.learning = cloud.profile;
      notify("loading");
    });
    return () => {
      stop();
      cloud?.close();
      link.learning = undefined;
    };
  }, [link, playing]);
  // The same counters can arrive from local writes, server acknowledgements
  // and other devices. Only new evidence or a new account starts a worker.
  const profile = memory.profile;
  const key = profile?.trainingKey;
  useEffect(() => {
    if (!playing || !profile || !key || link.learning !== profile) return;
    const refresh = () => setMemory(old => old.profile === profile ? { ...old } : old);
    if (Math.max(profile.samples("reader"), profile.samples("portal")) < minExamples) {
      profile.modelState = "collecting";
      refresh();
      return;
    }
    profile.modelState = "training";
    refresh();
    let worker: Worker | undefined;
    let stopped = false;
    const stop = () => {
      stopped = true;
      window.clearTimeout(timeout);
      worker?.terminate();
    };
    const finish = (forecast: Forecast | null) => {
      if (stopped) return;
      stop();
      if (link.learning !== profile) return;
      profile.acceptForecast(key, forecast);
      refresh();
    };
    const timeout = window.setTimeout(() => finish(null), 15000);
    try {
      worker = new Worker(new URL("./pik-model.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = event => finish(event.data);
      worker.onerror = worker.onmessageerror = () => finish(null);
      worker.postMessage(profile.counts);
    } catch {
      finish(null);
    }
    return stop;
  }, [key, profile, playing, link]);
  return memory;
}
