# AGENTS.md

Instructions for coding agents working in this repository.

## What this is

Dishari is a Marko Run website for a nonprofit organisation in Noakhali, Bangladesh. It is
server-rendered with Vercel Functions and has no database, forms, authentication or user data.

## Commands

Use Node.js 22 or newer and the checked-in lockfile.

```bash
npm ci
npm run dev
npm run check
npm test
```

`npm run dev` starts Marko Run with Vite hot reload at `http://localhost:3000`. `npm run check`
creates the production Vercel Build Output API directory. `npm test` checks site content and
assets. For page, style or script changes, also run the Playwright browser tests inside the
official Playwright container, as described in README.md → "Browser tests". They test the
production build with its real security headers, and include visual snapshots: a visual change
must be intended, and its snapshots updated in the same pull request.

## Git workflow

- Never commit or push to `master`; it is the live site. Work on a purpose-specific branch and
  open a pull request into `master`. Only the maintainer reviews and merges.
- Never force-push, rewrite pushed history or delete branches you did not create.
- Do not create a pull request until the owner has reviewed and confirmed the rewrite.
- Never read, print, copy or commit `.env` or credentials.
- Never deploy to production or a Vercel preview from an agent session.
- Do not stash, reset or discard someone else's work. Check `git status` first.
- Follow Conventional Commits, with a descriptive subject, blank line and body.

## Architecture and conventions

- All copy and content records belong in `src/content.json`; do not duplicate it in templates.
- Marko Run routes and pages live in `src/routes/`; reusable components live in `src/tags/`.
  Browser behavior is authored in `src/client/` as TypeScript and compiled into same-origin
  files under `public/js/` to satisfy the CSP. Do not edit the generated JavaScript files.
- Keep the current site's appearance intact. Reuse its assets and design tokens; do not redraw,
  recolour or crop the logo. Existing owner decisions are documented in the original design and
  are reflected in `public/css/site.css`.
- Keep semantic HTML, alt text, visible focus, keyboard access, reduced-motion support and a
  useful no-JavaScript layout.
- Use the same-origin CSP and security headers configured in
  `tools/prepare-vercel-output.mjs`. Do not add inline executable scripts or third-party assets.
- CSS colours are defined as `light-dark()` semantic tokens in `public/css/site.css`. Reuse a
  token or add one; the day/night illustration is the only exception.
- The compiled `public/js/theme-init.js` must remain synchronous and before the stylesheet so
  the saved theme is applied before first paint. Keep `src/client/site.ts` in agreement with the
  `window.dishariTheme` API.
- Hero phrases must fit on one line at narrow viewports. Run the browser tests after changing
  them.
- The Vercel adapter writes `.vercel/output`; do not check build output or `node_modules` in.
- Do not add a database, admin, authentication or sessions unless the owner asks.
