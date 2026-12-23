"use client";

import { ChevronDown, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useState } from "react";

import type { CustomerAddress, Region } from "#/lib/data";
import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "../ui/styles";

import { deliverToClasses } from "./deliver-to-classes";

/** The serializable deliver-to state the server loads (`loadDeliverTo()`). */
export interface DeliverToData {
    summary: string | null;
    signedIn: boolean;
    addresses: CustomerAddress[];
    selectedId: string | null;
    regions: Region[];
    guestChoice: { regionId: number; cityId: number | null } | null;
}

const loadSheet = () => import("./deliver-to-sheet").then((m) => m.DeliverToSheet);
/** The sheet (Base UI drawer, selects, radios) is fetched on first intent, not with every page. */
const DeliverToSheet = dynamic(loadSheet, { ssr: false });

/**
 * The "deliver to …" control: a chip (`variant="chip"`, desktop nav row) or a slim line
 * (`variant="line"`, under the mobile home header) that opens the deliver-to sheet. Checkout
 * preselects from the choice and the product page prices shipping with it. The sheet's code loads
 * on hover/focus (warm-up) and mounts on the first tap.
 */
export function DeliverTo({
    data,
    variant = "chip",
    className,
}: {
    data: DeliverToData;
    variant?: "chip" | "line";
    className?: string;
}) {
    const t = useTranslations("delivery");
    const [open, setOpen] = useState(false);
    const [mounted, setMounted] = useState(false);
    const label = data.summary ? t("deliverTo", { place: data.summary }) : t("chooseAddress");

    return (
        <>
            <button
                type="button"
                data-testid="deliver-to"
                aria-haspopup="dialog"
                aria-expanded={open}
                onPointerEnter={() => void loadSheet()}
                onFocus={() => void loadSheet()}
                onClick={() => {
                    setMounted(true);
                    setOpen(true);
                }}
                className={cn(
                    deliverToClasses(variant),
                    "transition-colors",
                    FOCUS_RING,
                    variant === "chip" && "hover:bg-muted",
                    data.summary ? "text-foreground" : "font-bold text-accent-ink",
                    className,
                )}
            >
                <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{label}</span>
                <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            {mounted ? <DeliverToSheet data={data} open={open} onOpenChange={setOpen} /> : null}
        </>
    );
}
