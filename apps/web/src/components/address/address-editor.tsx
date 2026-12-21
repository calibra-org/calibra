"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { saveAddress } from "#/actions/account";
import type { ActionResult } from "#/actions/result";
import { AddressFields } from "#/components/address/address-fields";
import { Button } from "#/components/ui/button";
import { Notice } from "#/components/ui/misc";
import { Sheet } from "#/components/ui/sheet";
import {
    ADDRESS_FIELD_ORDER,
    type AddressDraft,
    type AddressErrors,
    type AddressField,
    addressFieldFor,
    validateAddressDraft,
    validateAddressField,
} from "#/lib/address";
import type { CustomerAddress, Region } from "#/lib/data";
import { useActionRunner } from "#/lib/use-action";

interface AddressSheetProps {
    open: boolean;
    onClose: () => void;
    initial: AddressDraft;
    regions: Region[];
    owner?: { firstName: string; lastName: string; phone: string } | null;
    showDefault?: boolean;
}

/** Add / edit an address-book entry in {@link AddressSheet}; checkout selects the saved one straight away. */
export function AddressEditor({
    addressId,
    onSaved,
    ...sheet
}: AddressSheetProps & { addressId: string | null; onSaved?: (address: CustomerAddress) => void }) {
    const t = useTranslations("addresses");
    return (
        <AddressSheet
            {...sheet}
            idPrefix={`address-${addressId ?? "new"}`}
            title={addressId ? t("editTitle") : t("addTitle")}
            persist={(draft) => saveAddress({ id: addressId, draft })}
            onSaved={onSaved}
        />
    );
}

/**
 * The address form in a sheet (bottom sheet on phones, centered dialog on desktop). Validates in place
 * (10-digit postal code, mobile number, required fields), focuses the first problem, maps the API's own
 * field errors (already in the shopper's language) back onto the fields, and hands what `persist`
 * answered to `onSaved`. `persist` says where the address goes: the address book, or a sales invoice
 * (which has no use for a label: `showLabel={false}`).
 */
export function AddressSheet<T>({
    open,
    onClose,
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
    const run = useActionRunner();
    const [draft, setDraft] = useState<AddressDraft>(initial);
    const [errors, setErrors] = useState<AddressErrors>({});
    const [apiErrors, setApiErrors] = useState<Partial<Record<AddressField, string>>>({});
    const [problem, setProblem] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const blur = (field: AddressField) => {
        const error = validateAddressField(field, draft);
        setErrors((current) => ({ ...current, [field]: error ?? undefined }));
    };

    const submit = () => {
        setProblem(null);
        const found = validateAddressDraft(draft);
        setErrors(found);
        setApiErrors({});
        const first = ADDRESS_FIELD_ORDER.find((field) => found[field]);
        if (first) {
            document.getElementById(`${idPrefix}-${first}`)?.focus();
            return;
        }
        startTransition(async () => {
            const result = await run(() => persist(draft));
            if (result.ok) {
                onSaved?.(result.data);
                onClose();
                return;
            }
            const field = addressFieldFor(result.field);
            if (field) {
                setApiErrors({ [field]: result.error });
                document.getElementById(`${idPrefix}-${field}`)?.focus();
            } else {
                setProblem(result.error);
            }
        });
    };

    return (
        <Sheet
            open={open}
            onClose={onClose}
            desktop="dialog"
            title={title}
            footer={
                <div className="flex gap-2">
                    <Button className="flex-1" loading={pending} onClick={submit}>
                        {pending ? tc("saving") : t("saveAddress")}
                    </Button>
                    <Button variant="ghost" onClick={onClose} disabled={pending}>
                        {tc("cancel")}
                    </Button>
                </div>
            }
        >
            <form
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    submit();
                }}
                className="space-y-4"
            >
                <AddressFields
                    idPrefix={idPrefix}
                    value={draft}
                    onChange={(next) => {
                        setDraft(next);
                        setApiErrors({});
                    }}
                    errors={errors}
                    messages={apiErrors}
                    onBlurField={blur}
                    regions={regions}
                    owner={owner}
                    showDefault={showDefault}
                    showLabel={showLabel}
                />
                {problem ? <Notice tone="danger">{problem}</Notice> : null}
            </form>
        </Sheet>
    );
}
