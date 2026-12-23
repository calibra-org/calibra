import { useTranslations } from "next-intl";

import { cn } from "#/templates/bazaar/lib/cn";

/** The small «نمونه» pill over a card's image: a sample product of a new shop, not for sale yet. */
export function SampleMark({ className }: { className?: string }) {
    const t = useTranslations("bazaar.common");
    return (
        <span
            data-testid="sample-mark"
            className={cn(
                "rounded-pill bg-surface/95 px-2 py-0.5 text-caption font-bold text-muted-foreground shadow-xs",
                className,
            )}
        >
            {t("sample")}
        </span>
    );
}

/** The product page's line under the title: what the mark means, before anyone fills a cart. */
export function SampleLine() {
    const t = useTranslations("bazaar.common");
    return (
        <p className="flex items-center gap-2 text-body-sm text-muted-foreground" data-testid="sample-line">
            <span className="shrink-0 rounded-pill bg-muted px-2 py-0.5 text-caption font-bold text-foreground">
                {t("sample")}
            </span>
            {t("sampleNote")}
        </p>
    );
}
