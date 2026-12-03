"use client";

import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";

import { chooseDeliverTo } from "#/actions/location";
import { useCities } from "#/lib/client/use-cities";
import { useProvinces } from "#/lib/client/use-provinces";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

import { Button, ButtonLink } from "../ui/button";
import { RadioGroup } from "../ui/controls";
import { Field } from "../ui/field";
import { Select } from "../ui/select";
import { Sheet } from "../ui/sheet";
import { useToast } from "../ui/toast";

import type { DeliverToData } from "./deliver-to";

/**
 * The deliver-to sheet (loaded on first open, see `DeliverTo`): signed-in shoppers with saved
 * addresses pick one; everyone else picks a province + city, kept in the shared deliver-to cookie.
 */
export function DeliverToSheet({
    data,
    open,
    onOpenChange,
}: {
    data: DeliverToData;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("delivery");
    const tb = useTranslations("bazaar.shell");
    const run = useActionRunner();
    const toast = useToast();
    const uid = useId();
    /** The control renders twice (mobile line + desktop chip), so field ids are per instance. */
    const provinceId = `bz-deliver-province-${uid}`;
    const cityFieldId = `bz-deliver-city-${uid}`;
    const setOpen = onOpenChange;
    const [regionId, setRegionId] = useState<number | null>(data.guestChoice?.regionId ?? null);
    const [cityId, setCityId] = useState<number | null>(data.guestChoice?.cityId ?? null);
    const [pending, startTransition] = useTransition();
    const { cities, loading } = useCities(regionId);
    const { regions } = useProvinces(data.regions);
    const useBook = data.signedIn && data.addresses.length > 0;

    const apply = (input: Parameters<typeof chooseDeliverTo>[0]) =>
        startTransition(async () => {
            const result = await run(() => chooseDeliverTo(input));
            if (result.ok) setOpen(false);
            else toast({ tone: "error", title: result.error });
        });

    return (
        <Sheet open={open} onOpenChange={setOpen} title={t("sheetTitle")}>
            {useBook ? (
                <div className="flex flex-col gap-4">
                    <RadioGroup
                        label={t("sheetTitle")}
                        variant="cards"
                        value={data.selectedId}
                        onValueChange={(id) => apply({ addressId: id })}
                        options={data.addresses.map((address) => ({
                            value: String(address.id),
                            label: [address.city || regions.find((r) => r.id === address.region_id)?.name, address.address_line_1]
                                .filter(Boolean)
                                .join("، "),
                            description: [address.first_name, address.last_name].filter(Boolean).join(" ") || undefined,
                        }))}
                    />
                    <ButtonLink href={routes.account.addresses.generate()} variant="outline" block onClick={() => setOpen(false)}>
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
                            cities.find((c) => c.id === cityId)?.name ?? regions.find((r) => r.id === regionId)?.name ?? null;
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
                            options={regions.map((region) => ({ value: String(region.id), label: region.name ?? "" }))}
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
                        <ButtonLink
                            href={routes.account.addresses.generate()}
                            variant="outline"
                            block
                            onClick={() => setOpen(false)}
                        >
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
