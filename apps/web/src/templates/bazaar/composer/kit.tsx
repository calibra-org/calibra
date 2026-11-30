import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import type { TemplateKit } from "#/composer/runtime/types";

import { Separator } from "../ui/layout";

/** The full-width band between home blocks (what the hand-written home put between them). */
function Band() {
    return <Separator variant="band" className="my-0" />;
}

/** Editor frame only: a section that failed to render, named so the merchant can act on it. */
function ErrorPlaceholder({ type }: { type: string }) {
    const t = useTranslations("composer.shell");
    return (
        <div className="flex items-center gap-2 rounded-card border border-dashed border-danger bg-danger-soft px-4 py-3 text-body-sm text-danger-ink">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            <span>{t("sectionFailed", { type })}</span>
        </div>
    );
}

/**
 * What the Composer runtime needs from the bazaar besides renderers. The classes live here because
 * the bazaar stylesheet scans only the bazaar folders: `contents` keeps the section wrapper out of
 * the layout (the home's flex gaps stay exactly as before), and `lg` is the bazaar's desktop step.
 */
export const BAZAAR_KIT: TemplateKit = {
    frameClass: "contents",
    hiddenClass: { mobile: "max-lg:hidden", desktop: "lg:hidden" },
    Divider: Band,
    ErrorPlaceholder,
};

/**
 * Editor frame only: the outline the empty state of a section draws instead of nothing, so the
 * merchant can still see and select it ("pick a collection"). Renderers return it when
 * `context.edit` is set and their data is empty.
 */
export function EmptySectionPlaceholder({ label, hint }: { label: string; hint?: string }) {
    return (
        <div className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-card border border-dashed border-border-strong bg-muted px-4 py-6 text-center">
            <span className="text-body font-medium text-foreground">{label}</span>
            {hint ? <span className="text-body-sm text-muted-foreground">{hint}</span> : null}
        </div>
    );
}
