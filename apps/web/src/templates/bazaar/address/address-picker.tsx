"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CustomerAddress, Region } from "#/lib/data";
import { cn } from "#/templates/bazaar/lib/cn";

import { RadioGroup } from "../ui/controls";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";

import { AddressCard } from "./address-card";

/**
 * The saved addresses in a sheet as a radio list (arrow keys move the choice), with "+ add a new
 * address" on top. Picking one calls `onSelect`; the parent applies it and closes the sheet. A
 * longer book opens at half height and drags up to full (sheet detents).
 */
export function AddressPickerSheet({
    open,
    onOpenChange,
    addresses,
    regions,
    selectedId,
    onSelect,
    onAddNew,
    title,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    addresses: CustomerAddress[];
    regions: Region[];
    selectedId: string | null;
    onSelect: (address: CustomerAddress) => void;
    onAddNew: () => void;
    title: string;
}) {
    const t = useTranslations("addresses");
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;
    return (
        <Sheet open={open} onOpenChange={onOpenChange} title={title} detent={addresses.length > 2 ? "half" : undefined}>
            <div className="space-y-3">
                <button
                    type="button"
                    onClick={onAddNew}
                    className={cn(
                        "flex min-h-12 w-full items-center gap-2 rounded-tile border border-dashed border-accent-ink/40 px-4 text-body font-bold text-accent-ink transition-colors hover:bg-accent-soft",
                        FOCUS_RING,
                    )}
                >
                    <Plus aria-hidden="true" className="size-4.5" />
                    {t("addNew")}
                </button>
                <RadioGroup
                    variant="cards"
                    label={t("chooseAddress")}
                    value={selectedId}
                    onValueChange={(value) => {
                        const address = addresses.find((a) => String(a.id) === value);
                        if (address) onSelect(address);
                    }}
                    options={addresses.map((address) => ({
                        value: String(address.id),
                        label: <AddressCard address={address} provinceName={provinceName(address.region_id)} />,
                    }))}
                />
            </div>
        </Sheet>
    );
}
