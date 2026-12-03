"use client";

import { cn } from "@raayti/shared";
import { ChevronDown, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";

import { chooseDeliverTo } from "#/actions/location";
import { AddressEditor } from "#/components/address/address-editor";
import { useCities } from "#/components/address/address-fields";
import { AddressPicker } from "#/components/address/address-picker";
import { Button, buttonClass } from "#/components/ui/button";
import { Field, Select } from "#/components/ui/field";
import { Sheet } from "#/components/ui/sheet";
import { emptyAddressDraft } from "#/lib/address";
import type { CustomerAddress, Region } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/** The deliver-to trigger and its sheet (see `DeliverTo` for what it shows). */
export function DeliverToButton({
    className,
    label,
    hasChoice,
    signedIn,
    addresses,
    selectedId,
    regions,
    guestChoice,
    owner,
}: {
    className?: string;
    label: string;
    hasChoice: boolean;
    signedIn: boolean;
    addresses: CustomerAddress[];
    selectedId: string | null;
    regions: Region[];
    guestChoice: { regionId: number; cityId: number | null } | null;
    owner: { firstName: string; lastName: string; phone: string } | null;
}) {
    const t = useTranslations("delivery");
    const run = useActionRunner();
    /** The bar renders twice (phone row + desktop nav), so field ids must be unique per instance. */
    const uid = useId();
    const provinceId = `deliver-to-province-${uid}`;
    const cityFieldId = `deliver-to-city-${uid}`;
    const [open, setOpen] = useState(false);
    const [adding, setAdding] = useState<number | null>(null);
    const [regionId, setRegionId] = useState<number | null>(guestChoice?.regionId ?? null);
    const [cityId, setCityId] = useState<number | null>(guestChoice?.cityId ?? null);
    const [pending, startTransition] = useTransition();
    const { cities, loading } = useCities(regionId);
    const useBook = signedIn && addresses.length > 0;

    const apply = (input: Parameters<typeof chooseDeliverTo>[0]) =>
        startTransition(async () => {
            await run(() => chooseDeliverTo(input));
            setOpen(false);
        });

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                data-testid="deliver-to"
                className={cn(
                    "inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm transition hover:bg-muted",
                    hasChoice ? "text-foreground" : "font-semibold text-accent-ink",
                    className,
                )}
            >
                <MapPin aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate">{label}</span>
                <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            <Sheet open={open} onClose={() => setOpen(false)} desktop="dialog" title={t("sheetTitle")}>
                {useBook ? (
                    <div className="space-y-4">
                        <AddressPicker
                            name={`deliver-to-address-${uid}`}
                            addresses={addresses}
                            regions={regions}
                            selectedId={selectedId}
                            onSelect={(address) => apply({ addressId: String(address.id) })}
                            onAddNew={() => {
                                setOpen(false);
                                setAdding(Date.now());
                            }}
                        />
                        <Link
                            href={routes.account.addresses.generate()}
                            className={buttonClass("ghost", "sm")}
                            onClick={() => setOpen(false)}
                        >
                            {t("manageAddresses")}
                        </Link>
                    </div>
                ) : (
                    <form
                        className="space-y-4"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (!regionId) return;
                            const cityName =
                                cities.find((c) => c.id === cityId)?.name ?? regions.find((r) => r.id === regionId)?.name ?? null;
                            apply({ regionId, cityId, cityName });
                        }}
                    >
                        <p className="text-sm leading-7 text-muted-foreground">{t("guestHint")}</p>
                        <Field label={t("province")} htmlFor={provinceId}>
                            <Select
                                id={provinceId}
                                value={regionId ?? ""}
                                onChange={(event) => {
                                    setRegionId(Number(event.target.value) || null);
                                    setCityId(null);
                                }}
                            >
                                <option value="">{t("chooseProvince")}</option>
                                {regions.map((region) => (
                                    <option key={region.id} value={region.id}>
                                        {region.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        <Field label={t("city")} htmlFor={cityFieldId}>
                            <Select
                                id={cityFieldId}
                                value={cityId ?? ""}
                                disabled={!regionId || (loading && cities.length === 0)}
                                onChange={(event) => setCityId(Number(event.target.value) || null)}
                            >
                                <option value="">{t("chooseCity")}</option>
                                {cities.map((city) => (
                                    <option key={city.id} value={city.id}>
                                        {city.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        <Button type="submit" className="w-full" disabled={!regionId} loading={pending}>
                            {t("confirm")}
                        </Button>
                        {signedIn ? (
                            <Button
                                type="button"
                                variant="outline"
                                className="w-full"
                                onClick={() => {
                                    setOpen(false);
                                    setAdding(Date.now());
                                }}
                            >
                                {t("addAddress")}
                            </Button>
                        ) : null}
                    </form>
                )}
            </Sheet>
            {adding !== null ? (
                <AddressEditor
                    key={adding}
                    open
                    onClose={() => setAdding(null)}
                    addressId={null}
                    initial={emptyAddressDraft(owner ?? undefined)}
                    regions={regions}
                    owner={owner}
                    onSaved={(address) => void run(() => chooseDeliverTo({ addressId: String(address.id) }))}
                />
            ) : null}
        </>
    );
}
