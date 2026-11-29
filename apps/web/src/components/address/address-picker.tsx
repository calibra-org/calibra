"use client";

import { cn } from "@calibra/shared";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { AddressCard } from "#/components/address/address-card";
import type { CustomerAddress, Region } from "#/lib/data";

/**
 * The saved addresses as selectable cards (a radio group) plus "+ add a new address". Used by the
 * checkout's "change address" sheet and the header's deliver-to sheet; picking one calls `onSelect`
 * — the parent closes the sheet and applies it.
 */
export function AddressPicker({
    name,
    addresses,
    regions,
    selectedId,
    onSelect,
    onAddNew,
    onEdit,
}: {
    name: string;
    addresses: CustomerAddress[];
    regions: Region[];
    selectedId: string | null;
    onSelect: (address: CustomerAddress) => void;
    onAddNew?: () => void;
    onEdit?: (address: CustomerAddress) => void;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;
    return (
        <div className="space-y-3">
            {onAddNew ? (
                <button
                    type="button"
                    onClick={onAddNew}
                    className="flex w-full items-center gap-2 rounded-lg border border-dashed border-border-strong px-4 py-3 text-sm font-semibold text-accent-ink transition hover:bg-accent-soft"
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("addNew")}
                </button>
            ) : null}
            <fieldset className="space-y-2.5">
                <legend className="sr-only">{t("chooseAddress")}</legend>
                {addresses.map((address) => {
                    const checked = String(address.id) === selectedId;
                    return (
                        <label
                            key={address.id}
                            data-testid="address-option"
                            className={cn(
                                "flex cursor-pointer gap-3 rounded-lg border bg-surface p-4 transition",
                                checked ? "border-accent-ink ring-1 ring-accent-ink" : "border-border-strong hover:bg-muted/60",
                            )}
                        >
                            <input
                                type="radio"
                                name={name}
                                checked={checked}
                                onChange={() => onSelect(address)}
                                className="mt-0.5 size-5 shrink-0 cursor-pointer appearance-none rounded-full border border-border-strong bg-field transition checked:border-[6px] checked:border-accent-ink focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none"
                            />
                            <AddressCard
                                address={address}
                                provinceName={provinceName(address.region_id)}
                                compact
                                className="min-w-0 flex-1"
                                actions={onEdit ? [{ label: tc("edit"), onSelect: () => onEdit(address) }] : undefined}
                            />
                        </label>
                    );
                })}
            </fieldset>
        </div>
    );
}
