import { getTranslations } from "next-intl/server";

import { Section } from "#/components/layout/section";
import { supportChannels, supportPublished } from "#/content/support";
import { ArrowEnd } from "#/icons";

/**
 * «سؤال دارید؟ آدم واقعی جواب می‌دهد.» (PLAN §3.1 row 11, Trust §11). Owner-gated: it renders only
 * once `src/content/support.ts` holds a real phone number (PLAN §6 #8), and returns nothing until
 * then; a support section with a placeholder number would be worse than none.
 *
 * Each channel is a real link (`tel:`, Bale, Telegram) at least 48px tall, its number or handle in
 * `<bdi>` so it reads left to right; the `tel:` target is derived from the shown number, so the two
 * cannot disagree (`support.test.ts`). The sub-line carries the real hours (`support.sub`) and is
 * left out while empty.
 */
export async function Support() {
    if (!supportPublished()) return null;
    const t = await getTranslations("support");
    const sub = t("sub");
    return (
        <Section aria-labelledby="support-title" className="mk-deferred [--mk-cis:520px]">
            <p className="text-mk-label text-faint">{t("eyebrow")}</p>
            <h2 id="support-title" className="mt-3 max-w-[16em] font-display text-mk-display-3 text-foreground-heading">
                {t("title")}
            </h2>
            {sub ? <p className="mt-4 max-w-[36rem] text-mk-lede text-muted-foreground">{sub}</p> : null}
            <ul className="mt-12 grid gap-3 max-md:mt-8 md:grid-cols-3">
                {supportChannels().map((channel) => (
                    <li key={channel.key}>
                        <a
                            href={channel.href}
                            className="flex min-h-16 items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 mk-focus-ring transition-colors duration-(--mk-hover-out) ease-mk-hover mk-hover:border-border-strong mk-hover:bg-accent mk-hover:duration-(--mk-hover-in) motion-reduce:transition-none"
                        >
                            <span className="flex flex-col">
                                <span className="text-mk-small text-muted-foreground">{t(channel.key)}</span>
                                <bdi dir="ltr" className="text-mk-title-sm text-foreground-heading tabular-nums">
                                    {channel.display}
                                </bdi>
                            </span>
                            <ArrowEnd aria-hidden className="size-4 text-faint" />
                        </a>
                    </li>
                ))}
            </ul>
        </Section>
    );
}
