import { doc, increment, onSnapshot, setDoc, type Firestore } from "firebase/firestore";
import { PikLearning } from "./pik-learning";

export type MemoryStatus = "guest" | "loading" | "synced" | "pending" | "cache" | "error";

// The listener includes local pending writes. Never overwrite another device's
// progress with a client-side total, or count the local echo twice.
export function connectMemory(db: Firestore, uid: string, status: (value: MemoryStatus) => void) {
  const ref = doc(db, "pik-memory", uid);
  let active = true;
  let failed = false;
  const error = () => {
    if (!active) return;
    failed = true;
    status("error");
  };
  const profile = new PikLearning(change => {
    if (!active || failed) return;
    // Initialize required counters even if a conversation is the first event.
    // Merge a single increment or preference so other devices keep their progress.
    const field = "counter" in change ? { [change.counter]: increment(1) } : change;
    void setDoc(ref, {
      readerSolo: increment(0), readerHint: increment(0),
      portalSolo: increment(0), portalHint: increment(0),
      ...field,
    }, { merge: true }).catch(error);
  }, uid);
  const stop = onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
    if (!active || failed) return;
    profile.restore(snapshot.data() ?? {});
    const { hasPendingWrites, fromCache } = snapshot.metadata;
    status(hasPendingWrites ? "pending" : fromCache ? "cache" : "synced");
  }, error);
  return { profile, close() { active = false; stop(); } };
}
