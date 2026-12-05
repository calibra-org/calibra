# Launch checklist

PLAN P6's and P10's launch items. Lines ticked `[x]` are machine-checked on every pull request or every `Marketing visual` run, and are listed so the owner can see what is already guarded. Unticked lines need a person, a real server or the owner. The accessibility, reduced-motion and RTL review is in `docs/a11y-checklist.md`.

## Machine-checked gates (CI)

- [x] JS and CSS budgets: shared first-load JS ≤ 140 KB gzip, `/` ≤ 150 KB, CSS ≤ 136 KB raw (gzip printed beside it). `check.yml` → `budgets.mjs --check`; the rulings are in `AGENTS.md` "Budgets".
- [x] Document budget: the server HTML of `/` is ≤ 70 KB gzip and ≤ 2,000 elements, with the hero frame ≤ 500. `check.yml` → `marketing-html.mjs`
- [x] No request leaves the origin from `/`, walked with every island and the map fetch. `check-no-third-party.mjs` (`check.yml`), `tests/shell.spec.ts`
- [x] No console error and no uncaught exception on any page. `tests/console.spec.ts`
- [x] axe-core reports zero WCAG 2.2 A/AA or best-practice violations in every project. `tests/a11y.spec.ts`
- [x] Visual baselines at 390, 768 and 1440, plus reduced motion at 390 and 1440: every section's final state, the hero's final state and timeline frames, the dialog, the menu sheet, `/start` and the 404 page. `tests/visual.spec.ts`, `tests/motion.spec.ts`. **The committed baselines come from CI only**: the first `Marketing visual` run after this lands writes them into the `marketing-screenshots` artifact. Review them and commit them under `apps/marketing/tests/__screenshots__/`; until then every visual test passes by writing a missing baseline. A laptop compares against its own git-ignored `tests/__screenshots__/local/`.
- [x] Head, JSON-LD, crawl files and icons on the built server. `tests/seo.spec.ts`
- [x] The production image refuses to serve a non-indexable origin. `deploy.sh` → `marketing_origin`, `deploy/rehearsal/smoke.sh`

## Before the apex goes live (owner)

- [ ] **The baselines are committed**: download `marketing-screenshots` from the first green `Marketing visual` run, look through every PNG, commit them, and confirm that the next run is green with zero diffs.
- [ ] **«دانه و دم» is not a real business** (PLAN §6 #5): search the name on Instagram, Torob, Digikala, Basalam and in the enamad registry. If it is taken, rename it in `src/mocks/demo-shop.ts` (the one place), re-render the share card (`scripts/render-og.mjs`) and regenerate the baselines.
- [ ] **Copy sign-off** of `messages/fa.json` (PLAN §6 #20), and every row in `docs/claims.md` ticked by a person.
- [ ] **Legal pages**: a lawyer has approved `/terms` and `/privacy`, and each is flipped to `final` in `src/content/legal.ts`. Otherwise they stay `draft` (banner + `noindex`), which is the launch fallback.
- [ ] **Person half of `docs/a11y-checklist.md`** done: keyboard, Persian screen reader, 200% zoom, forced colours, real phones.

## DNS and cut-over (owner, on the production server)

- [ ] **DNS A record** for `raayti.com` (and `www.raayti.com`) points to the production edge. Cloudflare is DNS only, proxy off. `./deploy.sh` → the `tls` step compares DNS with the public IP and waits for the certificate.
- [ ] **Apex cut-over in one deploy**: one `./deploy.sh <tag>` with a tag that has a `raayti-marketing:<tag>` image moves the apex to the landing, and `www.` plus the shop apex 301 to it (`deploy/caddy/Caddyfile`). No manual Caddy edit, and no second deploy.
- [ ] **Smoke from inside Iran** (an Iranian mobile network and a home line): `/` loads with fonts, the hero plays, the lead form posts and the number shows up in the console's leads list.
- [ ] **Smoke from outside Iran** (a non-Iranian VPS or VPN): the same page loads, `DOMAIN=raayti.com deploy/rehearsal/smoke.sh` is green, and the TLS certificate is the public one.
- [ ] **Rollback rehearsed**: `./deploy.sh --rollback` goes back to the previous recorded tag. A broken landing rolls back on its own to its previous image (`deploy/RUNBOOK.md` → Rollback). Write the current tag down before the cut-over.
- [ ] **Lab performance on production** (Lighthouse, mobile, throttled, median of 3 runs): Performance ≥ 95, Accessibility 100, SEO 100, LCP ≤ 1.8 s, CLS ≤ 0.02, tap INP ≤ 200 ms during hydration. Field vitals are deferred, because v1 has no client analytics.
- [ ] **Search Console**: add the TXT verification record for `raayti.com`, verify the property, then submit the sitemap (see "Production" below).

## Opening self-serve signup (owner, later)

Signup ships switched off at both ends: the marketing image is built with `NEXT_PUBLIC_SIGNUP_OPEN=false` (the `SIGNUP_OPEN` environment variable in `images.yml`, unset = false), so `/signup` is a 404 and every «شروع رایگان» opens the lead form; and the API's `SIGNUP_MODE` is `closed` unless set. Machine-checked: `tests/signup-closed.spec.ts` (flag off) and `tests/signup/signup.spec.ts` (`playwright.signup.config.ts`, flag on, against the scripted API stand-in: the happy path, every refusal, no JavaScript, axe).

- [ ] **Platform SMS provider** connected on the API (PLAN §6 #15): `SMS_DRIVER` + key, the OTP template approved (`SMS_TEMPLATE_OTP`). On staging, `SIGNUP_TEST_PHONES` with `RAAYTI_ENV=staging` instead.
- [ ] **API first, then the landing**: set `SIGNUP_MODE=review` on the API (the PLAN §6 #16 fallback: every new shop waits in the console's review tab), deploy, then set the GitHub environment's `SIGNUP_OPEN=true` and build the marketing image. The other order shows a signup page whose every submit answers «ثبت‌نام آنلاین فعلاً بسته است».
- [ ] **Live happy path on staging**: number → the SMS code → shop → the new admin, signed in, with the welcome banner. Locally the same run is `SIGNUP_LIVE_API=<api> pnpm --filter @raayti/marketing exec playwright test -c playwright.signup.config.ts live` against an API with `SIGNUP_MODE=open` and the mock SMS driver.
- [ ] **Meta description** revisited (it says «شماره‌تان را بگذارید»; see below).

## SEO, share cards, crawl files

The manual half of PLAN P6's ACCEPTANCE. The automated half runs on every build: `src/lib/metadata.test.ts` (title ≤ 60, description 120–160, `fa_IR`, no hreflang, the card's size, weight and version), `src/lib/structured-data.test.ts` (no `offers`), `src/lib/crawl.test.ts`, `messages/fa.test.ts` (copy hygiene, which covers the `meta` strings) and `tests/seo.spec.ts` against the built server. Everything below needs a human, a real staging URL, or the owner.

Tick each line on staging (`staging.raayti.com`) before the apex goes live, and again on `raayti.com` right after.

### Owner sign-off

- [x] **Meta description** — approved by the owner as drafted (2026-12-05). (`messages/fa.json` → `meta.description`). Drafted from PLAN P6.1's brief (Iranian gateways, shipping, SMS, "start with your number"), 145 characters:
  > فروشگاه اینترنتی خود را با درگاه زرین‌پال و زیبال، ارسال با تیپاکس و چاپار، پیامک و تقویم شمسی راه بیندازید. شماره‌تان را بگذارید تا خبرتان کنیم.

  It makes no "free" or trial claim while signup is closed. When signup opens (P9), revisit it: «شماره‌تان را بگذارید» no longer describes the CTA. Keep it 120–160 characters (the unit test fails otherwise).
- [x] **Title** (`meta.title`) — approved by the owner (2026-12-05): «فروشگاه‌ساز اینترنتی برای فروش در ایران | رایتی» (47 characters). After a month in Search Console, check which queries it wins and adjust.
- [ ] **Share-card alt text** (`meta.ogAlt`): «پنل مدیریت رایتی با داده‌های نمونهٔ فروشگاه «دانه و دم»».
- [ ] **Share card** (`public/og/home.png`): eyeball the PNG. Persian should be joined and read right to left, with nothing cut off. It is DOM only for now: the R4 background (PLAN §5) has not been delivered.
- [ ] **Centre square**: crop `public/og/home.png` to x 285–915 (630×630), the part WhatsApp's compact preview and Instagram DM's thumbnail show. The logo and the whole headline must be inside it. Repeat after every re-render, including the R4 one below.

### When the owner's assets land

- [ ] **R4 background**: save it as `src/app/[locale]/og-preview/og-bg.png`, put it under the floor light in `og-preview/page.tsx`, then run `pnpm --filter @raayti/marketing dev` and `node apps/marketing/scripts/render-og.mjs`. The script rewrites `src/content/og-image.ts` with the new hash, which changes the card's URL. Keep the logo and headline inside the centre 630 square (x 285–915). The PNG must stay ≤ 200 KB: if it is over, re-export the art flatter. Do not add `sharp`.
- [ ] **Logo SVG**: replace `src/app/icon.svg` and `components/brand/logo-slot.tsx`, and point `scripts/render-icons.mjs` at the new mark before rerunning it (`apple-icon.png` 180, `public/brand/icon-512-maskable.png`). Export `public/brand/logo-512.png` and set `brandFiles.logo512` in `src/content/brand.ts`: the `Organization` JSON-LD then carries `logo`. Rerender the share card too, since it shows the logo slot.
- [ ] **Legal pages final**: flip each one to `final` in `src/content/legal.ts`. That drops its `noindex` and adds it to the sitemap.
- [ ] **Public profiles** (Instagram, Telegram channel, LinkedIn): add them as `sameAs` on the `Organization` node in `src/lib/structured-data.ts`.

### Staging (owner, possibly over a VPN)

- [ ] `NEXT_PUBLIC_SITE_URL` is the staging origin, so the page says `noindex, nofollow` and `/robots.txt` disallows everything. Caddy also sends `X-Robots-Tag: noindex` (P7).
- [ ] [Rich Results Test](https://search.google.com/test/rich-results) on the staging URL: `Organization`, `WebSite`, `SoftwareApplication` and `FAQPage` parse with no errors. A missing `offers` or rating on `SoftwareApplication` shows up as a warning, which is expected (C17).
- [ ] An OG debugger ([opengraph.xyz](https://www.opengraph.xyz/) or Facebook's [Sharing Debugger](https://developers.facebook.com/tools/debug/)): the image, the Persian title and the description show, and the image is 1200×630.
- [ ] Lighthouse SEO = 100 on `/`. On staging the only expected failure is "page is blocked from indexing", because staging is `noindex` by design. Rerun on production for the 100.

### Messenger previews (paste the URL into a chat; one line per app)

Each preview should show the image, the Persian title the right way round, and the description where the app shows one.

- [ ] Telegram (desktop and phone)
- [ ] Bale
- [ ] WhatsApp
- [ ] Instagram DM

Telegram and WhatsApp cache a preview per URL. If an old card shows, the `?v=` hash did not change: rerun `render-og.mjs` and redeploy. For Telegram, `@WebpageBot` refreshes its cache.

### Production (right after the apex goes live)

- [ ] The production marketing image was **built** with `NEXT_PUBLIC_SITE_URL=https://raayti.com`, not promoted from staging. The image is built once per origin: a staging image on production would be `noindex` with a disallow-all `robots.txt` and staging canonicals, and nothing would fail.
- [ ] The production build has `NEXT_PUBLIC_SITE_URL=https://raayti.com`, so the page says `index, follow`, `/robots.txt` allows everything and names `https://raayti.com/sitemap.xml`, and the canonical is `https://raayti.com`.
- [ ] Submit the sitemap in Google Search Console and Bing Webmaster Tools (owner, VPN for Google).
- [ ] Lighthouse SEO = 100 on `https://raayti.com/`.
- [ ] `/og-preview` answers 404.
