export type LookMode = "locked" | "free" | "drag";

// Keep the request in the Play/Enter gesture. Waiting for the camera transition
// or a React effect would lose the browser's user activation.
export function capturePointer(canvas: HTMLCanvasElement | null, pointerType: string) {
  if (!canvas || pointerType !== "mouse" || canvas.ownerDocument.pointerLockElement) return;
  try {
    // Older implementations return void. The existing drag controls also work
    // when a browser denies the request or has no Pointer Lock support.
    void canvas.requestPointerLock?.()?.catch(() => {});
  } catch {
    // Some embedded browsers reject the request synchronously.
  }
}

export function releasePointer(canvas: HTMLCanvasElement | null) {
  if (canvas && canvas.ownerDocument.pointerLockElement === canvas) {
    canvas.ownerDocument.exitPointerLock();
  }
}

export function bindPlayPointer(canvas: HTMLCanvasElement, update: (mode: LookMode) => void) {
  const doc = canvas.ownerDocument;
  const sync = () => {
    if (doc.pointerLockElement === canvas) update("locked");
    else update(typeof canvas.requestPointerLock === "function" ? "free" : "drag");
  };
  const denied = () => update("drag");
  const down = (event: PointerEvent) => {
    if (event.button === 0) capturePointer(canvas, event.pointerType);
  };

  canvas.addEventListener("pointerdown", down);
  doc.addEventListener("pointerlockchange", sync);
  doc.addEventListener("pointerlockerror", denied);
  sync();
  return () => {
    canvas.removeEventListener("pointerdown", down);
    doc.removeEventListener("pointerlockchange", sync);
    doc.removeEventListener("pointerlockerror", denied);
    releasePointer(canvas);
  };
}
