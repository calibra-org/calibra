import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { ScriptStage } from "#/components/chapter/script-stage";
import { Section } from "#/components/layout/section";
import type { ScriptBeat } from "#/lib/in-view-script";
import { AUTOSAVE_BEATS, DATE_BEATS, RESTOCK_BEATS } from "#/mocks/craft/beats";
import { AutosaveMock, RestockMock, SmartDateMock } from "#/mocks/craft/craft-mocks";

type CraftKey = "autosave" | "dates" | "restock";

const CARDS: readonly { key: CraftKey; mock: ReactNode; beats: readonly ScriptBeat[] }[] = [
    { key: "autosave", mock: <AutosaveMock />, beats: AUTOSAVE_BEATS },
    { key: "dates", mock: <SmartDateMock />, beats: DATE_BEATS },
    { key: "restock", mock: <RestockMock />, beats: RESTOCK_BEATS },
];

/**
 * The craft band (PLAN §3.1 row 9, craft §2.7; Linear's "designed for speed"): the small things an
 * owner meets every day, proved by three small admin mocks rather than claimed. One `<h2>` at
 * display-3, then three hairline cards (3-up at 1024; at 768 one column of wide cards, the mock beside its copy, `craft.css`; stacked on a phone), each a mock
 * over its title and line. Each mock runs its own script once when its card is in view, ≤ 3 s
 * (`ScriptStage`); the cards themselves never animate in (C10).
 *
 * It absorbs chapter 5 (Grow, C19) through the back-in-stock card and replaces the command palette
 * card, a desktop power-user feature, with settle-then-persist. No keyline after it: the next one
 * sits before the FAQ (§3.3a).
 *
 * Its top is tighter than the chapter rhythm (80 / 64 / 48 instead of 128 / 96 / 64): chapter 4 ends
 * on its feature list with no keyline between them (§3.3a), and the full 128 + 128 read as an empty
 * gap where every other band boundary has a keyline at its middle (final review P4, item 6).
 */
export async function CraftBand() {
    const t = await getTranslations("craft");
    return (
        <Section
            aria-labelledby="craft-title"
            spacing="none"
            className="mk-deferred pt-20 pb-(--mk-section-y) [--mk-cis:720px] max-lg:pt-16 max-lg:[--mk-cis:980px] max-md:pt-12 max-md:[--mk-cis:1200px]"
        >
            <h2 id="craft-title" className="max-w-[16em] font-display text-mk-display-3 text-foreground-heading">
                {t("title")}
            </h2>
            <ul className="mt-16 grid gap-4 max-lg:mt-12 max-md:mt-8 lg:grid-cols-3">
                {CARDS.map((card) => (
                    <li key={card.key} className="craft-card flex flex-col rounded-xl border border-border bg-card">
                        <ScriptStage beats={card.beats} aria-hidden inert className="craft-stage">
                            {card.mock}
                        </ScriptStage>
                        <h3 className="px-6 pt-5 text-mk-title text-foreground-heading max-md:px-5">{t(`${card.key}.title`)}</h3>
                        <p className="px-6 pt-1 pb-6 text-balance text-mk-body text-muted-foreground max-md:px-5 max-md:pb-5">
                            {t(`${card.key}.body`)}
                        </p>
                    </li>
                ))}
            </ul>
        </Section>
    );
}
