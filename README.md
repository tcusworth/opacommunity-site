# opacommunity.com — marketing site

Single-page landing site for OPA Community, served by a Cloudflare Worker
with static assets. No build step.

## Layout

- `public/` — the site: `index.html`, `404.html`, `robots.txt`, `sitemap.xml`,
  plus `_redirects` and `_headers` (applied by Cloudflare, not served as files)
- `src/worker.js` — handles `POST /api/subscribe` (newsletter sign-ups → Resend)
- `wrangler.jsonc` — Worker config

## Local preview

```bash
npm install
npx wrangler dev          # http://localhost:8787
```

For sign-ups to work locally, create `.dev.vars` (git-ignored):

```
RESEND_API_KEY=re_...
RESEND_SEGMENT_ID=...
```

## Deploy

```bash
npx wrangler secret put RESEND_API_KEY   # once
npx wrangler deploy
```

Set `RESEND_SEGMENT_ID` in `wrangler.jsonc` before the first deploy.

## Newsletter

The footer form posts to `/api/subscribe`. The Worker adds the email as a
Resend contact in the segment `RESEND_SEGMENT_ID` (or adds an existing
contact to that segment). The form shows the result inline; with JavaScript
off it falls back to a normal post and a redirect back to the page.

## Transition note

`netlify.toml` stays until the DNS cutover so Netlify can keep serving
`public/`. The newsletter form needs the Worker, so merge this branch only
at cutover. Delete `netlify.toml` afterwards.
