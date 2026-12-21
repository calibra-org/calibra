"use client";

import { useTranslations } from "next-intl";

import { saveAddress } from "#/actions/account";
import type { ActionResult } from "#/actions/result";
import type { AddressDraft, AddressOwner } from "#/lib/address";
import { useAddressForm } from "#/lib/client/use-address-form";
import type { CustomerAddress, Region } from "#/lib/data";

import { Button } from "../ui/button";
import { Notice } from "../ui/notice";
import { Sheet } from "../ui/sheet";

import { AddressFields } from "./address-fields";

/** What every address sheet takes: its overlay, the starting draft and the form's options. */
interface AddressSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onOpenChangeComplete?: (open: boolean) => void;
    initial: AddressDraft;
    regions: Region[];
    owner?: AddressOwner | null;
    showDefault?: boolean;
}

/**
 * Add / edit an address-book entry in {@link AddressSheet}. Hands the saved address to `onSaved` and
 * closes. Drive it with `useOverlay` and key it with the overlay's `session`, so each opening starts
 * from `initial`.
 */
export function AddressEditor({
    addressId,
    onSaved,
    ...sheet
}: AddressSheetProps & { addressId: string | null; onSaved?: (address: CustomerAddress) => void }) {
    const t = useTranslations("addresses");
    return (
        <AddressSheet
            {...sheet}
            idPrefix={`bazaar-address-${addressId ?? "new"}`}
            title={addressId ? t("editTitle") : t("addTitle")}
            persist={(draft) => saveAddress({ id: addressId, draft })}
            onSaved={onSaved}
        />
    );
}

/**
 * The address form in a bazaar sheet (a full-detent bottom sheet on phones, a 42rem centred dialog from
 * `md`: pinned title, a `ScrollArea` body, a sticky footer with the save button at the end), on the
 * shared `useAddressForm` (validation, save, API field errors). `persist` says where the address goes:
 * the address book, or a sales invoice (which has no use for a label: `showLabel={false}`).
 */
export function AddressSheet<T>({
    open,
    onOpenChange,
    onOpenChangeComplete,
    title,
    idPrefix,
    persist,
    initial,
    regions,
    owner,
    onSaved,
    showDefault = true,
    showLabel = true,
}: AddressSheetProps & {
    title: string;
    idPrefix: string;
    persist: (draft: AddressDraft) => Promise<ActionResult<T>>;
    onSaved?: (saved: T) => void;
    showLabel?: boolean;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const form = useAddressForm({ persist, initial, idPrefix });

    const submit = async () => {
        const result = await form.save();
        if (!result) return;
        onSaved?.(result.saved);
        onOpenChange(false);
    };

    return (
        <Sheet
            open={open}
            onOpenChange={(next) => {
                if (!form.pending) onOpenChange(next);
            }}
            onOpenChangeComplete={onOpenChangeComplete}
            title={title}
            size="lg"
            detent="full"
            scrollArea
            footer={
                <div className="flex justify-end">
                    <Button
                        block
                        size="lg"
                        loading={form.pending}
                        onClick={() => void submit()}
                        className="md:w-auto md:min-w-52"
                    >
                        {form.pending ? tc("saving") : t("saveAddress")}
                    </Button>
                </div>
            }
        >
            <form
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                }}
                className="space-y-6"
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
                    showLabel={showLabel}
                    sectioned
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
