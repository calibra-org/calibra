# Launch checklist: SEO, share cards, crawl files

The manual half of PLAN P6's ACCEPTANCE. The automated half runs on every build: `src/lib/metadata.test.ts` (title ≤ 60, description 120–160, `fa_IR`, no hreflang, the card's size, weight and version), `src/lib/structured-data.test.ts` (no `offers`), `src/lib/crawl.test.ts`, `messages/fa.test.ts` (copy hygiene, which covers the `meta` strings) and `tests/seo.spec.ts` against the built server. Everything below needs a human, a real staging URL, or the owner.

Tick each line on staging (`staging.raayti.com`) before the apex goes live, and again on `raayti.com` right after.

## Owner sign-off

- [ ] **Meta description** (`messages/fa.json` → `meta.description`). Drafted from PLAN P6.1's brief (Iranian gateways, shipping, SMS, "start with your number"), 145 characters:
  > فروشگاه اینترنتی خود را با درگاه زرین‌پال و زیبال، ارسال با تیپاکس و چاپار، پیامک و تقویم شمسی راه بیندازید. شماره‌تان را بگذارید تا خبرتان کنیم.

  It makes no "free" or trial claim while signup is closed. When signup opens (P9), revisit it: «شماره‌تان را بگذارید» no longer describes the CTA. Keep it 120–160 characters (the unit test fails otherwise).
- [ ] **Title** (`meta.title`): «فروشگاه‌ساز اینترنتی برای فروش در ایران | رایتی» (47 characters). After a month in Search Console, check which queries it wins and adjust.
- [ ] **Share-card alt text** (`meta.ogAlt`): «پنل مدیریت رایتی با داده‌های نمونهٔ فروشگاه «دانه و دم»».
- [ ] **Share card** (`public/og/home.png`): eyeball the PNG. Persian should be joined and read right to left, with nothing cut off. It is DOM only for now: the R4 background (PLAN §5) has not been delivered.
- [ ] **Centre square**: crop `public/og/home.png` to x 285–915 (630×630), the part WhatsApp's compact preview and Instagram DM's thumbnail show. The logo and the whole headline must be inside it. Repeat after every re-render, including the R4 one below.

## When the owner's assets land

- [ ] **R4 background**: save it as `src/app/[locale]/og-preview/og-bg.png`, put it under the floor light in `og-preview/page.tsx`, then run `pnpm --filter @raayti/marketing dev` and `node apps/marketing/scripts/render-og.mjs`. The script rewrites `src/content/og-image.ts` with the new hash, which changes the card's URL. Keep the logo and headline inside the centre 630 square (x 285–915). The PNG must stay ≤ 200 KB: if it is over, re-export the art flatter. Do not add `sharp`.
- [ ] **Logo SVG**: replace `src/app/icon.svg` and `components/brand/logo-slot.tsx`, and point `scripts/render-icons.mjs` at the new mark before rerunning it (`apple-icon.png` 180, `public/brand/icon-512-maskable.png`). Export `public/brand/logo-512.png` and set `brandFiles.logo512` in `src/content/brand.ts`: the `Organization` JSON-LD then carries `logo`. Rerender the share card too, since it shows the logo slot.
- [ ] **Legal pages final**: flip each one to `final` in `src/content/legal.ts`. That drops its `noindex` and adds it to the sitemap.
- [ ] **Public profiles** (Instagram, Telegram channel, LinkedIn): add them as `sameAs` on the `Organization` node in `src/lib/structured-data.ts`.

## Staging (owner, possibly over a VPN)

- [ ] `NEXT_PUBLIC_SITE_URL` is the staging origin, so the page says `noindex, nofollow` and `/robots.txt` disallows everything. Caddy also sends `X-Robots-Tag: noindex` (P7).
- [ ] [Rich Results Test](https://search.google.com/test/rich-results) on the staging URL: `Organization`, `WebSite`, `SoftwareApplication` and `FAQPage` parse with no errors. A missing `offers` or rating on `SoftwareApplication` shows up as a warning, which is expected (C17).
- [ ] An OG debugger ([opengraph.xyz](https://www.opengraph.xyz/) or Facebook's [Sharing Debugger](https://developers.facebook.com/tools/debug/)): the image, the Persian title and the description show, and the image is 1200×630.
- [ ] Lighthouse SEO = 100 on `/`. On staging the only expected failure is "page is blocked from indexing", because staging is `noindex` by design. Rerun on production for the 100.

## Messenger previews (paste the URL into a chat; one line per app)

Each preview should show the image, the Persian title the right way round, and the description where the app shows one.

- [ ] Telegram (desktop and phone)
- [ ] Bale
- [ ] WhatsApp
- [ ] Instagram DM

Telegram and WhatsApp cache a preview per URL. If an old card shows, the `?v=` hash did not change: rerun `render-og.mjs` and redeploy. For Telegram, `@WebpageBot` refreshes its cache.

## Production (right after the apex goes live)

- [ ] The production marketing image was **built** with `NEXT_PUBLIC_SITE_URL=https://raayti.com`, not promoted from staging. The image is built once per origin: a staging image on production would be `noindex` with a disallow-all `robots.txt` and staging canonicals, and nothing would fail.
- [ ] The production build has `NEXT_PUBLIC_SITE_URL=https://raayti.com`, so the page says `index, follow`, `/robots.txt` allows everything and names `https://raayti.com/sitemap.xml`, and the canonical is `https://raayti.com`.
- [ ] Submit the sitemap in Google Search Console and Bing Webmaster Tools (owner, VPN for Google).
- [ ] Lighthouse SEO = 100 on `https://raayti.com/`.
- [ ] `/og-preview` answers 404.
