import type { ReactNode } from "react";

import { ArrowStart } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

/**
 * The back arrow, styled as a ghost `icon-sm` button. Spelled out rather than `buttonVariants()`
 * because this header also renders in server components, which cannot call into the client button module.
 */
const BACK_CLASS = cn(
    "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none pointer-coarse:size-8",
    "transition-colors duration-150 hover:bg-accent hover:text-foreground hover:duration-0 motion-reduce:transition-none",
    "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
    "[&_svg]:size-4",
);

export interface PageHeaderBack {
    /** Locale-free path of the parent page (`/products`); resolved through the locale-aware `Link`. */
    href: string;
    /** Accessible name of the arrow, e.g. "Back to products". */
    label: string;
}

export interface PageHeaderProps {
    /** The page `h1` (`text-page`). Plain text — no icons or avatars (a provider logo is the one exception). */
    title: ReactNode;
    /** One secondary line under the title (`text-ui` muted): counts, a SKU or ID, a "refreshed at" note. */
    subtitle?: ReactNode;
    /** A back arrow before the title on the same row (direction-aware), never on its own line above it. */
    back?: PageHeaderBack;
    /** A `HelperTooltip` (or similar) right after the title — where a page's how-to copy lives. */
    help?: ReactNode;
    /** At most two status badges after the title (the §6.7 status pill). A SKU or ID goes in `subtitle`. */
    badges?: ReactNode;
    /** The overflow `…` menu (ghost `icon-sm`), rendered first in the action row. */
    overflow?: ReactNode;
    /**
     * Secondary actions, `sm` and `outline` / `ghost` (Export, Import, Filters, Mark paid). Never a
     * primary: the one primary goes in {@link primaryAction}.
     */
    actions?: ReactNode;
    /**
     * The view's ONE primary action, `variant="primary"` `size="sm"`, rendered last so it sits at the
     * far inline-end edge (the left in RTL). A workbench swaps it to `outline` while its inspector
     * holds the commit (spec §5.1 (4)); a pristine form passes it disabled (it renders as secondary).
     */
    primaryAction?: ReactNode;
    className?: string;
}

/**
 * The header every authenticated page renders (design-system spec §4.5):
 *
 * ```
 * [back?] Title (text-page) [help] [≤2 badges]            [overflow] [secondary actions …] [primary]
 *         subtitle (text-ui, muted)
 * ```
 *
 * One row at least 32px tall, centred when there is no subtitle. Every action is `sm` (28px). The
 * page's single primary is `primaryAction`; the top bar never holds one, so this slot is the one
 * loud thing on the screen.
 *
 * ```tsx
 * <PageHeader
 *     title={t("title")}
 *     subtitle={t("subtitleStats", { … })}
 *     help={<HelperTooltip>{t("help")}</HelperTooltip>}
 *     actions={<Button variant="outline" size="sm">{t("export")}</Button>}
 *     primaryAction={<Button variant="primary" size="sm" onClick={startNew}><Plus />{t("addTag")}</Button>}
 * />
 * ```
 */
export function PageHeader({
    title,
    subtitle,
    back,
    help,
    badges,
    overflow,
    actions,
    primaryAction,
    className,
}: PageHeaderProps) {
    const hasActions = overflow !== undefined || actions !== undefined || primaryAction !== undefined;
    return (
        <header
            data-slot="page-header"
            className={cn(
                "flex min-h-8 flex-wrap justify-between gap-x-4 gap-y-2",
                subtitle === undefined ? "items-center" : "items-start",
                className,
            )}
        >
            <div className="flex min-w-0 max-w-full items-start gap-1.5">
                {back !== undefined && (
                    <Link href={back.href as never} aria-label={back.label} title={back.label} className={BACK_CLASS}>
                        <ArrowStart aria-hidden="true" />
                    </Link>
                )}
                <div className="flex min-w-0 flex-col gap-0.5">
                    <div
                        data-slot="page-header-title-row"
                        className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
                    >
                        <h1 data-slot="page-header-title" className="min-w-0 font-semibold text-foreground-heading text-page">
                            {title}
                        </h1>
                        {help}
                        {badges}
                    </div>
                    {subtitle !== undefined && (
                        <p data-slot="page-header-subtitle" className="text-muted-foreground text-ui">
                            {subtitle}
                        </p>
                    )}
                </div>
            </div>
            {hasActions && (
                <div data-slot="page-header-actions" className="flex flex-wrap items-center gap-2">
                    {overflow}
                    {actions}
                    {primaryAction}
                </div>
            )}
        </header>
    );
}
