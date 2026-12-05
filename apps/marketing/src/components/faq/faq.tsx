import { jsonLdText } from "@raayti/shared/json-ld";
import { getTranslations } from "next-intl/server";

import { Section } from "#/components/layout/section";
import { ChevronDown } from "#/icons";
import { anchors } from "#/lib/anchors";
import { richTags } from "#/lib/i18n/rich";
import { schemaOrg, signupOpen } from "#/lib/site";

import { plainAnswer, visibleFaqKeys } from "./faq-items";

/**
 * «سؤالات متداول» (PLAN §3.1 row 12, craft §2.9, Trust §13): native `<details>` rows, so every
 * answer opens with no JavaScript, in Instagram's in-app browser too, and stays in the page for
 * find-in-page and crawlers. From 1024 the heading holds the start column (sticky under the header
 * while the list scrolls past) and the list the end column; below that, one column.
 *
 * Rows are separated by `--border-subtle` hairlines; the question is `title-sm`, turning from
 * `--foreground` to `--foreground-heading` with its chevron on hover; the chevron turns 180° on open
 * and the answer's height eases open where `interpolate-size` exists (`globals.css`, `.mk-faq`),
 * instantly elsewhere and under reduced motion.
 *
 * The same questions and answers, as plain text, go into a `FAQPage` JSON-LD block. Owner-gated
 * items stay out of both until answered (`faq-items.ts`).
 */
export async function Faq() {
    const t = await getTranslations("faq");
    const keys = visibleFaqKeys({ signupOpen, hasAnswer: (key) => (t.raw(`${key}.a`) as string).trim() !== "" });

    const jsonLd = {
        "@context": schemaOrg,
        "@type": "FAQPage",
        inLanguage: "fa-IR",
        mainEntity: keys.map((key) => ({
            "@type": "Question",
            name: plainAnswer(t.raw(`${key}.q`) as string),
            acceptedAnswer: { "@type": "Answer", text: plainAnswer(t.raw(`${key}.a`) as string) },
        })),
    };

    return (
        <Section
            id={anchors.faq}
            aria-labelledby="faq-title"
            className="mk-deferred [--mk-cis:900px] max-md:[--mk-cis:1100px]"
            containerClassName="grid gap-x-16 gap-y-10 max-md:gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,47rem)]"
        >
            <div>
                <h2
                    id="faq-title"
                    className="font-display text-mk-display-3 text-foreground-heading lg:sticky lg:top-[calc(var(--mk-header-h)+40px)]"
                >
                    {t("title")}
                </h2>
            </div>
            <div className="mk-faq border-border-subtle border-t">
                {keys.map((key) => (
                    <details key={key} className="group border-border-subtle border-b">
                        <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-4 mk-focus-ring [&::-webkit-details-marker]:hidden">
                            <h3 className="text-mk-title-sm text-foreground transition-colors duration-(--mk-hover-out) ease-mk-hover group-open:text-foreground-heading motion-reduce:transition-none">
                                {t(`${key}.q`)}
                            </h3>
                            <ChevronDown
                                aria-hidden
                                className="size-5 shrink-0 text-faint transition-[rotate,color] duration-200 ease-mk-hover group-open:rotate-180 motion-reduce:transition-none"
                            />
                        </summary>
                        <p className="max-w-[38rem] pe-10 pb-6 text-mk-body text-muted-foreground">
                            {t.rich(`${key}.a`, richTags)}
                        </p>
                    </details>
                ))}
            </div>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd) }} />
        </Section>
    );
}
