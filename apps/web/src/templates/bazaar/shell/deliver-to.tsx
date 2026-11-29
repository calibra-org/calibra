"use client";

import { ChevronDown, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";

import { chooseDeliverTo } from "#/actions/location";
import { useCities } from "#/lib/client/use-cities";
import type { CustomerAddress, Region } from "#/lib/data";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button, ButtonLink } from "../ui/button";
import { RadioGroup } from "../ui/controls";
import { Field } from "../ui/field";
import { Select } from "../ui/select";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

/** The serializable deliver-to state the server loads (`loadDeliverTo()`). */
export interface DeliverToData {
    summary: string | null;
    signedIn: boolean;
    addresses: CustomerAddress[];
    selectedId: string | null;
    regions: Region[];
    guestChoice: { regionId: number; cityId: number | null } | null;
}

/**
 * The "deliver to …" control: a chip (`variant="chip"`, desktop nav row) or a slim line
 * (`variant="line"`, under the mobile home header) that opens a sheet. Signed-in shoppers with saved
 * addresses pick one; everyone else picks a province + city, kept in the shared deliver-to cookie
 * (checkout preselects from it and the product page prices shipping with it).
 */
export function DeliverTo({
    data,
    variant = "chip",
    className,
}: {
    data: DeliverToData;
    variant?: "chip" | "line";
    className?: string;
}) {
    const t = useTranslations("delivery");
    const tb = useTranslations("bazaar.shell");
    const run = useActionRunner();
    const toast = useToast();
    const uid = useId();
    /** The control renders twice (mobile line + desktop chip), so field ids are per instance. */
    const provinceId = `bz-deliver-province-${uid}`;
    const cityFieldId = `bz-deliver-city-${uid}`;
    const [open, setOpen] = useState(false);
    const [regionId, setRegionId] = useState<number | null>(data.guestChoice?.regionId ?? null);
    const [cityId, setCityId] = useState<number | null>(data.guestChoice?.cityId ?? null);
    const [pending, startTransition] = useTransition();
    const { cities, loading } = useCities(regionId);
    const useBook = data.signedIn && data.addresses.length > 0;
    const label = data.summary ? t("deliverTo", { place: data.summary }) : t("chooseAddress");

    const apply = (input: Parameters<typeof chooseDeliverTo>[0]) =>
        startTransition(async () => {
            const result = await run(() => chooseDeliverTo(input));
            if (result.ok) setOpen(false);
            else toast({ tone: "error", title: result.error });
        });

    const trigger = (
        <button
            type="button"
            data-testid="deliver-to"
            className={cn(
                "inline-flex min-w-0 items-center gap-1.5 rounded-control text-body-sm transition-colors",
                FOCUS_RING,
                variant === "chip" ? "h-8 px-2 hover:bg-muted" : "h-7 w-full",
                data.summary ? "text-foreground" : "font-bold text-accent-ink",
                className,
            )}
        >
            <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{label}</span>
            <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
    );

    return (
        <Sheet open={open} onOpenChange={setOpen} trigger={trigger} title={t("sheetTitle")}>
            {useBook ? (
                <div className="flex flex-col gap-4">
                    <RadioGroup
                        label={t("sheetTitle")}
                        variant="cards"
                        value={data.selectedId}
                        onValueChange={(id) => apply({ addressId: id })}
                        options={data.addresses.map((address) => ({
                            value: String(address.id),
                            label: [
                                address.city || data.regions.find((r) => r.id === address.region_id)?.name,
                                address.address_line_1,
                            ]
                                .filter(Boolean)
                                .join("، "),
                            description: [address.first_name, address.last_name].filter(Boolean).join(" ") || undefined,
                        }))}
                    />
                    <ButtonLink href="/account/addresses" variant="outline" block onClick={() => setOpen(false)}>
                        {t("manageAddresses")}
                    </ButtonLink>
                </div>
            ) : (
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (!regionId) return;
                        const cityName =
                            cities.find((c) => c.id === cityId)?.name ??
                            data.regions.find((r) => r.id === regionId)?.name ??
                            null;
                        apply({ regionId, cityId, cityName });
                    }}
                >
                    <p className="text-body text-muted-foreground">{t("guestHint")}</p>
                    <Field label={t("province")} htmlFor={provinceId}>
                        <Select
                            id={provinceId}
                            value={regionId ? String(regionId) : null}
                            placeholder={t("chooseProvince")}
                            onValueChange={(value) => {
                                setRegionId(value ? Number(value) : null);
                                setCityId(null);
                            }}
                            options={data.regions.map((region) => ({ value: String(region.id), label: region.name ?? "" }))}
                        />
                    </Field>
                    <Field label={t("city")} htmlFor={cityFieldId}>
                        <Select
                            id={cityFieldId}
                            value={cityId ? String(cityId) : null}
                            placeholder={t("chooseCity")}
                            disabled={!regionId || (loading && cities.length === 0)}
                            onValueChange={(value) => setCityId(value ? Number(value) : null)}
                            options={cities.map((city) => ({ value: String(city.id), label: city.name ?? "" }))}
                        />
                    </Field>
                    <Button type="submit" block disabled={!regionId} loading={pending}>
                        {t("confirm")}
                    </Button>
                    {data.signedIn ? (
                        <ButtonLink href="/account/addresses" variant="outline" block onClick={() => setOpen(false)}>
                            {t("addAddress")}
                        </ButtonLink>
                    ) : (
                        <p className="text-center text-body-sm text-muted-foreground">{tb("deliverToSignInHint")}</p>
                    )}
                </form>
            )}
        </Sheet>
    );
}
