"use client";

import { MapPin, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { deleteAddress, setDefaultAddress } from "#/actions/account";
import { AddressCard, useAddressLabel } from "#/components/address/address-card";
import { AddressEditor } from "#/components/address/address-editor";
import { Button } from "#/components/ui/button";
import { EmptyState, Notice } from "#/components/ui/misc";
import { Sheet } from "#/components/ui/sheet";
import { useToast } from "#/components/ui/toast";
import { type AddressDraft, draftFromAddress, emptyAddressDraft } from "#/lib/address";
import type { CustomerAddress, Region } from "#/lib/data";
import { useActionRunner } from "#/lib/use-action";

type Owner = { firstName: string; lastName: string; phone: string } | null;

/**
 * The address book: Digikala-style cards (label, full address, postal code, phone, recipient) with
 * a ⋮ menu to edit, make default or delete (after a confirm), and "+ add a new address". Adding and
 * editing happen in a sheet (bottom sheet on phones), so the list never reflows under the form.
 */
export function AddressBook({ addresses, regions, owner }: { addresses: CustomerAddress[]; regions: Region[]; owner: Owner }) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const toast = useToast();
    const run = useActionRunner();
    const labelOf = useAddressLabel();
    const [editing, setEditing] = useState<{ id: string | null; draft: AddressDraft; key: number } | null>(null);
    const [deleting, setDeleting] = useState<CustomerAddress | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;

    const openNew = () =>
        setEditing({
            id: null,
            draft: { ...emptyAddressDraft(owner ?? undefined), isDefault: addresses.length === 0 },
            key: Date.now(),
        });

    const makeDefault = (address: CustomerAddress) =>
        startTransition(async () => {
            const result = await run(() => setDefaultAddress(String(address.id)));
            if (result.ok) toast({ tone: "success", title: t("defaultSet") });
            else setError(result.error);
        });

    const confirmDelete = () => {
        if (!deleting) return;
        const target = deleting;
        startTransition(async () => {
            const result = await run(() => deleteAddress(String(target.id)));
            setDeleting(null);
            if (result.ok) toast({ tone: "success", title: t("deleted") });
            else setError(result.error);
        });
    };

    return (
        <div className="space-y-4">
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">{t("count", { count: addresses.length })}</p>
                <Button variant="outline" onClick={openNew}>
                    <Plus aria-hidden="true" className="size-4" />
                    {t("addNew")}
                </Button>
            </div>
            {addresses.length === 0 ? (
                <EmptyState
                    icon={<MapPin aria-hidden="true" className="size-8" />}
                    title={t("empty")}
                    action={
                        <Button onClick={openNew}>
                            <Plus aria-hidden="true" className="size-4" />
                            {t("addNew")}
                        </Button>
                    }
                />
            ) : (
                <ul
                    className="divide-y divide-border rounded-xl border border-border bg-surface"
                    aria-busy={pending || undefined}
                >
                    {addresses.map((address) => (
                        <li key={address.id} className="p-5" data-testid="address-card">
                            <AddressCard
                                address={address}
                                provinceName={provinceName(address.region_id)}
                                actions={[
                                    {
                                        label: tc("edit"),
                                        onSelect: () =>
                                            setEditing({
                                                id: String(address.id),
                                                draft: draftFromAddress(address, owner),
                                                key: Date.now(),
                                            }),
                                    },
                                    ...(address.is_default
                                        ? []
                                        : [{ label: t("makeDefaultAction"), onSelect: () => makeDefault(address) }]),
                                    { label: tc("delete"), tone: "danger" as const, onSelect: () => setDeleting(address) },
                                ]}
                            />
                        </li>
                    ))}
                </ul>
            )}

            {editing ? (
                <AddressEditor
                    key={editing.key}
                    open
                    onClose={() => setEditing(null)}
                    addressId={editing.id}
                    initial={editing.draft}
                    regions={regions}
                    owner={owner}
                    onSaved={() => toast({ tone: "success", title: t("saved") })}
                />
            ) : null}

            <Sheet
                open={deleting !== null}
                onClose={() => setDeleting(null)}
                desktop="dialog"
                title={t("deleteTitle")}
                footer={
                    <div className="flex gap-2">
                        <Button variant="danger" className="flex-1" loading={pending} onClick={confirmDelete}>
                            {tc("delete")}
                        </Button>
                        <Button variant="ghost" onClick={() => setDeleting(null)} disabled={pending}>
                            {tc("cancel")}
                        </Button>
                    </div>
                }
            >
                <p className="text-sm leading-7 text-foreground">
                    {deleting ? t("deleteBody", { label: labelOf(deleting) }) : null}
                </p>
            </Sheet>
        </div>
    );
}
