"use client";

import { MapPin, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { deleteAddress, setDefaultAddress } from "#/actions/account";
import { type AddressDraft, type AddressOwner, draftFromAddress, emptyAddressDraft } from "#/lib/address";
import type { CustomerAddress, Region } from "#/lib/data";
import { useRouter } from "#/lib/i18n/navigation";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { AddressCard, useAddressLabel } from "../address/address-card";
import { AddressEditor } from "../address/address-editor";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { Notice } from "../ui/notice";
import { useOverlay } from "../ui/overlay";
import { Sheet } from "../ui/sheet";
import { useToast } from "../ui/toast";

/**
 * The address book: cards with a ⋮ menu (edit, make default, delete after a confirm sheet) and
 * "+ add a new address". Adding and editing happen in a sheet, so the list never reflows under the
 * form; every change refreshes the server list.
 */
export function AddressBook({
    addresses,
    regions,
    owner,
}: {
    addresses: CustomerAddress[];
    regions: Region[];
    owner: AddressOwner | null;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const toast = useToast();
    const run = useActionRunner();
    const router = useRouter();
    const labelOf = useAddressLabel();
    const editor = useOverlay<{ id: string | null; draft: AddressDraft }>();
    const remover = useOverlay<CustomerAddress>();
    /** The address the delete sheet asks about: kept while the sheet animates out. */
    const deleting = remover.payload;
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;

    const openNew = () =>
        editor.open({ id: null, draft: { ...emptyAddressDraft(owner ?? undefined), isDefault: addresses.length === 0 } });

    const makeDefault = (address: CustomerAddress) =>
        startTransition(async () => {
            const result = await run(() => setDefaultAddress(String(address.id)));
            if (result.ok) {
                toast({ tone: "success", title: t("defaultSet") });
                router.refresh();
            } else setError(result.error);
        });

    const confirmDelete = () => {
        if (!deleting) return;
        const target = deleting;
        startTransition(async () => {
            const result = await run(() => deleteAddress(String(target.id)));
            remover.close();
            if (result.ok) {
                toast({ tone: "success", title: t("deleted") });
                router.refresh();
            } else setError(result.error);
        });
    };

    const addButton = (
        <Button variant="outline" onClick={openNew} iconStart={<Plus aria-hidden="true" className="size-4" />}>
            {t("addNew")}
        </Button>
    );

    return (
        <div className="flex flex-col gap-4">
            {error ? <Notice tone="danger">{error}</Notice> : null}
            {addresses.length === 0 ? (
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState
                        icon={MapPin}
                        title={t("empty")}
                        action={
                            <Button onClick={openNew} iconStart={<Plus aria-hidden="true" className="size-4" />}>
                                {t("addNew")}
                            </Button>
                        }
                    />
                </div>
            ) : (
                <>
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-body text-muted-foreground">{t("count", { count: addresses.length })}</p>
                        {addButton}
                    </div>
                    <ul className="grid gap-3 lg:grid-cols-2" aria-busy={pending || undefined}>
                        {addresses.map((address) => (
                            <li
                                key={address.id}
                                className={cn(
                                    "rounded-tile border bg-surface p-4",
                                    address.is_default ? "border-accent-ink/40" : "border-divider",
                                )}
                                data-testid="address-card"
                            >
                                <AddressCard
                                    address={address}
                                    provinceName={provinceName(address.region_id)}
                                    showPostcode
                                    menu={[
                                        {
                                            label: tc("edit"),
                                            onSelect: () =>
                                                editor.open({
                                                    id: String(address.id),
                                                    draft: draftFromAddress(address, owner),
                                                }),
                                        },
                                        ...(address.is_default
                                            ? []
                                            : [{ label: t("makeDefaultAction"), onSelect: () => makeDefault(address) }]),
                                        { label: tc("delete"), tone: "danger" as const, onSelect: () => remover.open(address) },
                                    ]}
                                />
                            </li>
                        ))}
                    </ul>
                </>
            )}

            {editor.payload ? (
                <AddressEditor
                    key={editor.session}
                    {...editor.props}
                    addressId={editor.payload.id}
                    initial={editor.payload.draft}
                    regions={regions}
                    owner={owner}
                    onSaved={() => {
                        toast({ tone: "success", title: t("saved") });
                        router.refresh();
                    }}
                />
            ) : null}

            <Sheet
                {...remover.props}
                title={t("deleteTitle")}
                footer={
                    <div className="flex gap-2">
                        <Button variant="danger" block loading={pending} onClick={confirmDelete}>
                            {tc("delete")}
                        </Button>
                        <Button variant="ghost" onClick={remover.close} disabled={pending}>
                            {tc("cancel")}
                        </Button>
                    </div>
                }
            >
                <p className="text-body leading-7 text-foreground">
                    {deleting ? t("deleteBody", { label: labelOf(deleting) }) : null}
                </p>
            </Sheet>
        </div>
    );
}
