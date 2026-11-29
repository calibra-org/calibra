"use client";

import { Briefcase, EllipsisVertical, House, Mail, MapPin, Phone, Plus, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState, useTransition } from "react";

import { deleteAddress, setDefaultAddress } from "#/actions/account";
import {
    type AddressDraft,
    type AddressOwner,
    draftFromAddress,
    emptyAddressDraft,
    formatAddressLine,
    localMobile,
    type SavedAddressLike,
} from "#/lib/address";
import type { CustomerAddress, Region } from "#/lib/data";
import { localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { Menu, type MenuEntry } from "../ui/menu";
import { Notice } from "../ui/notice";
import { Sheet } from "../ui/sheet";
import { iconButtonClasses } from "../ui/styles";
import { useToast } from "../ui/toast";

import { AddressEditorSheet } from "./address-form";

/** The localized chip text for an address: home / work / its own name. */
export function useAddressLabel() {
    const t = useTranslations("addresses");
    return (address: SavedAddressLike) => {
        if (address.label_kind === "other" || (!address.label_kind && address.label)) return address.label || t("labels.other");
        return t(`labels.${address.label_kind === "work" ? "work" : "home"}`);
    };
}

/**
 * One saved address: label with its icon (and "default"), the full postal line, then postal code,
 * phone and recipient. `menu` renders a ⋮ action menu; `aside` sits at the start (a radio in
 * pickers). Plain markup — the parent decides whether the card is interactive.
 */
export function AddressCard({
    address,
    provinceName,
    menu,
    aside,
    compact = false,
    className,
}: {
    address: SavedAddressLike;
    provinceName: string | null | undefined;
    menu?: MenuEntry[];
    aside?: ReactNode;
    compact?: boolean;
    className?: string;
}) {
    const t = useTranslations("addresses");
    const locale = useLocale();
    const label = useAddressLabel()(address);
    const Icon = address.label_kind === "work" ? Briefcase : address.label_kind === "other" ? MapPin : House;
    const line = formatAddressLine(address, provinceName, { plaque: t("plaque"), unit: t("unit") }, locale);
    const recipient = [address.first_name, address.last_name].filter(Boolean).join(" ");
    return (
        <div className={cn("flex gap-3", className)}>
            {aside}
            <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex items-start gap-2">
                    <p className="flex min-w-0 flex-1 items-center gap-2 text-body font-bold text-foreground">
                        <Icon aria-hidden="true" className="size-4.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{label}</span>
                        {address.is_default ? <Badge tone="accent">{t("default")}</Badge> : null}
                    </p>
                    {menu && menu.length > 0 ? (
                        <Menu
                            entries={menu}
                            trigger={
                                <button
                                    type="button"
                                    aria-label={t("actions", { label })}
                                    className={iconButtonClasses({ size: "md", className: "-m-2" })}
                                >
                                    <EllipsisVertical aria-hidden="true" className="size-5" />
                                </button>
                            }
                        />
                    ) : null}
                </div>
                <p className="text-body leading-7 text-foreground">{line}</p>
                {compact ? (
                    <p className="text-body-sm text-muted-foreground">
                        {recipient}
                        {address.phone ? (
                            <>
                                {" · "}
                                <bdi dir="ltr">{localDigits(localMobile(address.phone), locale)}</bdi>
                            </>
                        ) : null}
                    </p>
                ) : (
                    <ul className="flex flex-col gap-1.5 text-body-sm text-muted-foreground">
                        {address.postcode ? (
                            <li className="flex items-center gap-2">
                                <Mail aria-hidden="true" className="size-4 shrink-0" />
                                <span className="sr-only">{t("postcode")}:</span>
                                <bdi dir="ltr">{localDigits(address.postcode, locale)}</bdi>
                            </li>
                        ) : null}
                        {address.phone ? (
                            <li className="flex items-center gap-2">
                                <Phone aria-hidden="true" className="size-4 shrink-0" />
                                <span className="sr-only">{t("phone")}:</span>
                                <bdi dir="ltr">{localDigits(localMobile(address.phone), locale)}</bdi>
                            </li>
                        ) : null}
                        {recipient ? (
                            <li className="flex items-center gap-2">
                                <UserRound aria-hidden="true" className="size-4 shrink-0" />
                                <span className="sr-only">{t("recipient")}:</span>
                                {recipient}
                            </li>
                        ) : null}
                    </ul>
                )}
            </div>
        </div>
    );
}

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
            setDeleting(null);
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
                                    menu={[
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
                </>
            )}

            {editing ? (
                <AddressEditorSheet
                    key={editing.key}
                    open
                    onOpenChange={(open) => (open ? null : setEditing(null))}
                    addressId={editing.id}
                    initial={editing.draft}
                    regions={regions}
                    owner={owner}
                    onSaved={() => {
                        toast({ tone: "success", title: t("saved") });
                        router.refresh();
                    }}
                />
            ) : null}

            <Sheet
                open={deleting !== null}
                onOpenChange={(open) => (open ? null : setDeleting(null))}
                title={t("deleteTitle")}
                footer={
                    <div className="flex gap-2">
                        <Button variant="danger" block loading={pending} onClick={confirmDelete}>
                            {tc("delete")}
                        </Button>
                        <Button variant="ghost" onClick={() => setDeleting(null)} disabled={pending}>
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
