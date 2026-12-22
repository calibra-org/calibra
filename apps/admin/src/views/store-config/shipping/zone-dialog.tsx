"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { SettingRow } from "#/components/record/setting-row";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { Plus, X } from "#/icons";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminShippingZone,
    type AdminShippingZoneLocation,
    useCreateShippingZone,
    useUpdateShippingZone,
} from "#/lib/queries/shipping";

import { type LocationOptions, useLocationLabel } from "./location-label";

type LocationType = AdminShippingZoneLocation["type"];
type DraftLocation = { type: LocationType; code: string };

const POSTCODE_RE = /^[0-9A-Za-z -]{1,20}$/;

function sameLocations(a: DraftLocation[], b: DraftLocation[]): boolean {
    const key = (list: DraftLocation[]) =>
        list
            .map((l) => `${l.type}:${l.code}`)
            .sort()
            .join("|");
    return key(a) === key(b);
}

/**
 * Create / edit a shipping zone: name, fallback flag and the address rules. Rules are edited as a
 * set and sent whole on Save (the API no-ops an identical set). The fallback switch can only be
 * turned on — demoting the fallback happens by promoting another zone.
 */
export function ZoneDialog({
    open,
    zone,
    options,
    onClose,
}: {
    open: boolean;
    zone: AdminShippingZone | null;
    options: LocationOptions;
    onClose: () => void;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Shipping.zones");
    const reasons = useTranslations("Common.reasons");
    const commonT = useTranslations("Common");
    const labelFor = useLocationLabel(options);
    const create = useCreateShippingZone();
    const update = useUpdateShippingZone();
    const pending = create.isPending || update.isPending;

    const initialLocations: DraftLocation[] = (zone?.locations ?? []).map(({ type, code }) => ({ type, code }));
    const [name, setName] = useState(zone?.name ?? "");
    const [isFallback, setIsFallback] = useState(zone?.is_fallback ?? false);
    const [locations, setLocations] = useState<DraftLocation[]>(initialLocations);
    const [nameError, setNameError] = useState<string | null>(null);

    const [draftType, setDraftType] = useState<LocationType>("state");
    const [draftCode, setDraftCode] = useState("");
    const [draftError, setDraftError] = useState<string | null>(null);

    const enabledCountries = options.countries.filter((c) => c.enabled !== false);
    const dirty =
        zone === null ||
        name.trim() !== zone.name ||
        isFallback !== zone.is_fallback ||
        !sameLocations(locations, initialLocations);

    const addLocation = () => {
        const code = draftType === "postcode" ? draftCode.trim() : draftCode.trim().toUpperCase();
        if (code.length === 0) return;
        if (draftType === "postcode" && !POSTCODE_RE.test(code)) {
            setDraftError(t("postcodeInvalid"));
            return;
        }
        if (locations.some((l) => l.type === draftType && l.code === code)) {
            setDraftCode("");
            return;
        }
        setLocations([...locations, { type: draftType, code }]);
        setDraftCode("");
        setDraftError(null);
    };

    const save = () => {
        const trimmed = name.trim();
        if (trimmed.length === 0) {
            setNameError(t("nameRequired"));
            return;
        }
        const handlers = {
            onSuccess: () => {
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                onClose();
            },
            onError: (error: unknown) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
        };
        if (zone === null) {
            create.mutate({ name: trimmed, is_fallback: isFallback, locations }, handlers);
            return;
        }
        update.mutate(
            {
                id: zone.id,
                body: {
                    ...(trimmed !== zone.name ? { name: trimmed } : {}),
                    ...(isFallback !== zone.is_fallback ? { is_fallback: isFallback } : {}),
                    ...(sameLocations(locations, initialLocations) ? {} : { locations }),
                },
            },
            handlers,
        );
    };

    const typeLabel = (type: LocationType) => t(`locationTypes.${type}`);

    return (
        <Dialog
            open={open}
            size="lg"
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={zone === null ? t("addTitle") : t("editTitle")}
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
                        {commonT("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        type="button"
                        onClick={save}
                        isLoading={pending}
                        disabledReason={dirty ? undefined : reasons("nothingChanged")}
                    >
                        {commonT("save")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="zone-name">{t("table.name")}</Label>
                    <Input
                        id="zone-name"
                        value={name}
                        aria-invalid={nameError !== null}
                        onChange={(event) => {
                            setName(event.target.value);
                            setNameError(null);
                        }}
                    />
                    {nameError ? <p className="text-danger text-meta">{nameError}</p> : null}
                </div>

                <SettingRow
                    htmlFor="zone-fallback"
                    label={t("fallback")}
                    hint={zone?.is_fallback ? t("fallbackLocked") : t("fallbackHelp")}
                    control={
                        <Switch
                            id="zone-fallback"
                            aria-describedby="zone-fallback-hint"
                            checked={isFallback}
                            onCheckedChange={setIsFallback}
                            disabled={zone?.is_fallback === true}
                        />
                    }
                />

                <div className="flex flex-col gap-2">
                    <span className="font-medium text-ui">{t("table.locations")}</span>
                    <p className="text-muted-foreground text-meta">{t("locationsHelp")}</p>
                    {locations.length === 0 ? (
                        <p className="rounded-md border border-dashed px-3 py-4 text-center text-muted-foreground text-ui">
                            {isFallback ? t("noCountries") : t("noLocations")}
                        </p>
                    ) : (
                        <ul className="flex flex-wrap gap-2">
                            {locations.map((location) => (
                                <li
                                    key={`${location.type}:${location.code}`}
                                    className="flex items-center gap-1 rounded-full border bg-inset ps-3 pe-1 text-ui"
                                >
                                    <span className="text-muted-foreground text-meta">{typeLabel(location.type)}:</span>
                                    <span dir={location.type === "postcode" ? "ltr" : undefined}>{labelFor(location)}</span>
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        className="size-6 rounded-full"
                                        aria-label={commonT("remove")}
                                        onClick={() => setLocations(locations.filter((l) => l !== location))}
                                    >
                                        <X aria-hidden="true" />
                                    </IconButton>
                                </li>
                            ))}
                        </ul>
                    )}

                    <div className="flex flex-wrap items-start gap-2 pt-1">
                        <Select
                            value={draftType}
                            onValueChange={(value) => {
                                setDraftType(value as LocationType);
                                setDraftCode("");
                                setDraftError(null);
                            }}
                        >
                            <SelectTrigger className="w-36" aria-label={t("locationType")}>
                                <SelectValue>{(value) => typeLabel(value as LocationType)}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {(["state", "country", "postcode"] as const).map((type) => (
                                    <SelectItem key={type} value={type}>
                                        {typeLabel(type)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        {draftType === "postcode" ? (
                            <div className="flex min-w-40 flex-1 flex-col gap-1">
                                <Input
                                    dir="ltr"
                                    value={draftCode}
                                    placeholder="1234567890"
                                    aria-label={typeLabel("postcode")}
                                    aria-invalid={draftError !== null}
                                    onChange={(event) => {
                                        setDraftCode(event.target.value);
                                        setDraftError(null);
                                    }}
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter") {
                                            event.preventDefault();
                                            addLocation();
                                        }
                                    }}
                                />
                                {draftError ? <p className="text-danger text-meta">{draftError}</p> : null}
                            </div>
                        ) : (
                            <Select value={draftCode} onValueChange={(value) => setDraftCode(String(value))}>
                                <SelectTrigger className="min-w-40 flex-1" aria-label={typeLabel(draftType)}>
                                    <SelectValue>
                                        {(value) =>
                                            value ? labelFor({ type: draftType, code: String(value) }) : commonT("select")
                                        }
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {draftType === "country"
                                        ? enabledCountries.map((c) => (
                                              <SelectItem key={c.code} value={c.code}>
                                                  {c.name[locale]}
                                              </SelectItem>
                                          ))
                                        : options.provinces.map((p) => (
                                              <SelectItem key={p.code} value={p.code}>
                                                  {p.name[locale]}
                                              </SelectItem>
                                          ))}
                                </SelectContent>
                            </Select>
                        )}

                        <Button
                            type="button"
                            variant="outline"
                            className="gap-1.5"
                            onClick={addLocation}
                            disabledReason={
                                draftCode.trim() === "" ? t("locationRequired", { type: typeLabel(draftType) }) : undefined
                            }
                        >
                            <Plus className="size-4" aria-hidden="true" />
                            {commonT("add")}
                        </Button>
                    </div>
                </div>
            </div>
        </Dialog>
    );
}
