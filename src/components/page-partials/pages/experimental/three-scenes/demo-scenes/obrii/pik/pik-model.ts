import { add, matMul, mean, mul, sigmoid, softplus, square, sub, tensor2d, tidy, train, variable, zeros } from "@tensorflow/tfjs-core";
import type { Counts, Forecast } from "./pik-learning";

// Logistic regression. A small shared player bias and two objective-specific
// weights let the tasks borrow evidence without forcing the same prediction.
// The four counts are sufficient statistics: each row represents all attempts
// with that objective, so training cost is independent of the account's age.
export function fitHintModel(c: Counts): Forecast {
  const reader = c.readerSolo + c.readerHint;
  const portal = c.portalSolo + c.portalHint;
  const optimizer = train.sgd(1.5);
  const weights = tidy(() => variable(zeros([3, 1])));
  try {
    return tidy(() => {
      const x = tensor2d([[.5, 1, 0], [.5, 0, 1]]);
      const solo = tensor2d([[c.readerSolo / Math.max(reader, 1)], [c.portalSolo / Math.max(portal, 1)]]);
      const evidence = tensor2d([[reader / (reader + 2)], [portal / (portal + 2)]]);
      const logits = () => matMul(x, weights);
      for (let i = 0; i < 48; i++) {
        optimizer.minimize(() => {
          const z = logits();
          const loss = mean(mul(evidence, sub(softplus(z), mul(solo, z))));
          return add(loss, mul(mean(square(weights)), .04));
        }, false, [weights]);
      }
      const [a, b] = sigmoid(logits()).dataSync();
      return { reader: a, portal: b };
    });
  } finally {
    optimizer.dispose();
    weights.dispose();
  }
}
