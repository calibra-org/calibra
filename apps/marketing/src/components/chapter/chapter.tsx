import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { Container } from "#/components/layout/container";
import { ChevronDown } from "#/icons";
import { richTags } from "#/lib/i18n/rich";
import type { ScriptBeat } from "#/lib/in-view-script";

import { type ShotHeights, ShotStage } from "./shot-stage";

export type ChapterKey = "build" | "sell" | "ship" | "know";

interface ChapterProps {
    /** The chapter's namespace under `ch` in `messages/fa.json`: eyebrow, title, description, features. */
    chapter: ChapterKey;
    /** The section's in-page anchor (`#features`, `#payment-shipping`), when it is one. */
    id?: string;
    /** The product shot: DOM at its true admin size, which restyles itself to one card under 768. */
    shot: ReactNode;
    /** A card overlapping the shot, outside the mask (the refund dialog, the slot card). */
    floating?: ReactNode;
    /** Which piece is the single card under 768. */
    mobileFocus?: "shot" | "float";
    /** From 1024 up, the shot's top band kept clear of the side fade (`ShotStage`'s `clearTop`). */
    clearTop?: number;
    /** The stage's fixed heights; Linear's 620 by default, 320 on a phone. */
    heights?: ShotHeights;
    /** The shot's in-view script, ≤ 5 s. */
    beats?: readonly ScriptBeat[];
    /** The beat at which the shot reorders its `[data-flip]` pieces (the Composer's sections). */
    flipOn?: string;
}

const DEFAULT_HEIGHTS: ShotHeights = { lg: 620, sm: 320 };

/**
 * The shared chapter shell (PLAN §3.1 rows 5–8, §3.3a, craft §2.6), Linear's: a header, the product
 * shot, a feature list. No chapter re-implements any of it.
 *
 * - Header: at 1024 and up a two-column grid, the eyebrow and H2 in the start half and the
 *   description in the end half, both sitting on the header's baseline row (Linear pins the title
 *   to the bottom). Below 1024 one column: eyebrow, H2, description.
 * - Shot: `ShotStage` (composite masks, open-bottom radius, lit corner, floating slot, single-card
 *   restyle under 768), `--mk-chapter-gap` under the header (96 / 64 / 40). Heading always before the
 *   shot, at every width (README "Chapter shot order on mobile": judge 2 over Linear's reversal).
 * - Features: «امکانات» at the start and the six items in two columns in the end half, 48px under
 *   the shot (40 at 768). One list, inside a native `<details>` «همهٔ امکانات»: under 768 it is folded
 *   behind that summary (24px under the shot); from 768 up `.mk-features` hides the summary and holds
 *   the content open through `::details-content` (`styles/shot.css`). A browser without
 *   `::details-content` shows the summary at every width, so the list is never lost, only folded.
 *
 * The section never animates in (C10); only the shot's script moves. It defers its rendering until
 * it nears the viewport (`mk-deferred`).
 */
export async function Chapter({
    chapter,
    id,
    shot,
    floating,
    mobileFocus,
    clearTop,
    heights = DEFAULT_HEIGHTS,
    beats,
    flipOn,
}: ChapterProps) {
    const t = await getTranslations(`ch.${chapter}`);
    const labels = await getTranslations("chapter");
    const features = Object.keys(t.raw("features") as Record<string, string>);
    const titleId = `ch-${chapter}-title`;
    const items = features.map((key) => (
        <li
            key={key}
            className="border-border border-t py-3 ps-4 text-mk-title-sm text-foreground before:-ms-4 before:me-3 before:inline-block before:size-1 before:rounded-full before:bg-faint before:align-middle lg:py-2.5"
        >
            {t.rich(`features.${key}`, richTags)}
        </li>
    ));

    return (
        <section
            id={id}
            aria-labelledby={titleId}
            className="mk-deferred py-(--mk-section-y) [--mk-cis:1360px] max-lg:[--mk-cis:1300px] max-md:[--mk-cis:860px]"
        >
            <Container>
                <header className="grid gap-x-12 gap-y-6 lg:grid-cols-2 lg:items-end">
                    <div>
                        <p className="text-mk-label text-faint">{t("eyebrow")}</p>
                        <h2 id={titleId} className="mt-3 max-w-[16em] font-display text-mk-display-2 text-foreground-heading">
                            {t("title")}
                        </h2>
                    </div>
                    <p className="max-w-[36rem] text-mk-lede text-muted-foreground">{t.rich("description", richTags)}</p>
                </header>

                <div className="mt-(--mk-chapter-gap)">
                    <ShotStage
                        heights={heights}
                        floating={floating}
                        mobileFocus={mobileFocus}
                        clearTop={clearTop}
                        beats={beats}
                        flipOn={flipOn}
                    >
                        {shot}
                    </ShotStage>
                </div>

                <div className="mt-12 grid gap-x-12 max-lg:mt-10 max-md:mt-6 lg:grid-cols-2">
                    <p className="pb-4 text-mk-label text-faint max-md:hidden lg:pt-3">{labels("features")}</p>
                    <details className="mk-features group">
                        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 border-border border-y text-mk-title-sm text-foreground mk-focus-ring [&::-webkit-details-marker]:hidden">
                            {labels("allFeatures")}
                            <ChevronDown
                                aria-hidden="true"
                                className="size-4 text-faint transition-transform group-open:rotate-180 motion-reduce:transition-none"
                            />
                        </summary>
                        <ul className="grid gap-x-8 sm:grid-cols-2">{items}</ul>
                    </details>
                </div>
            </Container>
        </section>
    );
}
