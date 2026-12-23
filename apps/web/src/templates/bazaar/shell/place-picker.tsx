"use client";

import { Combobox } from "@base-ui/react/combobox";
import { Check, CircleAlert, MapPin, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useRef, useState } from "react";

import { usePlaces } from "#/lib/client/use-places";
import { cn } from "#/templates/bazaar/lib/cn";
import { useMediaQuery } from "#/templates/bazaar/lib/use-media-query";

import {
    cityPlace,
    type CityPlace,
    indexPlaces,
    type Place,
    popularCities,
    provincePlace,
    searchPlaces,
} from "../lib/place-search";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/feedback";
import { ChevronBack, ChevronForward } from "../ui/layout";
import { ScrollArea } from "../ui/scroll-area";
import { chipClasses, FOCUS_RING } from "../ui/styles";

/** A device with a real keyboard: focus the search at once. On touch that would throw up the keyboard over the list. */
const KEYBOARD_QUERY = "(hover: hover) and (pointer: fine)";

const ROW =
    "flex min-h-12 cursor-pointer items-center gap-3 rounded-control px-3 text-body outline-none data-highlighted:bg-muted";
const GROUP_LABEL = "px-3 pt-4 pb-1.5 text-body-sm font-bold text-muted-foreground";

/** What a pick means for the delivery cookie: a city, or a province alone when the city isn't listed. */
export interface PlaceChoice {
    regionId: number;
    cityId: number | null;
    /** The city, or the province's name when it stands alone. */
    cityName: string;
}

/**
 * Find a city, all in one place and with one tap: type any part of its name (the whole country is
 * searched), tap one of the largest cities, or open its province. Built on an inline Base UI Combobox:
 * the arrow keys walk whatever is shown, Enter picks, and an empty Backspace leaves a province.
 */
export function PlacePicker({
    current,
    onPick,
}: {
    current: { regionId: number; cityId: number | null } | null;
    onPick: (choice: PlaceChoice) => void;
}) {
    const t = useTranslations("bazaar.shell.places");
    const { data, isError, refetch } = usePlaces();
    const [query, setQuery] = useState("");
    const [openId, setOpenId] = useState<number | null>(null);
    const keyboard = useMediaQuery(KEYBOARD_QUERY);
    const input = useRef<HTMLInputElement>(null);
    const viewport = useRef<HTMLDivElement>(null);
    const provinces = useMemo(() => data ?? [], [data]);
    const province = provinces.find((entry) => entry.id === openId) ?? null;
    const index = useMemo(() => indexPlaces(province ? [province] : provinces), [province, provinces]);
    const searching = query.trim() !== "";
    const results = useMemo(
        () => searchPlaces(index, query).filter((place) => !province || place.kind === "city"),
        [index, province, query],
    );
    const popular = useMemo(() => {
        const cities = popularCities(provinces);
        const home = provinces.find((entry) => entry.id === current?.regionId);
        const city = home?.cities.find((entry) => entry.id === current?.cityId);
        /** The saved city leads, whatever its size. */
        return home && city ? [cityPlace(home, city), ...cities.filter((entry) => entry.id !== city.id)] : cities;
    }, [provinces, current]);

    let shown: Place[];
    if (searching) shown = results;
    else if (province) shown = province.cities.map((city) => cityPlace(province, city));
    else shown = [...popular, ...provinces.map(provincePlace)];
    /** Inside a province there is always a way on, also when the search finds nothing. */
    const unlisted: Place | null = province
        ? { kind: "unlisted", key: `u${province.id}`, regionId: province.id, province: province.name }
        : null;
    if (unlisted) shown = [...shown, unlisted];

    const show = (regionId: number | null) => {
        setOpenId(regionId);
        setQuery("");
        viewport.current?.scrollTo({ top: 0 });
        if (keyboard) input.current?.focus();
    };
    const pick = (place: Place | null) => {
        if (!place) return;
        if (place.kind === "province") {
            show(place.id);
            return;
        }
        if (place.kind === "city") onPick({ regionId: place.regionId, cityId: place.id, cityName: place.name });
        else onPick({ regionId: place.regionId, cityId: null, cityName: place.province });
    };
    const isCurrent = (place: Place) => place.kind === "city" && place.id === current?.cityId;
    const mark = (place: Place) => (isCurrent(place) ? <Check aria-hidden="true" className="size-4.5 text-accent-ink" /> : null);

    const cityRow = (city: CityPlace) => (
        <Combobox.Item key={city.key} value={city} className={ROW}>
            <MapPin aria-hidden="true" className="size-4.5 shrink-0 text-muted-foreground" />
            <span className={cn("min-w-0 flex-1 truncate", isCurrent(city) && "font-bold text-accent-ink")}>
                {city.name}
                {searching && !province && city.name !== city.province ? (
                    <span className="ms-2 text-body-sm font-normal text-muted-foreground">{city.province}</span>
                ) : null}
            </span>
            {mark(city)}
        </Combobox.Item>
    );
    const provinceRow = (place: Extract<Place, { kind: "province" }>) => (
        <Combobox.Item key={place.key} value={place} className={ROW}>
            <span className={cn("min-w-0 flex-1 truncate", place.id === current?.regionId && "font-bold text-accent-ink")}>
                {searching ? t("provinceNamed", { name: place.name }) : place.name}
            </span>
            <ChevronForward className="text-muted-foreground" />
        </Combobox.Item>
    );
    const unlistedRow = unlisted ? (
        <Combobox.Item key={unlisted.key} value={unlisted} className={cn(ROW, "mt-1")}>
            <span className="min-w-0 flex-1 py-2">
                <span className="block text-foreground">{t("unlisted")}</span>
                <span className="block text-body-sm text-muted-foreground">
                    {t("unlistedHint", { province: province?.name ?? "" })}
                </span>
            </span>
        </Combobox.Item>
    ) : null;

    let body: ReactNode;
    if (isError) {
        body = (
            <Message icon={<CircleAlert />} text={t("failed")}>
                <Button variant="outline" onClick={() => void refetch()}>
                    {t("retry")}
                </Button>
            </Message>
        );
    } else if (!data) body = <LoadingRows />;
    else if (searching) {
        body =
            results.length > 0 ? (
                <div className="pt-2">
                    {results.map((place) => {
                        if (place.kind === "city") return cityRow(place);
                        return place.kind === "province" ? provinceRow(place) : null;
                    })}
                    {unlistedRow}
                </div>
            ) : (
                <>
                    <Message icon={<Search />} text={t("nothing", { query: query.trim() })}>
                        {province ? null : <p className="text-body-sm text-muted-foreground">{t("nothingHint")}</p>}
                    </Message>
                    {unlistedRow}
                </>
            );
    } else if (province) {
        body = (
            <div className="pt-2">
                {province.cities.map((city) => cityRow(cityPlace(province, city)))}
                {unlistedRow}
            </div>
        );
    } else {
        body = (
            <>
                <Combobox.Group>
                    <Combobox.GroupLabel className={GROUP_LABEL}>
                        {popular.some(isCurrent) ? t("yoursAndPopular") : t("popular")}
                    </Combobox.GroupLabel>
                    <div className="flex flex-wrap gap-2 px-3 pb-1">
                        {popular.map((city) => (
                            <Combobox.Item
                                key={city.key}
                                value={city}
                                className={chipClasses({
                                    active: isCurrent(city),
                                    className:
                                        "h-10 cursor-pointer gap-1.5 px-4 text-body outline-none data-highlighted:border-accent",
                                })}
                            >
                                {city.name}
                                {mark(city)}
                            </Combobox.Item>
                        ))}
                    </div>
                </Combobox.Group>
                <Combobox.Group>
                    <Combobox.GroupLabel className={GROUP_LABEL}>{t("provinces")}</Combobox.GroupLabel>
                    {provinces.map((entry) => provinceRow(provincePlace(entry)))}
                </Combobox.Group>
            </>
        );
    }

    return (
        <Combobox.Root
            inline
            open
            items={shown}
            filter={null}
            value={null}
            onValueChange={(next: Place | null) => pick(next)}
            inputValue={query}
            onInputValueChange={(next, { reason }) => {
                if (reason !== "input-change" && reason !== "input-clear") return;
                setQuery(next);
                viewport.current?.scrollTo({ top: 0 });
            }}
            itemToStringLabel={(place: Place) => (place.kind === "unlisted" ? place.province : place.name)}
            autoHighlight
        >
            <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 flex-col gap-2 border-b border-divider px-4 py-3">
                    <div className="relative">
                        <Search
                            aria-hidden="true"
                            className="pointer-events-none absolute start-3.5 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
                        />
                        <Combobox.Input
                            ref={input}
                            autoFocus={keyboard}
                            aria-label={t("search")}
                            placeholder={province ? t("searchIn", { province: province.name }) : t("search")}
                            enterKeyHint="done"
                            autoComplete="off"
                            onKeyDown={(event) => {
                                if (event.key === "Backspace" && query === "" && province) show(null);
                            }}
                            className="h-12 w-full rounded-control border border-transparent bg-muted ps-11 pe-11 text-field text-foreground transition-colors outline-none placeholder:text-muted-foreground focus:border-accent-ink focus:bg-field"
                        />
                        {query === "" ? null : (
                            <button
                                type="button"
                                aria-label={t("clear")}
                                onClick={() => {
                                    setQuery("");
                                    input.current?.focus();
                                }}
                                className={cn(
                                    "absolute end-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-control text-muted-foreground hover:text-foreground",
                                    FOCUS_RING,
                                )}
                            >
                                <X aria-hidden="true" className="size-4.5" />
                            </button>
                        )}
                    </div>
                    {province ? (
                        <button
                            type="button"
                            onClick={() => show(null)}
                            className={cn(
                                "flex h-9 items-center gap-1.5 self-start rounded-control text-body-sm font-bold text-accent-ink",
                                FOCUS_RING,
                            )}
                        >
                            <ChevronBack />
                            {t("allProvinces")}
                        </button>
                    ) : null}
                </div>
                <ScrollArea
                    viewportRef={viewport}
                    focusable={false}
                    fade
                    className="flex-1"
                    contentClassName="px-1 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]"
                >
                    <Combobox.List aria-busy={!data && !isError} className="outline-none">
                        {body}
                    </Combobox.List>
                </ScrollArea>
            </div>
        </Combobox.Root>
    );
}

function Message({ icon, text, children }: { icon: ReactNode; text: string; children?: ReactNode }) {
    return (
        <div role="status" className="flex flex-col items-center gap-3 px-6 pt-12 pb-6 text-center text-body text-foreground">
            <span
                aria-hidden="true"
                className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground [&_svg]:size-5"
            >
                {icon}
            </span>
            {text}
            {children}
        </div>
    );
}

/** The first view's shape while the places load (rarely seen: they are fetched on hover). */
function LoadingRows() {
    return (
        <div className="flex flex-col px-3 pt-4">
            <Skeleton className="h-4 w-24 rounded-pill" />
            <div className="flex flex-wrap gap-2 pt-3 pb-6">
                {["w-20", "w-22", "w-24", "w-18", "w-20", "w-20", "w-16", "w-20"].map((width, i) => (
                    <Skeleton key={i} className={cn("h-10 rounded-pill", width)} />
                ))}
            </div>
            {["w-40", "w-32", "w-24", "w-28", "w-22", "w-30"].map((width) => (
                <div key={width} className="flex h-12 items-center">
                    <Skeleton className={cn("h-4 rounded-pill", width)} />
                </div>
            ))}
        </div>
    );
}
