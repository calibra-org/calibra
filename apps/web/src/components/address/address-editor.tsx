"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { saveAddress } from "#/actions/account";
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

/**
 * Add / edit an address in a sheet (bottom sheet on phones, centered dialog on desktop). Validates
 * in place (10-digit postal code, mobile number, required fields), focuses the first problem, maps
 * the API's own field errors (already in the shopper's language) back onto the fields, and hands
 * the saved address to `onSaved` — checkout selects it straight away.
 */
export function AddressEditor({
    open,
    onClose,
    addressId,
    initial,
    regions,
    owner,
    onSaved,
    showDefault = true,
}: {
    open: boolean;
    onClose: () => void;
    addressId: string | null;
    initial: AddressDraft;
    regions: Region[];
    owner?: { firstName: string; lastName: string; phone: string } | null;
    onSaved?: (address: CustomerAddress) => void;
    showDefault?: boolean;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const run = useActionRunner();
    const [draft, setDraft] = useState<AddressDraft>(initial);
    const [errors, setErrors] = useState<AddressErrors>({});
    const [apiErrors, setApiErrors] = useState<Partial<Record<AddressField, string>>>({});
    const [problem, setProblem] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const idPrefix = `address-${addressId ?? "new"}`;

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
            const result = await run(() => saveAddress({ id: addressId, draft }));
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
            title={addressId ? t("editTitle") : t("addTitle")}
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
                />
                {problem ? <Notice tone="danger">{problem}</Notice> : null}
                <button type="submit" className="sr-only" tabIndex={-1}>
                    {t("saveAddress")}
                </button>
            </form>
        </Sheet>
    );
}
