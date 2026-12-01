"use client";

import { pageView } from "@calibra/composer";
import type { SectionDefinition } from "@calibra/composer";
import { ArrowLeft, Ban, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { restoreFocusTo } from "../a11y/focus";
import { useLabel, useReasonText } from "../a11y/labels";
import { type InsertionPoint, useEditorUi } from "../panels/editor-ui";
import { useMediaQuery } from "../panels/use-media-query";
import { useEditor, useEditorStore } from "../state/context";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn, Collapsible, FOCUS_RING, ScrollArea, Sheet } from "../ui";

import { type GalleryEntry, filterGallery, galleryFor, splitGallery } from "./catalog";
import { SectionThumbnail } from "./thumbnail";

/**
 * "Add a section": the curated gallery for one insertion point, as a side panel. On a wide editor
 * it takes the editor's single sidebar (`GalleryPanel`, back arrow → outline), so the canvas stays
 * in view with the insertion marker drawn where the section will land; on a phone-sized editor it
 * is a bottom sheet with the same list (`GallerySheet`).
 *
 * The list (`GalleryList`): a pinned search field, then what can go here grouped by purpose (sticky
 * group headings, one compact row each: thumbnail, name, one line of what it does) in the template
 * scroll area, and the types that cannot go here in a collapsed "Not available here" group at the
 * end, each with its reason. Keyboard: `↑/↓` walk the rows (from the search field too), `Enter`
 * inserts (in the search field: the first match), `Esc` goes back. Inserting selects the new
 * section and opens its settings in the same place.
 */
export function GalleryPanel() {
    const t = useTranslations("composer.editor.gallery");
    const ui = useEditorUi();
    const point = ui.gallery.payload;
    const back = useBack(point);
    if (!point) return null;
    return (
        <section
            aria-label={t("title")}
            aria-describedby="composer-gallery-where"
            data-testid="composer-gallery-panel"
            className="cmp-dock flex min-h-0 flex-1 flex-col"
        >
            <div className="flex h-12 shrink-0 items-center gap-2 border-b border-divider ps-1.5 pe-3">
                <button
                    type="button"
                    aria-label={t("back")}
                    title={t("back")}
                    onClick={back}
                    className={cn("grid size-8 shrink-0 place-items-center rounded-full hover:bg-muted", FOCUS_RING)}
                    data-testid="composer-gallery-back"
                >
                    <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                </button>
                <span className="grid size-7 shrink-0 place-items-center rounded-control bg-accent-soft text-accent-ink">
                    <Plus aria-hidden="true" className="size-4" />
                </span>
                <h2 className="min-w-0 flex-1 truncate text-body font-bold">{t("title")}</h2>
            </div>
            <p id="composer-gallery-where" className="sr-only">
                {t("where")}
            </p>
            <GalleryList key={ui.gallery.session} point={point} onBack={back} focusSearch />
            <p className="shrink-0 border-t border-divider px-3 py-2 text-caption text-muted-foreground" aria-hidden="true">
                {t("keys")}
            </p>
        </section>
    );
}

/** The phone-sized editor's gallery: a bottom sheet with the same list. */
export function GallerySheet() {
    const t = useTranslations("composer.editor.gallery");
    const ui = useEditorUi();
    const wide = useMediaQuery("(min-width: 48rem)");
    const point = ui.gallery.payload;
    const back = useBack(point);
    if (wide || point === null) return null;
    return (
        <Sheet
            {...ui.gallery.props}
            title={t("title")}
            description={t("where")}
            detent="half"
            bodyClassName="flex flex-col overflow-hidden p-0"
        >
            <GalleryList key={ui.gallery.session} point={point} onBack={back} />
        </Sheet>
    );
}

/**
 * Closing without inserting: back to the outline, with focus on the section next to the slot (the
 * control that opened the gallery may be gone).
 */
function useBack(point: InsertionPoint | null): () => void {
    const ui = useEditorUi();
    const store = useEditorStore();
    const neighbour = useRef<string | null>(null);
    useEffect(() => {
        if (!point) return;
        const state = store.getState();
        const list = pageView(state.doc, state.page)?.zones[point.zone] ?? [];
        neighbour.current = (list[point.index] ?? list[point.index - 1])?.id ?? null;
    }, [point, store]);
    return () => {
        ui.closeGallery();
        restoreFocusTo(neighbour.current, { force: true });
    };
}

const ITEM = '[data-testid="composer-gallery-item"]';

function GalleryList({
    point,
    onBack,
    focusSearch = false,
}: {
    point: InsertionPoint;
    onBack: () => void;
    /** Focus the search field on open (wide editor; a phone keeps its keyboard down). */
    focusSearch?: boolean;
}) {
    const t = useTranslations("composer.editor.gallery");
    const label = useLabel();
    const reasonText = useReasonText();
    const commands = useSectionCommands();
    const ui = useEditorUi();
    const wide = useMediaQuery("(min-width: 48rem)");
    const doc = useEditor((s) => s.doc);
    const manifest = useEditor((s) => s.manifest);
    const page = useEditor((s) => s.page);
    const [query, setQuery] = useState("");
    const rootRef = useRef<HTMLDivElement | null>(null);

    const groups = useMemo(() => galleryFor(doc, manifest, page, point.zone, point.index), [doc, manifest, page, point]);
    const text = (definition: SectionDefinition) => `${label(definition.label)} ${label(definition.description)}`;
    const { available, unavailable } = splitGallery(filterGallery(groups, query, text));

    const add = (definition: SectionDefinition) => {
        const added = commands.insert(point.zone, point.index, definition.type);
        if (!added) return;
        /** The new section's settings take the same place; on a wide editor focus goes to what it asks for first. */
        const first = definition.settings.find((field) => field.required) ?? null;
        ui.openSettings({ kind: "section", id: added, ...(wide && first ? { focusField: first.key } : {}) });
    };

    const firstMatch = available[0]?.entries[0] ?? null;

    /** On the search field and every row: `↑/↓` walk, `Esc` goes back (the global map leaves the gallery's keys alone). */
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter" && event.currentTarget instanceof HTMLInputElement) {
            if (!firstMatch) return;
            event.preventDefault();
            add(firstMatch.definition);
            return;
        }
        if (event.key === "Escape") {
            event.stopPropagation();
            event.preventDefault();
            onBack();
            return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const items = [...(rootRef.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])];
        const search = rootRef.current?.querySelector<HTMLElement>("input[type=search]") ?? null;
        const index = items.indexOf(document.activeElement as HTMLElement);
        let target: HTMLElement | null;
        if (event.key === "ArrowDown") target = index < 0 ? (items[0] ?? null) : (items[index + 1] ?? null);
        else target = index <= 0 ? search : (items[index - 1] ?? null);
        if (!target) return;
        event.preventDefault();
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "nearest" });
    };

    return (
        <div
            ref={rootRef}
            className="flex min-h-0 flex-1 flex-col"
            data-testid="composer-gallery"
            data-zone={point.zone}
            data-index={point.index}
        >
            {groups.length > 0 ? (
                <div className="shrink-0 border-b border-divider p-3">
                    <label className="relative block">
                        <span className="sr-only">{t("search")}</span>
                        <Search
                            aria-hidden="true"
                            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                        <input
                            type="search"
                            inputMode="search"
                            enterKeyHint="go"
                            autoComplete="off"
                            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the gallery opens to be searched; focus lands where the merchant types
                            autoFocus={focusSearch}
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            onKeyDown={onKeyDown}
                            placeholder={t("searchPlaceholder")}
                            className="h-10 w-full rounded-control border border-border bg-field ps-9 pe-3 text-field text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                            data-testid="composer-gallery-search"
                        />
                    </label>
                </div>
            ) : null}
            <ScrollArea className="min-h-0 flex-1" label={t("title")} focusable={false}>
                <div className="flex flex-col pb-3">
                    {groups.length === 0 ? (
                        <p className="px-4 py-8 text-center text-body-sm text-muted-foreground">{t("none")}</p>
                    ) : null}
                    {groups.length > 0 && available.length === 0 && unavailable.length === 0 ? (
                        <p className="px-4 py-8 text-center text-body-sm text-muted-foreground">{t("empty")}</p>
                    ) : null}
                    {available.map((group) => (
                        <section key={group.group} aria-labelledby={`gallery-${group.group}`} className="flex flex-col">
                            <h3
                                id={`gallery-${group.group}`}
                                className="sticky top-0 z-10 bg-surface/95 px-4 pt-3 pb-1.5 text-caption font-bold text-muted-foreground backdrop-blur-sm"
                            >
                                {t(`groups.${group.group}`)}
                            </h3>
                            <ul className="flex flex-col gap-0.5 px-1.5">
                                {group.entries.map(({ definition }) => (
                                    <li key={definition.type}>
                                        <button
                                            type="button"
                                            onClick={() => add(definition)}
                                            onKeyDown={onKeyDown}
                                            data-testid="composer-gallery-item"
                                            data-type={definition.type}
                                            aria-describedby={`gallery-desc-${definition.type}`}
                                            className={cn(
                                                "group/item flex w-full scroll-my-12 items-center gap-3 rounded-control px-1.5 py-1.5 text-start pressable-row hover:bg-muted focus-visible:bg-accent-soft/60",
                                                FOCUS_RING,
                                            )}
                                        >
                                            <SectionThumbnail
                                                group={definition.group}
                                                icon={definition.icon}
                                                className="w-14 shrink-0"
                                            />
                                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                                <span className="truncate text-body-sm font-bold text-foreground">
                                                    {label(definition.label)}
                                                </span>
                                                <span
                                                    id={`gallery-desc-${definition.type}`}
                                                    className="truncate text-caption text-muted-foreground"
                                                >
                                                    {label(definition.description)}
                                                </span>
                                            </span>
                                            <Plus
                                                aria-hidden="true"
                                                className="size-4 shrink-0 text-accent-ink opacity-0 transition-opacity group-hover/item:opacity-100 group-focus-visible/item:opacity-100"
                                            />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                    {unavailable.length > 0 ? <NotHere entries={unavailable} label={label} reasonText={reasonText} /> : null}
                </div>
            </ScrollArea>
        </div>
    );
}

/** The types that cannot go here, collapsed at the end, each with why ("only once per page"). */
function NotHere({
    entries,
    label,
    reasonText,
}: {
    entries: GalleryEntry[];
    label: ReturnType<typeof useLabel>;
    reasonText: ReturnType<typeof useReasonText>;
}) {
    const t = useTranslations("composer.editor.gallery");
    return (
        <div className="mx-1.5 mt-3 border-t border-divider px-1.5 pt-1" data-testid="composer-gallery-unavailable">
            <Collapsible
                icon={<Ban aria-hidden="true" className="size-4 text-muted-foreground" />}
                label={
                    <span className="flex items-center gap-2 text-body-sm">
                        {t("notHere")}
                        <span className="text-caption font-normal text-muted-foreground">
                            {t("notHereCount", { count: entries.length })}
                        </span>
                    </span>
                }
            >
                <ul className="flex flex-col gap-2">
                    {entries.map(({ definition, reason }) => (
                        <li
                            key={definition.type}
                            className="flex items-center gap-3"
                            data-testid="composer-gallery-unavailable-item"
                            data-type={definition.type}
                        >
                            <SectionThumbnail
                                group={definition.group}
                                icon={definition.icon}
                                className="w-10 shrink-0 opacity-50"
                            />
                            <span className="flex min-w-0 flex-1 flex-col">
                                <span className="truncate text-body-sm text-foreground">{label(definition.label)}</span>
                                <span className="text-caption text-muted-foreground">{reason ? reasonText(reason) : null}</span>
                            </span>
                        </li>
                    ))}
                </ul>
            </Collapsible>
        </div>
    );
}
