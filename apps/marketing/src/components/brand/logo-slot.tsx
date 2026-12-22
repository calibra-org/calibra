import { getTranslations } from "next-intl/server";

import { brandFile } from "#/content/brand";
import { cn } from "#/lib/cn";

/** Raayti's full logo (the mark, then the Persian name to its left), 32px tall: the header, the footer and the share card. */
export async function LogoSlot({ className }: { className?: string }) {
    const t = await getTranslations("brand");
    return (
        /* oxlint-disable-next-line nextjs/no-img-element -- a static SVG from public/, nothing for next/image to resize */
        <img src={brandFile("raayti-logo.svg")} alt={t("name")} width={96} height={32} className={cn("h-8 w-auto", className)} />
    );
}
