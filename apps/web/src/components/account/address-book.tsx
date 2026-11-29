"use client";

import { MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { deleteAddress, saveAddress } from "#/actions/account";
import { Button } from "#/components/ui/button";
import { Checkbox, Field, Input, Select } from "#/components/ui/field";
import { Badge, EmptyState, Notice } from "#/components/ui/misc";
import type { CustomerAddress, Region } from "#/lib/data";

function AddressForm({ regions, address, onDone }: { regions: Region[]; address?: CustomerAddress; onDone: () => void }) {
    const t = useTranslations("checkout");
    const ta = useTranslations("account");
    const tc = useTranslations("common");
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const d = new FormData(event.currentTarget);
        const get = (key: string) => String(d.get(key) ?? "");
        startTransition(async () => {
            const result = await saveAddress({
                id: address?.id,
                label: get("label"),
                firstName: get("firstName"),
                lastName: get("lastName"),
                phone: get("phone"),
                regionId: Number(get("region")) || null,
                city: get("city"),
                addressLine1: get("addressLine1"),
                addressLine2: get("addressLine2"),
                postcode: get("postcode"),
                isDefault: d.get("isDefault") === "1",
            });
            if (result.ok) onDone();
            else setError(result.error);
        });
    };
    const id = address?.id ?? "new";
    return (
        <form onSubmit={onSubmit} className="space-y-4 rounded-(--radius-card) border border-border bg-surface p-5 sm:p-6">
            <h3 className="font-bold text-foreground">{address ? ta("editAddress") : ta("addAddress")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
                <Field label={ta("label")} htmlFor={`${id}-label`} optionalLabel={tc("optional")} className="sm:col-span-2">
                    <Input id={`${id}-label`} name="label" maxLength={60} defaultValue={address?.label ?? ""} />
                </Field>
                <Field label={t("firstName")} htmlFor={`${id}-first`}>
                    <Input id={`${id}-first`} name="firstName" required maxLength={80} defaultValue={address?.first_name ?? ""} />
                </Field>
                <Field label={t("lastName")} htmlFor={`${id}-last`}>
                    <Input id={`${id}-last`} name="lastName" required maxLength={80} defaultValue={address?.last_name ?? ""} />
                </Field>
                <Field label={t("phone")} htmlFor={`${id}-phone`}>
                    <Input
                        id={`${id}-phone`}
                        name="phone"
                        type="tel"
                        dir="ltr"
                        className="text-start"
                        defaultValue={address?.phone ?? ""}
                    />
                </Field>
                <Field label={t("province")} htmlFor={`${id}-region`}>
                    <Select id={`${id}-region`} name="region" required defaultValue={address?.region_id ?? ""}>
                        <option value="">{t("chooseProvince")}</option>
                        {regions.map((r) => (
                            <option key={r.id} value={r.id}>
                                {r.name}
                            </option>
                        ))}
                    </Select>
                </Field>
                <Field label={t("city")} htmlFor={`${id}-city`}>
                    <Input id={`${id}-city`} name="city" required maxLength={120} defaultValue={address?.city ?? ""} />
                </Field>
                <Field label={t("postcode")} htmlFor={`${id}-postcode`} hint={t("postcodeHint")}>
                    <Input
                        id={`${id}-postcode`}
                        name="postcode"
                        inputMode="numeric"
                        dir="ltr"
                        maxLength={10}
                        className="text-start"
                        defaultValue={address?.postcode ?? ""}
                    />
                </Field>
                <Field label={t("addressLine")} htmlFor={`${id}-line1`} className="sm:col-span-2">
                    <Input
                        id={`${id}-line1`}
                        name="addressLine1"
                        required
                        maxLength={255}
                        defaultValue={address?.address_line_1 ?? ""}
                    />
                </Field>
                <Field label={t("addressLine2")} htmlFor={`${id}-line2`} optionalLabel={tc("optional")} className="sm:col-span-2">
                    <Input id={`${id}-line2`} name="addressLine2" maxLength={255} defaultValue={address?.address_line_2 ?? ""} />
                </Field>
            </div>
            <Checkbox name="isDefault" value="1" defaultChecked={address?.is_default ?? false} label={ta("makeDefault")} />
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <div className="flex gap-2">
                <Button type="submit" loading={pending}>
                    {pending ? tc("saving") : tc("save")}
                </Button>
                <Button variant="ghost" onClick={onDone}>
                    {tc("cancel")}
                </Button>
            </div>
        </form>
    );
}

/** The address book: list, add, edit, delete, and mark default. */
export function AddressBook({ addresses, regions }: { addresses: CustomerAddress[]; regions: Region[] }) {
    const t = useTranslations("account");
    const tc = useTranslations("common");
    const [editing, setEditing] = useState<string | "new" | null>(null);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const regionName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? "";

    return (
        <div className="space-y-4">
            {error ? <Notice tone="danger">{error}</Notice> : null}
            {addresses.length === 0 && editing !== "new" ? (
                <EmptyState icon={<MapPin aria-hidden="true" className="size-8" />} title={t("noAddresses")} />
            ) : null}
            <ul className="grid gap-4 md:grid-cols-2">
                {addresses.map((address) =>
                    editing === address.id ? (
                        <li key={address.id} className="md:col-span-2">
                            <AddressForm regions={regions} address={address} onDone={() => setEditing(null)} />
                        </li>
                    ) : (
                        <li
                            key={address.id}
                            className="flex flex-col gap-3 rounded-(--radius-card) border border-border bg-surface p-5"
                        >
                            <div className="flex items-center gap-2">
                                <span className="font-bold text-foreground">
                                    {address.label || `${address.first_name} ${address.last_name}`}
                                </span>
                                {address.is_default ? (
                                    <Badge tone="accent">
                                        <Star aria-hidden="true" className="size-3" />
                                        {t("default")}
                                    </Badge>
                                ) : null}
                            </div>
                            <p className="text-sm leading-7 text-muted-foreground">
                                {[regionName(address.region_id), address.city, address.address_line_1, address.address_line_2]
                                    .filter(Boolean)
                                    .join("، ")}
                            </p>
                            <div className="mt-auto flex gap-2">
                                <Button variant="outline" size="sm" onClick={() => setEditing(address.id)}>
                                    <Pencil aria-hidden="true" className="size-3.5" />
                                    {tc("edit")}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-danger hover:bg-danger-soft"
                                    disabled={pending}
                                    onClick={() => {
                                        if (!window.confirm(t("deleteAddressConfirm"))) return;
                                        startTransition(async () => {
                                            const result = await deleteAddress(address.id);
                                            if (!result.ok) setError(result.error);
                                        });
                                    }}
                                >
                                    <Trash2 aria-hidden="true" className="size-3.5" />
                                    {tc("delete")}
                                </Button>
                            </div>
                        </li>
                    ),
                )}
            </ul>
            {editing === "new" ? (
                <AddressForm regions={regions} onDone={() => setEditing(null)} />
            ) : (
                <Button variant="outline" onClick={() => setEditing("new")}>
                    <Plus aria-hidden="true" className="size-4" />
                    {t("addAddress")}
                </Button>
            )}
        </div>
    );
}
