"use client";
/* oxlint-disable raayti/sheets-through-registry -- the phone bottom sheet is this picker's own popup (an input control), not a record or a sub-task view */

import { type LinkTarget, type LinkValue, linkRef } from "@raayti/links";
import { useTranslations } from "next-intl";
import { type ComponentProps, useMemo, useState } from "react";

import { IconButton } from "#/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Sheet } from "#/components/ui/sheet";
import { ArrowUpRight, Link2, Pencil, X } from "#/icons";
import { useLinkTarget } from "#/lib/queries/links";
import { MD_UP_QUERY, useMediaQuery } from "#/lib/use-media-query";
import { cn } from "#/lib/utils";

import { type DescribeTranslate, describeLink } from "./describe";
import { previewUrl, storefrontHosts } from "./href";
import { LazyLinkPickerPanel } from "./lazy-panel";
import { LinkChip } from "./link-chip";

/** The storefront origin the admin was built with (`NEXT_PUBLIC_STOREFRONT_URL`); empty when unset. */
const STOREFRONT_ORIGIN = process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "";
const DEFAULT_SHOP_HOSTS = storefrontHosts(STOREFRONT_ORIGIN);

/**
 * What the chip shows for `link`: entity links are resolved by the API (batched, cached), every
 * other kind is described in the browser. `"missing"` when the target no longer exists, `null`
 * while it loads or when there is no link.
 */
export function useLinkDisplay(link: LinkValue | null): LinkTarget | "missing" | null {
    const t = useTranslations("LinkPicker");
    const resolved = useLinkTarget(link);
    const described = useMemo(() => (link && !linkRef(link) ? describeLink(link, t as DescribeTranslate) : null), [link, t]);
    if (!link) return null;
    return linkRef(link) ? resolved : described;
}

export interface LinkPickerProps {
    value: LinkValue | null;
    /** The merchant picked a target (or cleared it). `target` is the chip data when known. */
    onChange: (link: LinkValue | null, target: LinkTarget | null) => void;
    disabled?: boolean;
    /** Put on the trigger button, so a `<label htmlFor>` names the field. */
    id?: string;
    /** Hosts that are this shop (pasted URLs on them become shop links). Defaults to the storefront origin's host. */
    shopHosts?: readonly string[];
    className?: string;
    "aria-label"?: string;
    "aria-labelledby"?: string;
    "aria-describedby"?: string;
    "aria-invalid"?: boolean;
}

/**
 * A form field that links to something in the shop: collapsed, it is one control showing the
 * chosen target as a rich chip (kind icon or thumbnail, name, the path it opens, a note when
 * shoppers cannot see it or it no longer exists) with change / open / clear actions, or "Choose a
 * link…" when empty. Opening it shows the picker panel (lazy-loaded) in a popover on `md`+ screens
 * and in a bottom sheet on phones.
 */
export function LinkPicker({
    value,
    onChange,
    disabled = false,
    id,
    shopHosts = DEFAULT_SHOP_HOSTS,
    className,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-describedby": ariaDescribedBy,
    "aria-invalid": ariaInvalid,
}: LinkPickerProps) {
    const t = useTranslations("LinkPicker");
    const desktop = useMediaQuery(MD_UP_QUERY);
    const [open, setOpen] = useState(false);
    const display = useLinkDisplay(value);
    const openHref = value && display && display !== "missing" ? previewUrl(value, display.path, STOREFRONT_ORIGIN) : null;

    const pick = (link: LinkValue, target: LinkTarget | null) => {
        onChange(link, target);
        setOpen(false);
    };

    const panel = open ? (
        <LazyLinkPickerPanel value={value} onPick={pick} onClose={() => setOpen(false)} shopHosts={shopHosts} />
    ) : null;

    const triggerName = value && display && display !== "missing" ? t("triggerLabel", { name: display.label }) : undefined;

    /** The main area: the chip (or the empty label). It is the popover's anchor on desktop. */
    const trigger = (props: ComponentProps<"button">) => (
        <button
            {...props}
            id={id}
            type="button"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={ariaLabel ?? triggerName}
            aria-labelledby={ariaLabel || triggerName ? undefined : ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
        >
            {value ? (
                <LinkChip link={value} target={display} className="flex-1" />
            ) : (
                <span className="flex items-center gap-2 text-muted-foreground text-sm">
                    <Link2 className="size-4 shrink-0" aria-hidden="true" />
                    {t("choose")}
                </span>
            )}
        </button>
    );

    return (
        <div
            data-invalid={ariaInvalid || undefined}
            className={cn(
                "flex w-full min-w-0 items-center gap-0.5 rounded-md border border-input bg-field pe-1 shadow-xs transition-colors",
                "focus-within:border-ring data-[invalid]:border-danger",
                disabled && "opacity-50",
                className,
            )}
        >
            {desktop ? (
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger render={trigger} />
                    <PopoverContent align="start" className="w-[26rem] max-w-[calc(100vw-2rem)] overflow-hidden p-0">
                        {panel}
                    </PopoverContent>
                </Popover>
            ) : (
                <>
                    {trigger({ onClick: () => setOpen(true) })}
                    <Sheet open={open} onOpenChange={setOpen} side="bottom" title={t("title")} contentClassName="max-h-[85dvh]">
                        {panel}
                    </Sheet>
                </>
            )}
            {value && !disabled ? (
                <>
                    <IconButton type="button" variant="ghost" size="xs" aria-label={t("change")} onClick={() => setOpen(true)}>
                        <Pencil aria-hidden="true" />
                    </IconButton>
                    {openHref ? (
                        <IconButton
                            type="button"
                            variant="ghost"
                            size="xs"
                            aria-label={t("openInNewTab")}
                            onClick={() => window.open(openHref, "_blank", "noopener,noreferrer")}
                        >
                            <ArrowUpRight aria-hidden="true" />
                        </IconButton>
                    ) : null}
                    <IconButton
                        type="button"
                        variant="ghost"
                        size="xs"
                        tone="danger"
                        aria-label={t("clear")}
                        onClick={() => onChange(null, null)}
                    >
                        <X aria-hidden="true" />
                    </IconButton>
                </>
            ) : null}
        </div>
    );
}
