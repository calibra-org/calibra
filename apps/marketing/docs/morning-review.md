# Morning review: the raayti.com landing (`feat/marketing-landing`)

Written by the final reviewer on 2026-12-05 for the owner. The branch holds P0–P7 and the automated half of P10 on top of `integration/dashboard`. Nothing has been pushed, opened as a PR or deployed. Signup (P8–P9) is **not** built: the SMS provider has not been chosen, so every «شروع رایگان» still ends in the "leave your number" form.

The contract is `.claude/research/PLAN.md` in your checkout. Standing rules for this app are in `apps/marketing/AGENTS.md`. The checklists are `docs/a11y-checklist.md`, `docs/launch-checklist.md` and `docs/claims.md`.

## 1. What shipped, by phase

| Phase | What you get |
|---|---|
| **P0** Scaffold | `apps/marketing`: a static Persian Next.js 16 app on port 3003, `marketing` commit scope, root `AGENTS.md` map row. Two lint rules: `no-fa-tracking` (no letter-spacing on Persian) and `marketing-violet-scope` (violet only on actions and in product mocks). |
| **P1** Tokens, fonts, shell | Your admin's Calm Neutral light tokens, copied and drift-tested against `apps/admin`. Self-hosted Estedad 600 (display) and Vazirmatn (body), with no request to Google. Header, footer, page shell, and a measurement harness (JS/CSS budgets, HTML probe, third-party check). Number formatters and the JSON-LD escaper moved to `@raayti/shared`. |
| **P2** Hero, static | A true-size DOM copy of the «دانه و دم» admin dashboard inside a bezel frame. It is cropped from 1296px down and restyled into a 358×520 phone card under 768. The hero stays within its 500-element budget. |
| **P3** Hero motion | The 6.4 s story plays once after a CSS entrance: a new-order toast, the orders chip goes 11→12, KPIs roll 37→38 and 45.8→47.6, the order sheet opens on #1048 with its SMS timeline, then the chip drops back to 11. It has pause / resume / replay. Reduced motion and Save-Data show the final state with no script. |
| **P4** Sections | The integrations strip (official logos with Persian names), the manifesto, the Instagram DM section ending on order #1048, and four chapters: the Composer with a section reorder, orders with the refund dialog, shipping with the delivery-slot card, and the orders map of Iran's provinces. Then the craft band (autosave, Persian dates, back-in-stock). Every claim is listed with its evidence in `docs/claims.md`. |
| **P5** Trust and lead pipeline | **API:** `POST /api/v1/leads` (Iranian mobiles only, upsert per phone, silent bot drop kept as `spam`, hashed IP/UA, per-IP and per-phone limits, a global SMS cap). Optional operator alerts over Bale and SMS, off until configured. **Console:** a leads page at `g l` with masked phones, a settle-then-persist status select and an inline note. **Landing:** the continuity section, an FAQ (native `<details>` + `FAQPage` JSON-LD), the final CTA with an empty "your shop" dashboard and the inline lead form, a modal/bottom-sheet lead dialog on every CTA, the no-JS `/start` result page, full footer columns, draft legal pages (`noindex`), and 404 and error pages. |
| **P6** SEO | Metadata with the `fa_IR` card and per-page canonicals. `Organization`, `WebSite` and `SoftwareApplication` JSON-LD with no `offers`. Favicon, touch and maskable icons, a manifest, and robots/sitemap that index production only. A 1200×630 share card rendered by a real browser, so Persian is shaped correctly. |
| **P7** Deploy, edge, spin, CI | A standalone Dockerfile on :3003. The image is built once per origin and never promoted. The apex serves the landing with its CSP and edge caching, and `www.` plus the shop apex 301 to it. The landing has its own image tag, so a broken landing rolls back alone. Production deploys fail on a staging-origin image. CI builds the image and gates JS, CSS, the HTML document and third-party requests on every PR. There is an opt-in spin role `--with-marketing`. A page posted from an older deploy reloads once. |
| **P10** QA (automated half) | Playwright projects at 390 (touch), 390 reduced, 768, 1440 and 1440 reduced. They cover a zero-violation axe pass on every page and overlay, a reduced-motion audit per motion-table row, the RTL checklist, no console errors, one `h1` per page, a visible focus ring at every Tab stop, and visual baselines for every section. The CI workflow `Marketing visual` produces the committed baselines. Checklists and the cut-over steps are in `docs/`. |

## 2. Run it locally

```sh
cd /home/inf1nite-lo0p/calibra-org/raayti-marketing
pnpm install
cp apps/marketing/.env.example apps/marketing/.env.local     # then edit API_BASE_URL (below)
pnpm --filter @raayti/marketing dev                          # http://localhost:3003  (same as pnpm dev:marketing)
```

**Pointing it at an API.** Only the lead form talks to the API, from the server action and never from the browser. `API_BASE_URL` in `apps/marketing/.env.local` is that API's origin, runtime-only:

- Against your running local spin: `just spin-url api` prints the API's host URL (for example `http://localhost:13xxx/`). Put it in `API_BASE_URL` without the trailing slash. The leads then show up in the console's leads page on that spin.
- Or let spin run the landing for you: `just spin --with-marketing` (or `pnpm spin <slug> --with-marketing`) renders `.env.local` itself and serves the site at `https://www.<slug>.raayti.localhost:<caddy>`.
- With `API_BASE_URL` unset, or the API down, the form shows its "try again later" copy. Everything else works with no API.
- `?hero=final` jumps the hero to its final state. It works in dev, and in a build only with `NEXT_PUBLIC_HERO_TEST_HOOK=1`.

Production-like check (each step alone; the build is heavy):

```sh
NEXT_PUBLIC_HERO_TEST_HOOK=1 pnpm --filter @raayti/marketing build
node scripts/perf/budgets.mjs --check --apps marketing
node scripts/perf/marketing-html.mjs --max-gzip-kb 70 --max-elements 2000 --selector ".mk-hero-frame" --max-selector-elements 500
pnpm --filter @raayti/marketing start                       # :3003, then in another shell:
node scripts/check-no-third-party.mjs --url http://localhost:3003/
pnpm --filter @raayti/marketing exec playwright test --grep-invert @visual   # reuses the server on :3003
```

## 3. Budgets: the rulings and tonight's numbers

The build lead made these rulings tonight. They are recorded in `apps/marketing/AGENTS.md` → "Budgets", and they are yours to confirm or overturn. You prefer quality over size, so no polish was stripped to meet a number.

| Budget | PLAN §1 | Ruling | Measured on tonight's final build |
|---|---|---|---|
| CSS | 50 KB raw | **136 KB raw** (measured size rounded up + 15%), gzip reported beside it | **117.5 KB raw / 23.1 KB gzip** |
| Shared first-load JS | 135 KB gzip | **140 KB gzip** | **139.4 KB** (0.6 KB left) |
| `/` first-load JS | 150 KB gzip | unchanged | within (`budgets.mjs` passes) |
| DOM | 1,500 nodes after a full scroll | **2,000 elements in the server HTML of `/`**, hero ≤ 500 | **1,790 elements, hero 479** (about 1,840 live after a full scroll) |
| HTML of `/` | 60 KB compressed | **70 KB gzip (owner, 2026-12-05)** | **59.1 KB gzip, 48.1 KB zstd** (10.9 KB left) |
| Third-party requests | none | unchanged | **none** (54 requests, all same-origin) |
| Lab LCP ≤ 1.8 s, CLS ≤ 0.02, Lighthouse | PLAN | unchanged | not measured tonight: needs staging (`docs/launch-checklist.md`) |

No dead CSS was found in this pass. **Open decision:** the shared-JS and HTML lines are effectively full, so the next UI change will turn CI red. The lead recommends giving them the CSS treatment (measured + 15%: JS → 161 KB gzip, HTML → 68 KB gzip) and keeping the LCP/CLS gates as the real guard. Until you rule, `scripts/perf/budgets/marketing.json` and the CI flags stay at 140 / 60.

## 4. Gate results tonight (each run once, alone)

Every gate passed, so this review made no code fix.

| Command | Result |
|---|---|
| `pnpm --filter @raayti/marketing typecheck` | pass |
| `pnpm --filter @raayti/marketing test` | pass, 385 tests |
| `NEXT_PUBLIC_HERO_TEST_HOOK=1 pnpm --filter @raayti/marketing build` | pass (`/` static, `/start` dynamic) |
| `node scripts/perf/budgets.mjs --check --apps marketing` | within budget (shared 139.4 KB, CSS 117.5 KB raw / 23.1 KB gzip) |
| `node scripts/perf/marketing-html.mjs` with the CI flags | pass (59.1 KB gzip, 1,790 elements, hero 479) |
| `node scripts/check-no-third-party.mjs --url http://localhost:3003/` | ok, 54 requests, all same-origin |
| `playwright test --grep-invert @visual` (5 projects, against `next start`) | 368 passed, 147 skipped as not applicable, 0 failed (7.4 min) |
| `pnpm --filter @raayti/platform typecheck` / `test` | pass / 155 tests |
| `pnpm --filter @raayti/lint test` | 450 tests pass |
| `packages/spin` tests | 112 tests pass |
| Japa: `tests/functional/public/leads.spec.ts`, `tests/functional/platform/leads.spec.ts` | 18 + 7 pass (against the local test database, never the spin) |
| `pnpm lint` | exit 0. 154 warnings, none in `apps/marketing`; all are older ones in admin, web and spin |
| `pnpm format` | pass |
| `pnpm typecheck` | 14 / 14 tasks pass |

The `@visual` baselines were not compared tonight. They are CI-only (see §6.6).

## 5. Final visual review

The captures are in `.claude/research/build/final2/` in your checkout:

- **Full page:** `full-{1440,768,390}.png`, each with a `-reduced` twin.
- **Hero timeline at 1440:** `hero-t01500…t10500-1440.png`, nine frames.
- **Hero final state:** `hero-final-1440.png`.

All captures are on the production build. None of the six full-page renders has a console error or a horizontal scroll.

I compared the page with Linear's full page (`.claude/research/playwright/home-full.png`). The pacing is similar: one product hero, a logo rail, a manifesto statement, then chapter after chapter of real product UI with a feature list under each, a quiet FAQ and a centred closing CTA. Ours runs longer (12,500px against 10,000 at 1440) because every chapter shot is a full admin screen. That is the right trade for a product nobody has seen yet.

**The bottom of the page is now finished.** At P4 the end read as placeholders. It now has the FAQ, the final CTA's empty "your shop" dashboard with the inline form, and full footer columns, so the page holds together as one piece.

What still keeps it short of world-class is owner input, not code:

1. **Grey product tiles** in the Composer, the DM card and the hero's top products. These need the R1/R2 images and are the most visible weak spot.
2. **Placeholder logo.**
3. **No support section, and a slimmer footer**, until the support channels exist.

Things that look odd but are intended:

- **Below 1024px the hero holds at S3.** That is the 12-order chip with #1048 still «در حال پردازش», because the order sheet would open off-canvas. This follows PLAN §3.2.
- **Motion-on captures** catch some in-view scripts mid-play. The reduced-motion captures show every final state.

I found no small, safe visual defect worth a commit.

## 6. Deviations from PLAN that need your sign-off

1. **Budgets** (§3 above): CSS 50 → 136 KB raw; DOM counted on the server HTML (2,000, hero 500) instead of 1,500 after a scroll; shared JS 135 → 140 KB. Plus the open JS/HTML decision.
2. **Hero control has no `aria-pressed`** (PLAN §3.2 asked for it). The button's name («توقف» / «ادامه» / «پخش دوباره») carries the state. A changing name and a pressed state would contradict each other for a screen reader.
3. **Edge stale window for documents is 5 minutes, not a day** (P7.6). A day-long window serves exactly the returning visitors it would break: a cached page posts a lead to a server action the new image no longer knows. Paired with a one-time reload on that error.
4. **One short-lived cookie.** The site sets no cookies, except one: after a failed **no-JS** lead submit, the typed values ride to `/start` in a one-minute `httpOnly` flash cookie (`mk_lead_flash`), never in the URL.
5. **Craft card 1 title** reads «روشن و خاموش، بی‌دکمهٔ ذخیره» instead of «بدون دکمهٔ ذخیره», so it claims only what the toggles do.
6. **Visual baselines are not committed yet.** By design they come only from CI's Linux image. The first `Marketing visual` run writes them to the `marketing-screenshots` artifact for you to review and commit.
7. **`motion` (approved) is not used** in v1. The hero is CSS plus a small WAAPI director.
8. **Not built:** P8–P9 (self-serve signup, OTP, trial, CTA flip). Continuity card 3 («اگر اشتراک را ادامه ندهید؟») and the FAQ day-15 item wait for P9, as the plan says.

## 7. Waiting on you

| What | Where it goes | Until then |
|---|---|---|
| **Images R1-a…e (products), R2 (storefront banner), R4 (share-card background)** | Prompts and the style block: `.claude/research/PLAN.md` §5 in your checkout (ChatGPT, one thread, R1-a first). Deliver to `apps/marketing/public/art/…` and, for R4, `src/app/[locale]/og-preview/og-bg.png` | grey placeholder tiles in the Composer, DM and hero product slots; DOM-only share card |
| **Logo SVG** (mark + «رایتی» + "Raayti"), `logo-512.png` | `components/brand/logo-slot.tsx`, `src/app/icon.svg`, then `scripts/render-icons.mjs` and `render-og.mjs`; set `brandFiles.logo512` in `src/content/brand.ts` | placeholder tile + Estedad wordmark; no `Organization.logo` |
| **Support details**: landline, hours, Bale/Telegram handles, response time | `src/content/support.ts` | no support section, no «پشتیبانی» footer column, no Bale nudge on the lead success line |
| **Legal entity**: name, address, postcode, landline, email; a lawyer for `/terms` and `/privacy` | `src/content/legal.ts` → `final` | pages stay «پیش‌نویس» + `noindex`, out of the sitemap |
| **Bale bot** token + chat id (or an ops mobile for SMS) for new-lead alerts | API env `OPS_BALE_BOT_TOKEN`, `OPS_BALE_CHAT_ID` (or `OPS_SMS_TO`) | leads appear only in the console list |
| **SMS provider** (Kavenegar or SMS.ir), OTP template approval | P8 blocker; then API `SIGNUP_MODE` and admin `ADMIN_PHONE_LOGIN=true` | signup stays closed; the lead form continues; the shop admin's login is email only (no mobile tab) |
| **Enamad** for raayti.com + embed terms | footer slot; add its origin to the CSP in `deploy/caddy/Caddyfile` **and** to `check-no-third-party.mjs --allow` | no seal slot rendered |
| «پول فروش کجا واریز می‌شود؟» answer; retention policy after the trial | `messages/fa.json` | the FAQ item and «چیزی پاک نمی‌شود» are omitted |
| Confirm «دانه و دم» is not a real shop | `src/mocks/demo-shop.ts` (one place) | — |
| Copy sign-off of `messages/fa.json`; tick `docs/claims.md`; person half of `docs/a11y-checklist.md` | — | — |
| Budget rulings (§3) and the deviations (§6) | `apps/marketing/AGENTS.md` "Budgets" | CI holds JS 140 / HTML 70 |

## 8. Merge and deploy to staging, once you approve

You merge yourself, straight to `main`, no PR (your workflow). The branch is based on `integration/dashboard`.

1. **Merge.** From your checkout (`/home/inf1nite-lo0p/calibra-org/calibra`):
   ```sh
   git fetch
   git switch integration/dashboard          # or main, if integration/dashboard has landed there
   git merge --ff-only feat/marketing-landing   # if it refuses: git merge feat/marketing-landing, resolve, rerun the gates
   ```
   Then bring it to `main` the way you usually do, and push.
2. **Gates on the merged tree** (each alone): `pnpm lint`, `pnpm format`, `pnpm typecheck`, `pnpm --filter @raayti/marketing test`, the marketing build + budgets + HTML probe, and the lead Japa specs (`cd apps/api && node ace test --files tests/functional/public/leads.spec.ts --files tests/functional/platform/leads.spec.ts`, against the test database).
3. **Push to `main`.** `check.yml` runs the marketing build, budgets and third-party check. `Marketing visual` runs the Playwright projects and uploads `marketing-screenshots`: review those PNGs and commit them under `apps/marketing/tests/__screenshots__/` in a follow-up commit, then confirm the next run is green with zero diffs.
4. **Build the staging image set.** The marketing image bakes its origin in, so it must be built for staging:
   ```sh
   gh workflow run images.yml --ref main -f environment=staging
   ```
   This needs the `staging` GitHub environment from `deploy/RUNBOOK.md` → "GitHub staging environment" (`RAAYTI_DOMAIN=staging.raayti.com`, registry variables). It pushes `raayti-{api,admin,platform,web,marketing}:<sha>-staging`.
5. **DNS**: `staging.raayti.com` (and `www.staging.raayti.com`) A records point to the staging VPS (Cloudflare DNS only).
6. **Deploy staging:**
   ```sh
   ssh deploy@<staging-vps> 'cd /srv/raayti/deploy && git pull --ff-only && ./deploy.sh <sha>-staging'
   ```
   `deploy.sh` migrates (the new `platform_leads` table, additive), restarts, gates the commerce release, then gates the landing on its own (`/api/health`). Optional lead alerts: add `OPS_BALE_BOT_TOKEN` / `OPS_BALE_CHAT_ID` (and `LEAD_SMS_PER_HOUR`, `LEAD_IP_PER_HOUR` if you want non-defaults) to the server's `.env` before deploying.
7. **Check staging**: `DOMAIN=staging.raayti.com deploy/rehearsal/smoke.sh`. Then open `https://staging.raayti.com/` and confirm it says `noindex` and `/robots.txt` disallows everything (correct for staging). Submit a real number through the form and see it in the console's leads page. Then work through the "Staging" and "Messenger previews" parts of `docs/launch-checklist.md` and run Lighthouse (median of 3, mobile).
8. **Production** comes later and is a separate image build from the production environment (never promote the staging image). The cut-over steps are in `docs/launch-checklist.md` → "DNS and cut-over".
