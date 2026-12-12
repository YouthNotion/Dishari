import content from "../content.json" with { type: "json" };
import type { PageMetadata } from "../page-metadata.ts";

export interface ErrorMiddlewareContext {
  method: string;
  request: Request;
  url: URL;
  meta: PageMetadata;
  render: <T>(template: Marko.Template<T>, input: T, init?: ResponseInit) => Response;
}

const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// Plain-HTML 500 page for when rendering itself fails. It mirrors +500.marko and reads the same
// copy from content.json; it links only global.css, which therefore holds the error-page styles.
const serverError = content.errors.serverError;
const fallbackHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(serverError.documentTitle)}</title>
    <link rel="stylesheet" href="/css/global.css">
  </head>
  <body>
    <main id="main">
      <section class="section error-page" aria-labelledby="error-title">
        <div class="container error-page__inner">
          <img src="/img/logo.png" alt="${escapeHtml(serverError.logoAlt)}" width="88" height="125">
          <h1 id="error-title" class="section__title">${escapeHtml(serverError.title)}</h1>
          <p class="lead">${escapeHtml(serverError.description)}</p>
          <a class="btn btn--primary" href="/">${escapeHtml(serverError.homeLink)}</a>
        </div>
      </section>
    </main>
  </body>
</html>`;

function acceptsHtml(accept: string) {
  let bestSpecificity = -1;
  let bestQuality = 0;

  for (const range of accept.split(",")) {
    const [mediaType, ...parameters] = range.trim().toLowerCase().split(";");
    const specificity =
      mediaType === "text/html" ? 2 : mediaType === "text/*" ? 1 : mediaType === "*/*" ? 0 : -1;
    if (specificity === -1) continue;

    const qualityParameter = parameters.find((parameter) => /^\s*q\s*=/.test(parameter));
    const quality = qualityParameter ? Number(qualityParameter.split("=")[1].trim()) : 1;
    if (!Number.isFinite(quality) || quality < 0 || quality > 1) continue;

    if (specificity > bestSpecificity) {
      bestSpecificity = specificity;
      bestQuality = quality;
    } else if (specificity === bestSpecificity) {
      bestQuality = Math.max(bestQuality, quality);
    }
  }

  return bestQuality > 0;
}

function errorResponse(context: ErrorMiddlewareContext, error: unknown) {
  console.error(`Failed to render ${context.method} ${context.url.pathname}`, error);

  const htmlAccepted = acceptsHtml(context.request.headers.get("accept") ?? "");

  return new Response(htmlAccepted ? fallbackHtml : "Internal Server Error", {
    status: 500,
    headers: {
      "content-type": htmlAccepted ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
      "cache-control": "no-store",
      vary: "Accept",
    },
  });
}

async function preserveStreaming(
  response: Response,
  context: ErrorMiddlewareContext,
): Promise<Response> {
  if (!response.body || context.method === "HEAD") {
    return response;
  }

  const reader = response.body.getReader();
  let firstChunk: Uint8Array | undefined;

  try {
    const first = await reader.read();
    if (first.done) {
      reader.releaseLock();
      return new Response(null, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }
    firstChunk = first.value;
  } catch (error) {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    return errorResponse(context, error);
  }

  const body = new ReadableStream({
    async pull(controller) {
      if (firstChunk !== undefined) {
        controller.enqueue(firstChunk);
        firstChunk = undefined;
        return;
      }

      try {
        const next = await reader.read();
        if (next.done) {
          reader.releaseLock();
          controller.close();
        } else {
          controller.enqueue(next.value);
        }
      } catch (error) {
        console.error(
          `Response stream failed for ${context.method} ${context.url.pathname}`,
          error,
        );
        reader.releaseLock();
        controller.error(error);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export async function setErrorPageMetadata(
  context: ErrorMiddlewareContext,
  next: () => Response | Promise<Response>,
): Promise<Response> {
  const render = context.render;

  context.render = <T>(template: Marko.Template<T>, input: T, init?: ResponseInit): Response => {
    if (init?.status === 500) {
      context.meta = { errorStatus: 500 };
    }

    return render(template, input, init);
  };

  try {
    const response = await next();
    return response instanceof Response ? await preserveStreaming(response, context) : response;
  } catch (error) {
    return errorResponse(context, error);
  }
}

export default setErrorPageMetadata;
