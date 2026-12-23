import { useTranslations } from "next-intl";

/**
 * «نمونه» on a sample product, order or customer: the neutral label (design system §6.7), quiet enough to
 * sit on every row. Renders nothing for the shop's own records.
 */
export function SampleLabel({ show }: { show: boolean | undefined }) {
    const t = useTranslations("Samples");
    if (show !== true) return null;
    return (
        <span
            data-slot="sample-label"
            className="inline-flex h-5 shrink-0 items-center rounded-sm bg-secondary px-1.5 font-normal text-meta text-muted-foreground"
        >
            {t("label")}
        </span>
    );
}
