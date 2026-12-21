import { spawnSync } from "node:child_process";
import { readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { resolveAppVersion } from "./app-version.mjs";

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
};

const appVersion = resolveAppVersion();

console.info(`Building app version ${appVersion}`);

run("tsc", ["-b"]);
run("vite", ["build"], {
  env: {
    ...process.env,
    VITE_APP_VERSION: appVersion,
  },
});

// Vite copies public/ verbatim. Keep source archives and OS metadata local.
let removed = 0;
for (const entry of readdirSync("dist", { recursive: true, withFileTypes: true })) {
  if (entry.isFile() && /(?:\.zip$|^\.DS_Store$|^\._|^Thumbs\.db$)/i.test(entry.name)) {
    unlinkSync(join(entry.parentPath, entry.name));
    removed++;
  }
}
console.info(`Excluded ${removed} archives and metadata files from dist`);
