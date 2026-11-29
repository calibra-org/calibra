import { Award } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";

import { BrandDirectory } from "../catalog/brand-directory";
import { type BrandTileData, groupBrandsByLetter } from "../lib/brands";
import { EmptyState } from "../ui/feedback";
import { Breadcrumbs, Container } from "../ui/layout";

/** `/brands`: every brand of the shop as an A–Z directory (filter + letter index), each linking to its products. */
export function BrandsView({ brands }: { brands: BrandTileData[] }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    return (
        <Container className="flex flex-col gap-4 py-4 pb-bottom-nav lg:py-6">
            <Breadcrumbs items={[{ label: t("brandsTitle") }]} />
            <header className="flex items-baseline justify-between gap-3">
                <h1 className="text-headline font-black text-foreground">{t("brandsTitle")}</h1>
                {brands.length > 0 ? (
                    <p className="text-body-sm text-muted-foreground">
                        {t("brandsCount", { count: brands.length, formatted: formatNumber(brands.length, locale) })}
                    </p>
                ) : null}
            </header>
            {brands.length === 0 ? (
                <EmptyState icon={Award} title={t("brandsEmpty")} />
            ) : (
                <BrandDirectory groups={groupBrandsByLetter(brands, locale)} />
            )}
        </Container>
    );
}
