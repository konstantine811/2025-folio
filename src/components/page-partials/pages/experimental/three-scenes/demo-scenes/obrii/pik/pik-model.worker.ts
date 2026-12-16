import "@tensorflow/tfjs-backend-cpu";
import "@tensorflow/tfjs-core/dist/register_all_gradients";
import { setBackend } from "@tensorflow/tfjs-core";
import type { Counts } from "./pik-learning";
import { fitHintModel } from "./pik-model";

// Keep all tensor work off the render thread and the scene's WebGL context.
self.onmessage = async (event: MessageEvent<Counts>) => {
  try {
    if (!await setBackend("cpu")) throw new Error("TensorFlow CPU backend unavailable");
    self.postMessage(fitHintModel(event.data));
  } catch {
    self.postMessage(null);
  }
};
