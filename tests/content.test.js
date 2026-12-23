import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import content from "../src/content.json" with { type: "json" };
import { getPageMetadata } from "../src/page-metadata.ts";
import homeMetadata from "../src/routes/+meta.ts";
import { setErrorPageMetadata } from "../src/routes/+middleware.ts";
import { phoneLinks } from "../src/lib/phone.ts";
import { hasIcon } from "../src/lib/icons.ts";
import aboutMetadata from "../src/routes/about/+meta.ts";
import contactMetadata from "../src/routes/contact/+meta.ts";
import projectsMetadata from "../src/routes/projects/+meta.ts";
import servicesMetadata from "../src/routes/services/+meta.ts";
import trainingMetadata from "../src/routes/training/+meta.ts";
import getInvolvedMetadata from "../src/routes/get-involved/+meta.ts";
import billingMetadata from "../src/routes/staff/billing/+meta.ts";
import { dhakaDateInput } from "../src/lib/date.ts";

const { projects, serviceAreas, site, trainings } = content;

const root = fileURLToPath(new URL("..", import.meta.url));

test("organisation identity and contact details are present", () => {
  assert.equal(site.name, "Dishari");
  assert.equal(site.establishedYear, 2001);
  assert.equal("phoneE164" in site, false);
  assert.equal(site.email, "info@dishari.orgs.bd");
  assert.equal(site.hrEmail, "hr@dishari.orgs.bd");
  assert.ok(site.summary.length >= 100 && site.summary.length <= 160);
});

test("hero phrases remain suitable for the one-line headline", () => {
  assert.deepEqual(site.heroPhrases, [
    "education for children",
    "employment for women",
    "shelter for the elderly",
  ]);
  assert.ok(site.heroPhrases.every((phrase) => phrase.length <= 23));
});

test("services, shelter projects and training programmes are complete", () => {
  assert.equal(serviceAreas.length, 3);
  assert.deepEqual(
    projects.map((project) => project.name),
    ["Project Sandhyatara", "Project Aparajita", "Project Suktara"],
  );
  assert.equal(trainings.length, 6);
  assert.ok(projects.every((project) => project.provisions.length >= 5));
});

test("every training photo and shared image exists", () => {
  for (const training of trainings) {
    assert.ok(existsSync(`${root}/public/img/training/${training.image}`), training.image);
  }
  for (const image of ["logo.png", "about.jpg", "social-preview.png", "apple-touch-icon.png"]) {
    assert.ok(existsSync(`${root}/public/img/${image}`), image);
  }
});

test("social preview is an opaque-sized PNG under 300 KB", () => {
  const path = `${root}/public/img/social-preview.png`;
  const png = readFileSync(path);
  assert.ok(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.ok(statSync(path).size < 300 * 1024);
});

test("error page metadata does not claim the homepage", async () => {
  const notFound = getPageMetadata("", {});
  assert.equal(notFound.title, "Page not found · Dishari");
  assert.equal(notFound.description, site.summary);
  assert.equal(notFound.canonicalUrl, undefined);
  assert.equal(notFound.ogUrl, undefined);

  const context = {
    meta: homeMetadata,
    render: (_template, _input, init) => init,
  };
  await setErrorPageMetadata(context, () => context.render(null, null, { status: 500 }));

  const serverError = getPageMetadata("/", context.meta);
  assert.equal(serverError.title, "Server error · Dishari");
  assert.equal(serverError.canonicalUrl, undefined);
  assert.equal(serverError.ogUrl, undefined);

  const homepage = getPageMetadata("/", homeMetadata);
  assert.equal(homepage.title, "Dishari · Dream of New Earth");
  assert.equal(homepage.canonicalUrl, "https://dishari.orgs.bd/");
  assert.equal(homepage.ogUrl, "https://dishari.orgs.bd/");
});

test("each content page has its own canonical URL and description", () => {
  const pages = [
    ["/about", aboutMetadata],
    ["/services", servicesMetadata],
    ["/projects", projectsMetadata],
    ["/training", trainingMetadata],
    ["/contact", contactMetadata],
    ["/get-involved", getInvolvedMetadata],
  ];

  for (const [route, metadata] of pages) {
    const page = getPageMetadata(route, metadata);
    assert.equal(page.canonicalUrl, `https://dishari.orgs.bd${route}`);
    assert.equal(page.ogUrl, page.canonicalUrl);
    assert.ok(page.description);
    assert.notEqual(page.title, "Dishari · Dream of New Earth");
  }
});

test("home page links to every standalone content route", () => {
  assert.deepEqual(
    content.pages.home.links.map((page) => page.href),
    ["/about", "/services", "/projects", "/training", "/contact", "/get-involved"],
  );
});

test("phone links are derived from the displayed number", () => {
  assert.deepEqual(phoneLinks(site.phone), {
    tel: "+8801864272727",
    whatsapp: "8801864272727",
  });
});

test("staff billing page is marked not to index", () => {
  assert.equal(billingMetadata.noindex, true);
  assert.equal(getPageMetadata("/staff/billing", billingMetadata).noindex, true);
});

test("billing date input uses the Dhaka calendar date in YYYY-MM-DD form", () => {
  assert.equal(dhakaDateInput(new Date("2026-12-22T18:30:00.000Z")), "2026-12-23");
});

test("icon names are recognized only when the icon is supported", () => {
  assert.equal(hasIcon("phone"), true);
  assert.equal(hasIcon("not-an-icon"), false);
});

function createMiddlewareContext(accept) {
  const request = new Request("https://dishari.orgs.bd/", {
    headers: { accept },
  });

  return {
    meta: {},
    method: "GET",
    request,
    url: new URL(request.url),
    render: () => new Response("rendered"),
  };
}

test("error middleware preserves streaming for successful responses", async () => {
  const context = createMiddlewareContext("text/html");
  const encoder = new TextEncoder();
  let releaseSecondChunk;
  const secondChunkReady = new Promise((resolve) => {
    releaseSecondChunk = resolve;
  });
  const source = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("first chunk"));
      secondChunkReady.then(() => {
        controller.enqueue(encoder.encode("second chunk"));
        controller.close();
      });
    },
  });

  const response = await setErrorPageMetadata(context, () => new Response(source));
  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  try {
    assert.equal(decoder.decode((await reader.read()).value), "first chunk");
    let secondReadFinished = false;
    const secondRead = reader.read().then((result) => {
      secondReadFinished = true;
      return result;
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(secondReadFinished, false);

    releaseSecondChunk();
    assert.equal(decoder.decode((await secondRead).value), "second chunk");
    assert.equal((await reader.read()).done, true);
  } finally {
    releaseSecondChunk();
    reader.releaseLock();
  }
});

test("error middleware logs failures and negotiates the fallback response", async () => {
  const originalConsoleError = console.error;
  const loggedErrors = [];
  console.error = (...args) => loggedErrors.push(args);

  try {
    const htmlError = new Error("private render details");
    const htmlContext = createMiddlewareContext("text/html");
    const htmlResponse = await setErrorPageMetadata(
      htmlContext,
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(htmlError);
            },
          }),
        ),
    );

    assert.equal(htmlResponse.status, 500);
    assert.match(htmlResponse.headers.get("content-type"), /text\/html/);
    const htmlBody = await htmlResponse.text();
    assert.match(htmlBody, /Something went wrong/);
    assert.doesNotMatch(htmlBody, /private render details/);

    const textError = new Error("private handler details");
    const textContext = createMiddlewareContext("application/json");
    const textResponse = await setErrorPageMetadata(textContext, () => {
      throw textError;
    });

    assert.equal(textResponse.status, 500);
    assert.match(textResponse.headers.get("content-type"), /text\/plain/);
    assert.equal(await textResponse.text(), "Internal Server Error");

    for (const accept of ["text/html;q=0, application/json", "text/html;q=0, */*;q=1"]) {
      const declinedHtmlContext = createMiddlewareContext(accept);
      const declinedHtmlResponse = await setErrorPageMetadata(declinedHtmlContext, () => {
        throw new Error("private handler details");
      });

      assert.match(declinedHtmlResponse.headers.get("content-type"), /text\/plain/);
      assert.equal(await declinedHtmlResponse.text(), "Internal Server Error");
    }

    assert.ok(loggedErrors.some((args) => args.includes(htmlError)));
    assert.ok(loggedErrors.some((args) => args.includes(textError)));
  } finally {
    console.error = originalConsoleError;
  }
});
