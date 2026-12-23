# Dishari: Dream of New Earth

The website for **Dishari** (established 2001), a nonprofit, nonpolitical organisation in
Noakhali, Bangladesh. Dishari provides shelter, education, healthcare, legal aid and training
for abandoned children, vulnerable women and elderly women.

Built with **Marko Run** and server-rendered on Vercel. Organisation, service, project and
training data lives in [`src/content.json`](src/content.json); the site has no database, user
accounts or forms.

- **Marko templates** use the `.marko` extension.
- **Responsive and accessible:** semantic HTML, keyboard focus, reduced-motion support and
  layouts audited from 320 to 1440 pixels.
- **Multi-page navigation:** About, Services, Projects, Training, Get involved and Contact each
  have a dedicated route and page-specific metadata.
- **Light and dark themes:** follows the visitor's OS by default, with a day/night switch.
- **Progressive enhancement:** the main content works without JavaScript; same-origin scripts
  add the navigation, theme and hero interactions. The theme bootstrap runs before first paint.
- **TypeScript:** application modules are type-checked; browser TypeScript is compiled to
  same-origin JavaScript before development and production builds. Browser tests are
  TypeScript; unit tests and build scripts are JavaScript modules.
- **Secure by default:** same-origin CSP and security headers, no third-party fonts, scripts or
  CDNs. The billing tool's PDF library (pdf-lib) is served from the site itself.

## Quick start

Requires Node.js 22 or newer.

```bash
npm ci
npm run dev
```

Open <http://localhost:3000>. Marko Run and Vite reload the browser as you save `.marko`, data
and CSS files. After changing browser TypeScript, run `npm run build:client` to refresh its
same-origin JavaScript output.

## Checks

```bash
npm run format
npm run check
npm test
```

`npm run format` formats TypeScript, JavaScript, Marko, docs and CI configuration.
`npm run check` checks formatting, type-checks and builds the production Vercel output. `npm test`
checks the content data and required image assets.

### Browser tests (Playwright)

`npm run test:e2e` runs the [Playwright](https://playwright.dev/) tests in `tests/e2e/` against
the **production build**, served locally with the same security headers Vercel sends
(`scripts/serve-vercel-output.mjs`). Run `npm run build` first. They check:

- **Security** (`security.spec.ts`): headers, and zero Content-Security-Policy violations on
  every page, with a positive control proving that violations are detected.
- **Theme** (`theme.spec.ts`): the day/night switch, saved choices and following the OS setting.
- **Responsive layout** (`responsive.spec.ts`): every page at 13 widths from 320 to 1440px — no
  sideways scrolling, tap targets of at least 24×24px, readable text, hero phrases on one line,
  nav links that never wrap (also with 20% wider text, to allow for wider system fonts), a footer
  at the bottom of short pages and a working mobile menu.
- **Visual regression** (`visual.spec.ts`): full-page screenshots of every page at 390 and
  1280px in both themes, compared pixel-for-pixel with the images in
  `tests/e2e/__screenshots__/`.

Screenshots depend on fonts and the browser build, so run the browser tests inside the official
Playwright container. Its version must match `@playwright/test` in `package.json`; CI uses the
same image.

```bash
npm run build

# Podman (rootless: files it writes stay owned by you)
podman run --rm --ipc=host -v "$PWD":/work:z -w /work \
  mcr.microsoft.com/playwright:v1.66.0-noble npx playwright test

# Docker: run as your own user, or new snapshots and reports end up owned by root
docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/work -w /work \
  mcr.microsoft.com/playwright:v1.66.0-noble npx playwright test
```

The tests start their own server for the build on port 4173 (set `E2E_PORT` to change it), so
stop anything else using that port. Run `npm run build` again after every change you want to
test: the server serves whatever is in `.vercel/output`.

After an **intended** visual change, add `--update-snapshots` to that command, then review the
changed images in the pull request. Never update snapshots to hide an unexplained difference.
When upgrading `@playwright/test`, update the image tag here and in `.github/workflows/ci.yml`,
then regenerate the snapshots.

## Contributing

Work on a branch and open a pull request into `master`; the maintainer reviews and merges it.
**Never push to `master`.** See the open [GitHub issues](https://github.com/YouthNotion/Dishari/issues)
for agreed work. If your task has no issue, agree on one before starting.

```bash
git switch master && git pull
git switch -c feat/123-short-description
```

Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `ci:`, `build:`, `chore:`,
`refactor:`, `style:`). Keep a commit focused, with a subject and a body that explains what
changed and why. Do not merge your own pull request.

## Editing site content

| To change…                                                 | Edit                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------- |
| Contact details, mission, hero phrases                     | `site` in `src/content.json`                                  |
| Services, projects, training programmes                    | `serviceAreas`, `projects`, `trainings` in `src/content.json` |
| Home page structure                                        | `src/routes/+page.marko`                                      |
| About, services, projects, training, get involved, contact | Their `+page.marko` files in `src/routes/<page>/`             |
| Navigation, theme switch and hero motion                   | `src/client/site.ts`                                          |
| Document and metadata                                      | `src/routes/+layout.marko`                                    |
| Shared header, footer, theme switch and page headings      | `src/tags/`                                                   |
| Icons                                                      | `src/tags/icon.marko`                                         |
| Shared styles and colour tokens                            | `public/css/global.css`                                       |
| A component's or page's own styles                         | the `<style>` block in that `.marko` file                     |
| Theme bootstrap source                                     | `src/client/theme-init.ts`                                    |
| Images and favicons                                        | `public/img/` and `public/`                                   |

Colours in `global.css` are semantic `light-dark()` tokens. Use or add tokens rather than
hard-coding component colours. Keep the day/night switch's illustrative colours and the billing
document's fixed `--doc-*` tokens as the existing exceptions. The logo is the original full mark and wordmark; do not recolour, crop or redraw it.
Browser scripts are authored in `src/client/` and compiled into `public/js/` by
`npm run build:client`. It compiles into a temporary folder and only then replaces the files, so
a type error leaves the previous scripts in place, and it removes scripts whose source was renamed
or deleted. It also copies pdf-lib's browser build into `public/js/vendor/`, which the billing
tool loads only when a PDF is saved. The output is not committed: `npm run dev`, `test`, `build`, `preview` and
`typecheck` all compile it first. The theme bootstrap output must remain synchronous before the stylesheet.

## Vercel deployment

The `@marko/run-adapter-vercel` package is installed and auto-discovered. Root `vercel.json`
selects Vercel's “Other” preset and runs `npm run build`, overriding any old framework preset in
the project settings. The build creates a Vercel Build Output API deployment in `.vercel/output`,
including a Node.js server function for Marko Run routes and CDN assets. No output-directory
override or Vercel CLI deployment is needed. Vercel's Git integration can continue deploying
reviewed branches as previews and `master` as production.

The canonical URL and Open Graph image point to `https://dishari.orgs.bd/`. Vercel supplies HTTPS;
the generated Build Output routes apply security headers to page and asset responses, including
404s. Keep secrets out of the repository; this site currently needs no environment variables.

## Domain email

The public contact address is `info@dishari.orgs.bd`, configured in `src/content.json`.
For the Zoho Mail DNS setup, the five-record limit, provider changes and end-to-end mail checks,
see [`docs/email-setup.md`](docs/email-setup.md).

## Project layout

```text
src/
  client/                browser TypeScript sources (compiled to public/js/)
  content.json           all site copy and contact details
  routes/
    +layout.marko        document and metadata
    +page.marko          home page
    about/               about page and metadata
    services/            services page and metadata
    projects/            projects page and metadata
    training/            training page and metadata
    contact/             contact page and metadata
    get-involved/        recruitment information and metadata
    +404.marko           not-found response
    +500.marko           server-error response
    +meta.ts             home page metadata
    +middleware.ts       error handling
    healthz+handler.ts   uptime-check endpoint
  tags/
    icon.marko           reusable inline SVG icons
    page-heading.marko     shared heading for content pages
    site-header.marko      site navigation and branding
    site-footer.marko      social links and copyright
    theme-switch.marko     accessible theme toggle markup
public/
  css/                   global.css (shared styles, tokens) and the no-JavaScript fallback
  img/                   logo, photographs, icons and link preview
  js/                    compiled browser JavaScript (generated by the build; not in git)
  favicon.ico, robots.txt
tests/
  *.test.js              unit tests (content, contrast, dates, health check)
  e2e/                   Playwright browser tests and committed visual snapshots
playwright.config.ts     Playwright setup: serves the production build for the browser tests
scripts/                 build and maintenance scripts:
  prepare-vercel-output.mjs  adds the security headers to the Vercel build output
  serve-vercel-output.mjs    serves the production build locally (used by Playwright)
  make-social-image.mjs      regenerates public/img/social-preview.png
.github/workflows/       Node/Marko CI
```

The committed `public/img/social-preview.png` is served as-is; the build and CI do not regenerate
it. If its wording or layout needs to change, run `npm run image:generate`. The generator is a
Node.js utility powered by Sharp.
