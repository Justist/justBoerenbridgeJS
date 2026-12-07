import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

async function collect(directory) {
   const files = [];
   for (const entry of await readdir(directory, { withFileTypes : true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
         files.push(...await collect(path));
      } else if (entry.name.endsWith(".test.js")) {
         files.push(path);
      }
   }
   return files;
}

const files = (await collect(fileURLToPath(new URL(".", import.meta.url)))).sort();
if (! files.length) {
   throw new Error("No unit tests discovered");
}
const result = spawnSync(process.execPath, ["--test", ...files, ...process.argv.slice(2)], { stdio : "inherit" });
if (result.error) {
   throw result.error;
}
process.exitCode = result.status ?? 1;
