// Compile the browser TypeScript in src/client into public/js.
//
// The output is compiled into a temporary folder first and only then moved into public/js,
// file by file. So public/js is never missing or half-written, even while a dev server is
// serving it, and a type error leaves the previous scripts in place instead of none.

import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const outDir = "public/js";
// On the same file system as public/js, so files can be moved into place atomically.
const tempDir = "node_modules/.cache/dishari-client";
// typescript's package exports don't include bin/tsc, so find it next to the main module.
const tsc = join(dirname(createRequire(import.meta.url).resolve("typescript")), "../bin/tsc");

rmSync(tempDir, { recursive: true, force: true });
try {
  execFileSync(process.execPath, [tsc, "-p", "tsconfig.browser.json", "--outDir", tempDir], {
    stdio: "inherit",
  });
} catch {
  rmSync(tempDir, { recursive: true, force: true });
  console.error(`Browser TypeScript failed to compile; ${outDir} was left unchanged.`);
  process.exit(1);
}

// Libraries served from the site itself (the CSP allows only same-origin scripts), copied
// into the same folder so they are swapped in with the compiled scripts.
const vendor = [["pdf-lib/dist/pdf-lib.esm.min.js", "pdf-lib.esm.min.js"]];
const require = createRequire(import.meta.url);
mkdirSync(join(tempDir, "vendor"), { recursive: true });
for (const [source, name] of vendor) {
  const packageDir = dirname(require.resolve(`${source.split("/")[0]}/package.json`));
  copyFileSync(
    join(packageDir, source.split("/").slice(1).join("/")),
    join(tempDir, "vendor", name),
  );
}

mkdirSync(outDir, { recursive: true });
const built = new Set(readdirSync(tempDir));
for (const file of built) {
  const target = join(outDir, file);
  // A folder can't be renamed over a non-empty one; files are replaced atomically.
  if (statSync(join(tempDir, file)).isDirectory()) rmSync(target, { recursive: true, force: true });
  renameSync(join(tempDir, file), target);
}
// Remove scripts whose source no longer exists.
for (const file of readdirSync(outDir)) {
  if (!built.has(file)) rmSync(join(outDir, file), { recursive: true, force: true });
}
rmSync(tempDir, { recursive: true, force: true });

if (!existsSync(join(outDir, "theme-init.js"))) {
  console.error(`${outDir}/theme-init.js is missing after the build.`);
  process.exit(1);
}
