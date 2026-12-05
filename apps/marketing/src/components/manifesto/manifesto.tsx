import { getTranslations } from "next-intl/server";

import { Container } from "#/components/layout/container";

/**
 * The manifesto (PLAN §3.1 row 3, craft §2.4): the page's "why us" as one `<h2>` at one size and one
 * weight, where only the colour changes, Linear's ink sentence followed by its grey continuation.
 * The lead is `--foreground-heading`; the rest is `--faint` (gray-10, 4.95:1 on the canvas, AA at
 * any size). No visual and no motion: the type is the visual. 160 / 112 / 72px above it, the
 * section rhythm below, then the first keyline.
 *
 * The space between the two spans is a real one inside the heading, so the sentence reads as one
 * paragraph to a screen reader and wraps as one in the browser.
 */
export async function Manifesto() {
    const t = await getTranslations("manifesto");
    return (
        <section
            aria-labelledby="manifesto-title"
            className="mk-deferred pt-40 pb-(--mk-section-y) max-lg:pt-28 max-md:pt-18 [--mk-cis:560px]"
        >
            <Container>
                <h2
                    id="manifesto-title"
                    className="max-w-[22em] text-pretty font-display text-mk-display-2 text-foreground-heading max-md:text-[1.625rem] max-md:leading-[1.55]"
                >
                    {t("lead")} <span className="text-faint">{t("rest")}</span>
                </h2>
            </Container>
        </section>
    );
}
