"use client";

import { ChevronDown, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useOptimistic, useState } from "react";

import { useWarmPlaces } from "#/lib/client/use-places";
import type { CustomerAddress, Region } from "#/lib/data";
import { cn } from "#/templates/bazaar/lib/cn";
import { onDemand } from "#/templates/bazaar/lib/on-demand";

import { FOCUS_RING } from "../ui/styles";

import { deliverToClasses, type DeliverToVariant } from "./deliver-to-classes";

/** The serializable deliver-to state the server loads (`loadDeliverTo()`). */
export interface DeliverToData {
    summary: string | null;
    signedIn: boolean;
    addresses: CustomerAddress[];
    selectedId: string | null;
    regions: Region[];
    guestChoice: { regionId: number; cityId: number | null } | null;
}

/** The sheet's code (Base UI drawer, combobox, radios) stays out of the page's own: it is fetched once the page is idle. */
const sheet = onDemand(() => import("./deliver-to-sheet").then((m) => m.DeliverToSheet));

/** The place alone: a saved address reads "city، street", and the tile has room for the city. */
const cityOf = (summary: string) => summary.split("،")[0];

/**
 * The "deliver to …" control: a chip (`variant="chip"`, desktop nav row, product page) or a tile
 * (`variant="tile"`, beside the search in the phone home header: a pin over the city) that opens the deliver-to sheet. Checkout
 * preselects from the choice and the product page prices shipping with it. So that it opens at once,
 * the sheet's code loads when the page is idle (or on hover), and so does the list of cities while no
 * place is chosen (else on the first sign of interest); it mounts on the first tap.
 */
export function DeliverTo({
    data,
    variant = "chip",
    className,
}: {
    data: DeliverToData;
    variant?: DeliverToVariant;
    className?: string;
}) {
    const t = useTranslations("delivery");
    const [open, setOpen] = useState(false);
    const [mounted, setMounted] = useState(false);
    const warmPlaces = useWarmPlaces();
    const listsPlaces = !data.signedIn || data.addresses.length === 0;
    /** Nothing chosen yet, so the button is likely to be tapped: a phone has no hover to load the cities on. */
    const choosing = listsPlaces && !data.summary;
    const warm = () => {
        sheet.warm();
        if (listsPlaces) warmPlaces();
    };
    useEffect(() => {
        if (!("requestIdleCallback" in window)) return;
        const idle = window.requestIdleCallback(
            () => {
                sheet.warm();
                if (choosing) warmPlaces();
            },
            { timeout: 5000 },
        );
        return () => window.cancelIdleCallback(idle);
    }, [choosing, warmPlaces]);
    const [summary, showSummary] = useOptimistic(data.summary);
    const label = summary ? t("deliverTo", { place: summary }) : t("chooseAddress");

    return (
        <>
            <button
                type="button"
                data-testid="deliver-to"
                aria-label={variant === "tile" ? label : undefined}
                aria-haspopup="dialog"
                aria-expanded={open}
                onPointerEnter={warm}
                onPointerDown={warm}
                onFocus={warm}
                onClick={() => {
                    warm();
                    setMounted(true);
                    setOpen(true);
                }}
                className={cn(
                    deliverToClasses(variant),
                    "transition-colors",
                    FOCUS_RING,
                    variant === "chip" && "hover:bg-muted",
                    summary ? "text-foreground" : "font-bold text-accent-ink",
                    className,
                )}
            >
                {variant === "tile" ? (
                    <>
                        <MapPin aria-hidden="true" className="size-5.5 shrink-0" />
                        <span className="max-w-full truncate">{summary ? cityOf(summary) : t("chooseCityShort")}</span>
                    </>
                ) : (
                    <>
                        <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">{label}</span>
                        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                    </>
                )}
            </button>
            {mounted ? <sheet.Component data={data} open={open} onOpenChange={setOpen} onChoose={showSummary} /> : null}
        </>
    );
}
