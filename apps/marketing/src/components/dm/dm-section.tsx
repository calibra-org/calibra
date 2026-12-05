import { getTranslations } from "next-intl/server";

import { ShotStage } from "#/components/chapter/shot-stage";
import { Container } from "#/components/layout/container";
import { DM_BEATS } from "#/mocks/storefront-card/beats";
import { StorefrontCard } from "#/mocks/storefront-card/storefront-card";

const ROWS = ["price", "payment", "address"] as const;

/**
 * «برای فروشنده‌های اینستاگرام» (PLAN §3.1 row 4, trust §5): the Instagram seller's daily pain, without
 * claiming an Instagram integration (none exists, analysis 08 §0.2). The copy column holds the
 * eyebrow, the H2, the sub-copy and three before → after rows (the chat habit struck through in
 * `--faint`, the shop's answer in ink). The other column holds the storefront card (`StorefrontCard`
 * in a `card` `ShotStage`), whose ≤ 4.5 s script ends on «سفارش #۱۰۴۸ ثبت شد», the order the hero
 * received.
 *
 * At 1024 and up: copy at the start (right), vertically centred on the card, which is centred in
 * the end half. Below: heading, then the card, then the rows (heading before the shot, README
 * "Chapter shot order on mobile"). The card is decoration; one sentence for screen readers says what
 * it shows, and each struck line is read as «به‌جای …».
 */
export async function DmSection() {
    const t = await getTranslations("dm");
    return (
        <section aria-labelledby="dm-title" className="mk-deferred py-(--mk-section-y) [--mk-cis:1100px]">
            <Container className="grid gap-x-16 lg:grid-cols-2 lg:grid-rows-[1fr_auto_auto_1fr]">
                <div className="lg:col-start-1 lg:row-start-2">
                    <p className="text-mk-label text-faint">{t("eyebrow")}</p>
                    <h2 id="dm-title" className="mt-3 max-w-[16em] font-display text-mk-display-2 text-foreground-heading">
                        {t("title")}
                    </h2>
                    <p className="mt-6 max-w-[36rem] text-mk-lede text-muted-foreground">{t("sub")}</p>
                </div>
                <div className="flex justify-center max-lg:mt-(--mk-chapter-gap) lg:col-start-2 lg:row-span-4 lg:row-start-1">
                    <ShotStage variant="card" heights={{ lg: 720, sm: 660 }} beats={DM_BEATS}>
                        <StorefrontCard orderPlaced={t("orderPlaced")} />
                    </ShotStage>
                    <p className="sr-only">{t("cardSummary")}</p>
                </div>
                <ul
                    data-dm-rows=""
                    className="mt-12 max-w-[36rem] max-lg:mt-(--mk-chapter-gap) max-md:mt-10 lg:col-start-1 lg:row-start-3"
                >
                    {ROWS.map((row) => (
                        <li key={row} className="flex flex-col gap-1 border-border border-t py-4 last:border-b">
                            <span className="text-mk-small text-faint">
                                <span className="sr-only">{t("insteadOf")} </span>
                                <s className="decoration-1">{t(`rows.${row}Before`)}</s>
                                <span className="sr-only">، </span>
                            </span>
                            <span className="text-mk-title-sm text-foreground">{t(`rows.${row}After`)}</span>
                        </li>
                    ))}
                </ul>
            </Container>
        </section>
    );
}
