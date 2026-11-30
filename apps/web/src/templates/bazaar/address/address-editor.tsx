"use client";

import { useTranslations } from "next-intl";

import type { AddressDraft, AddressOwner } from "#/lib/address";
import { useAddressForm } from "#/lib/client/use-address-form";
import type { CustomerAddress, Region } from "#/lib/data";

import { Button } from "../ui/button";
import { Notice } from "../ui/notice";
import { Sheet } from "../ui/sheet";

import { AddressFields } from "./address-fields";

/**
 * Add / edit an address in a bazaar sheet (a bottom sheet on phones, a centred dialog from `md`),
 * on the shared `useAddressForm` (validation, save, API field errors). Hands the saved address to
 * `onSaved` and closes. Drive it with `useOverlay` and key it with the overlay's `session`, so each
 * opening starts from `initial`.
 */
export function AddressEditor({
    open,
    onOpenChange,
    onOpenChangeComplete,
    addressId,
    initial,
    regions,
    owner,
    onSaved,
    showDefault = true,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onOpenChangeComplete?: (open: boolean) => void;
    addressId: string | null;
    initial: AddressDraft;
    regions: Region[];
    owner?: AddressOwner | null;
    onSaved?: (address: CustomerAddress) => void;
    showDefault?: boolean;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const idPrefix = `bazaar-address-${addressId ?? "new"}`;
    const form = useAddressForm({ addressId, initial, idPrefix });

    const submit = async () => {
        const saved = await form.save();
        if (!saved) return;
        onSaved?.(saved);
        onOpenChange(false);
    };

    return (
        <Sheet
            open={open}
            onOpenChange={(next) => {
                if (!form.pending) onOpenChange(next);
            }}
            onOpenChangeComplete={onOpenChangeComplete}
            title={addressId ? t("editTitle") : t("addTitle")}
            footer={
                <Button block size="lg" loading={form.pending} onClick={() => void submit()}>
                    {form.pending ? tc("saving") : t("saveAddress")}
                </Button>
            }
        >
            <form
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                }}
                className="space-y-4"
            >
                <AddressFields
                    idPrefix={idPrefix}
                    value={form.draft}
                    onChange={form.setDraft}
                    errors={form.errors}
                    messages={form.apiErrors}
                    onBlurField={form.blur}
                    regions={regions}
                    owner={owner}
                    showDefault={showDefault}
                />
                {form.problem ? (
                    <Notice tone="danger" live>
                        {form.problem}
                    </Notice>
                ) : null}
            </form>
        </Sheet>
    );
}
