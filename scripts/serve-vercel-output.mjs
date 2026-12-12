import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";

const outputDirectory = resolve(".vercel/output");
const staticDirectory = resolve(outputDirectory, "static");
const functionPath = resolve(outputDirectory, "functions/index.func/index.mjs");
const outputConfig = JSON.parse(await readFile(resolve(outputDirectory, "config.json"), "utf8"));
const securityHeaders = outputConfig.routes.find(
  (route) => route.src === "/(.*)" && route.headers?.["content-security-policy"],
)?.headers;

if (!securityHeaders) {
  throw new Error("Vercel output is missing its global security headers.");
}

const functionModule = await import(pathToFileURL(functionPath));
const functionFetch = functionModule.default?.fetch;
if (typeof functionFetch !== "function") {
  throw new Error(`Vercel function at ${functionPath} does not export fetch(request).`);
}

const mimeTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
  [".webp", "image/webp"],
]);

function applySecurityHeaders(headers) {
  for (const [name, value] of Object.entries(securityHeaders)) {
    headers.set(name, value);
  }
}

async function findStaticFile(pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return { badRequest: true };
  }

  const filePath = resolve(staticDirectory, `.${decodedPath}`);
  if (filePath !== staticDirectory && !filePath.startsWith(`${staticDirectory}${sep}`)) {
    return null;
  }

  try {
    return (await stat(filePath)).isFile() ? filePath : null;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

function sendResponse(request, response, outgoing) {
  const headers = new Headers(response.headers);
  applySecurityHeaders(headers);
  outgoing.writeHead(response.status, Object.fromEntries(headers));

  if (request.method === "HEAD" || !response.body) {
    outgoing.end();
    return;
  }

  Readable.fromWeb(response.body)
    .on("error", (error) => {
      console.error("Failed to stream a Vercel output response:", error);
      outgoing.destroy(error);
    })
    .pipe(outgoing);
}

async function handleRequest(incoming, outgoing) {
  const pathname = new URL(incoming.url ?? "/", "http://localhost").pathname;
  const filePath = await findStaticFile(pathname);

  if (filePath?.badRequest) {
    sendResponse(incoming, new Response("Bad Request", { status: 400 }), outgoing);
    return;
  }

  if (filePath) {
    const body = await readFile(filePath);
    const headers = new Headers({
      "content-type": mimeTypes.get(extname(filePath)) ?? "application/octet-stream",
    });
    sendResponse(incoming, new Response(body, { headers }), outgoing);
    return;
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (Array.isArray(value)) headers.set(name, value.join(", "));
    else if (value) headers.set(name, value);
  }

  const requestInit = { method: incoming.method, headers };
  if (incoming.method !== "GET" && incoming.method !== "HEAD") {
    requestInit.body = Readable.toWeb(incoming);
    requestInit.duplex = "half";
  }

  const request = new Request(new URL(incoming.url ?? "/", "http://localhost"), requestInit);
  const response = await functionFetch(request);
  sendResponse(incoming, response, outgoing);
}

export async function startVercelOutputServer({ host = "127.0.0.1", port = 0 } = {}) {
  const server = createServer((incoming, outgoing) => {
    handleRequest(incoming, outgoing).catch((error) => {
      console.error("Vercel output test server request failed:", error);
      if (!outgoing.headersSent) {
        outgoing.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        outgoing.end("Internal Server Error");
      } else {
        outgoing.destroy(error);
      }
    });
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, host, resolveListen);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 4173);
  const server = await startVercelOutputServer({ port });
  const address = server.address();
  console.log(`Serving .vercel/output at http://${address.address}:${address.port}`);
}
