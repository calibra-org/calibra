import { getTranslations } from "next-intl/server";

import { Info } from "#/icons";

/**
 * The «پیش‌نویس» banner every legal page carries until the owner marks it final
 * (`src/content/legal.ts`): a neutral inset note above the title, never a warning colour, because
 * nothing is wrong; the text is simply not signed off yet.
 */
export async function DraftBanner() {
    const t = await getTranslations("legal");
    return (
        <p
            role="note"
            className="mb-8 flex items-start gap-3 rounded-lg border border-border bg-inset px-4 py-3 text-mk-small text-muted-foreground"
        >
            <Info aria-hidden className="mt-1 size-4 shrink-0 text-faint" />
            <span>
                <strong className="font-semibold text-foreground">{t("draft")}</strong>
                {" · "}
                {t("draftBody")}
            </span>
        </p>
    );
}
