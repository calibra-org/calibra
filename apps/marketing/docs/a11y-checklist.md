# Accessibility, reduced-motion and RTL checklist

PLAN §4 P10.3, P10.4 and P10.6. Each line is either **machine-checked**, ticked here and enforced by the spec named beside it on every `Marketing visual` run (`.github/workflows/marketing-visual.yml`), or a **person** line, left unticked for the owner or a reviewer. A machine-checked line that starts failing is a regression: fix the page, never untick the line.

How to run the machine half locally (each step alone; never next to another build or browser run):

```sh
NEXT_PUBLIC_HERO_TEST_HOOK=1 pnpm --filter @raayti/marketing build
pnpm --filter @raayti/marketing exec playwright test tests/a11y.spec.ts tests/reduced-motion.spec.ts tests/rtl.spec.ts tests/console.spec.ts
# with the evidence captures written to a folder as well as the report:
MK_AUDIT_DIR=/tmp/mk-audit pnpm --filter @raayti/marketing exec playwright test tests/reduced-motion.spec.ts tests/rtl.spec.ts
```

The projects are 390×844 (touch), 768×1024, 1440×900, and reduced motion at 390 and 1440 (`playwright.config.ts`).

Last machine run: 2026-12-05, local build of `feat/marketing-landing`. 399 tests passed and 186 were skipped as not applicable (for example, the phone menu at 1440). That covers the axe pass, both audits, the console check, every older probe, and all 77 local visual baselines, each stable on a second run with zero diffs.

## Automated accessibility (axe-core, WCAG 2.2 A/AA + best practice)

- [x] Zero violations on `/` after a full walk (every deferred band rendered, every in-view script held), in all five projects. `tests/a11y.spec.ts`
- [x] Zero violations in the open phone menu sheet (390). `tests/a11y.spec.ts`
- [x] Zero violations on every step of the sign-up and an error state, every project. `tests/signup/signup.spec.ts`
- [x] Zero violations on `/brand`, `/contact`, `/privacy`, `/terms` and the 404 page. `tests/a11y.spec.ts`
- [x] `jsx-a11y` lint clean: the plugin is on in `.oxlintrc.json`, and `oxlint apps/marketing` reports nothing.
- [x] Text contrast at AA for every token pair the landing uses. `src/styles/contrast.test.ts`. Axe cannot measure the hero's H1, sub-line and actions, because their background is a pseudo-element gradient; it lists them as "incomplete", not as passes. Those pairs are covered by `contrast.test.ts`, and the person check under "Zoom, colours" covers the rest.

## Structure and keyboard

- [x] Exactly one `h1` on each page. `tests/a11y.spec.ts` (structure)
- [x] Landmarks: one `banner`, one `main`, one `contentinfo`, all top-level, with unique labels. These are axe's `landmark-*` rules.
- [x] Skip link: the first Tab stop, visible when focused, pointing at `#main`. `tests/shell.spec.ts` (Tab walk)
- [x] Every Tab stop on `/`, from the skip link to the footer's last link, shows a 2px outline or the focus halo that its resting state does not have (a visible outline colour, or a box-shadow that differs from the resting one and paints). `tests/a11y.spec.ts` (structure)
- [x] The sign-up: focus goes to the field a refusal names, else to the field the new step asks for, else to its heading. `tests/signup/signup.spec.ts`
- [x] The phone menu: Esc closes it and focus returns to the trigger. `tests/shell.spec.ts`
- [x] The hero control works from the keyboard, and its name («توقف» / «ادامه» / «پخش دوباره») carries the state. `tests/motion.spec.ts`
- [x] The hero frame is `aria-hidden` and `inert`, and the story is told once, by one screen-reader sentence outside it. `tests/a11y.spec.ts` (structure), `tests/hero.spec.ts`
- [x] Latin runs carry `lang="en"` through `<bdi>` (the `richTags.bdi` renderer, and `IsolatedText` for demo data). No Latin text sits outside an isolated run. `messages/fa.test.ts`, `tests/rtl.spec.ts`
- [x] No console error and no uncaught exception on any page. `tests/console.spec.ts`

### Person checks (owner or reviewer)

- [ ] **Keyboard only, whole page:** Tab from the address bar to the footer and back with Shift+Tab. Open and close the FAQ rows with Enter and Space, go to the sign-up from a CTA, submit a mistyped number and fix it, and choose a kind of shop. Nothing traps focus, and nothing is reachable that you cannot see.
- [ ] **Screen reader in Persian:** NVDA with Firefox or Chrome on Windows, *or* TalkBack on Android with a Persian voice. Listen to the hero: the summary is read once and the dashboard is skipped. Listen to one chapter: eyebrow, heading, description, then the feature list. Listen to the FAQ and the sign-up, including an error line and the live address check. Latin terms (ZarinPal, SMS, CSV) are spoken as English.
- [ ] **Zoom 200%** at 1440 (browser zoom, not pinch): no text is cut off, nothing overlaps, and there is no sideways scroll, apart from the product shots, which crop by design.
- [ ] **Forced colours** (Windows High Contrast, or Chrome DevTools > Rendering > `forced-colors: active`): the focus rings, the CTA borders, the FAQ separators and the sign-up's kind tiles stay visible.
- [ ] **Text spacing** (the WCAG 1.4.12 bookmarklet): the FAQ, the sign-up and the chapter feature lists keep all their text.
- [ ] **Real phone:** on an Android phone with Chrome and on an iPhone with Safari, tap targets feel large enough, the bottom sheet opens over the keyboard, and the number field brings up the phone keypad.

## Reduced motion (§3.5 motion table)

Every row runs in the 390 and 1440 reduced-motion projects (`tests/reduced-motion.spec.ts`). Each test asserts the table's reduced-motion column and saves one capture per effect (`rm-NN-*.png`, attached to the report and written to `$MK_AUDIT_DIR`).

- [x] H1, sub-line and actions are at rest from the first frame: opacity 1, nothing running. `rm-01-hero-copy`
- [x] Hero frame E1–E4 is visible, with the shine parked (`animation-name: none`). `rm-02-hero-frame`
- [x] Hero S1–S6 shows the final state, with the control hidden and the director chunk never fetched. `rm-03-hero-story`
- [x] The hero scroll shine is off after scrolling. `rm-04-hero-scrolled`
- [x] The DM card, chapters 2 and 3, the craft band and continuity show their final states without starting a script (no `data-seen`, nothing running). `rm-05` … `rm-09`
- [x] The Composer reorder shows the final order with no FLIP running. `rm-10-composer`
- [x] The map is filled, with the tooltip shown from 768 up. Under 768 the tooltip is dropped from the card on purpose (`map.css`). `rm-11-map`
- [x] The dialog never slides (no transform transition), and the FAQ opens with nothing running. `rm-12-dialog`, `rm-13-faq-open`
- [x] Nothing is still moving anywhere after the page has been walked top to bottom. `tests/reduced-motion.spec.ts`
- [x] Save-Data gets the same final states as reduced motion. `tests/motion.spec.ts`
- [ ] **Person:** look through the `rm-*` captures from the last run (CI's `marketing-screenshots` artifact, or `MK_AUDIT_DIR`) against the table. Each one is a finished, calm state, with no half-faded element.
- [ ] **Person:** on a real device with "Reduce motion" on (iOS: Settings > Accessibility > Motion; Android: Remove animations), scroll the whole page. Nothing animates except the hover and focus colour changes.

## RTL review (P10.6)

`tests/rtl.spec.ts`, in the three motion projects. Evidence captures are named `rtl-NN-*.png`.

- [x] The document is `dir="rtl"`, and every directional icon (`ArrowEnd`, `ChevronEnd`, …) is mirrored. No sideways lucide arrow outside the product mocks bypasses the logical aliases. `rtl-01-hero-actions-arrow`
- [x] The hero's slide-ins (toast, order sheet) are signed by `--mk-dir: -1`, so they enter from the inline end, and their boxes are measured: the toast's resting place, and from 1024 up the open sheet, sit in the visible frame's left half. `rtl-02-hero-final`. The hero timeline baselines (`hero-t*.png`) pin the frames themselves.
- [x] Shot masks fade toward the left (inline end) at 1440, 1024 and 768. Under 768 a shot is one focal card with a bottom fade only. `rtl-03-mask-{1440,1024,768}`
- [x] Lit corners (`--edge-x: 100%`) and the parked hero shine (`--mx` = 100%) sit top right. `rtl-04-hero-shine`
- [x] Floating cards (theme, refund, slot) hang past the shot's left edge from 1024 up. `rtl-05-float-{1,2,3}`
- [x] An in-page anchor jump (`/#features`, from the nav or the phone sheet) lands its heading below the header. `rtl-06-anchor-features`
- [x] No hover state on a touch phone: `(hover: hover) and (pointer: fine)` is false at 390, and every `:hover` rule in the page's CSS sits behind a `(hover: hover)` media query.
- [x] Chart time runs left to right: in every sparkline the latest point is the rightmost one, and no chart is mirrored.
- [x] Digits are Persian, and Latin is isolated: no ASCII digit and no Latin letter appears in visible text outside `<bdi>`, `lang="en"` or `dir="ltr"`. This P10 run found «فیلتر کاغذی V60» outside an isolate in the hero and the Composer, and it is fixed (`src/mocks/isolated-text.tsx`).
- [x] No carousel: no carousel or slide role, no horizontal snap strip, and no sideways scroller.
- [ ] **Person:** look through the `rtl-*` captures and the section baselines. Arrows point left for "forward", toasts and sheets come from the left, the fades sit on the left edge, and codes, URLs and tracking numbers read left to right inside Persian sentences.

## Not automatable here (owner)

- [ ] Copy sign-off of `messages/fa.json` (PLAN §6 #20), and the claims in `docs/claims.md` re-checked by a person.
- [ ] Lighthouse on production (mobile, throttled): Performance ≥ 95, Accessibility 100, SEO 100, LCP ≤ 1.8 s, CLS ≤ 0.02, tap INP ≤ 200 ms during hydration. This needs the live origin; see `docs/launch-checklist.md`.
