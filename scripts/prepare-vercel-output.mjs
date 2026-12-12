import { readFile, writeFile } from "node:fs/promises";

const outputPath = ".vercel/output/config.json";
const output = JSON.parse(await readFile(outputPath, "utf8"));
const headers = {
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "cross-origin-opener-policy": "same-origin",
};

if (process.env.VERCEL) {
  headers["strict-transport-security"] = "max-age=3600";
}

output.routes.unshift({ src: "/(.*)", headers, continue: true });
await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`);
