import { getTranslations } from "next-intl/server";

import { Box } from "#/icons";
import { cn } from "#/lib/cn";

/**
 * The logo slot (owner decision O8): until the owner's SVG lands, the admin sidebar's own placeholder
 * (a 24px Raayti-purple tile with a box glyph, `apps/admin/src/components/Sidebar.tsx`) beside the
 * wordmark «رایتی» in Estedad. Swapping in the SVG changes this file only. The tile is the one
 * place `--brand-purple` appears; it is never a CTA fill (white on it is 4.37:1).
 */
export async function LogoSlot({ className }: { className?: string }) {
    const t = await getTranslations("brand");
    return (
        <span className={cn("inline-flex items-center gap-2", className)}>
            <span
                aria-hidden
                className="grid size-6 shrink-0 place-items-center rounded-md bg-brand-purple text-primary-foreground"
            >
                <Box className="size-3.5" />
            </span>
            <span className="font-display text-[1.25rem] leading-none font-extrabold text-foreground-heading">{t("name")}</span>
        </span>
    );
}
