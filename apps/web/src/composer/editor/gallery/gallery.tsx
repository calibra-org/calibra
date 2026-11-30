"use client";

import type { SectionDefinition } from "@calibra/composer";
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { useLabel, useReasonText } from "../a11y/labels";
import { type InsertionPoint, useEditorUi } from "../panels/editor-ui";
import { useEditor } from "../state/context";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn, FOCUS_RING, Sheet } from "../ui";

import { filterGallery, galleryFor } from "./catalog";
import { SectionThumbnail } from "./thumbnail";

/**
 * "Add a section": the curated gallery for one insertion point. Grouped by purpose, searchable,
 * each card a wireframe thumbnail + name + one line of what it does. Types that cannot go here
 * stay listed, greyed, with the reason. A bottom sheet on phones, a centred dialog on desktop.
 */
export function Gallery() {
    const t = useTranslations("composer.editor.gallery");
    const { gallery } = useEditorUi();
    if (gallery.payload === null) return null;
    return (
        <Sheet {...gallery.props} title={t("title")} description={t("description")} size="lg" detent="full" scrollArea>
            <GalleryBody key={gallery.session} point={gallery.payload} onDone={gallery.close} />
        </Sheet>
    );
}

function GalleryBody({ point, onDone }: { point: InsertionPoint; onDone: () => void }) {
    const t = useTranslations("composer.editor.gallery");
    const label = useLabel();
    const reasonText = useReasonText();
    const commands = useSectionCommands();
    const doc = useEditor((s) => s.doc);
    const manifest = useEditor((s) => s.manifest);
    const page = useEditor((s) => s.page);
    const [query, setQuery] = useState("");

    const groups = useMemo(() => galleryFor(doc, manifest, page, point.zone, point.index), [doc, manifest, page, point]);
    const text = (definition: SectionDefinition) => `${label(definition.label)} ${label(definition.description)}`;
    const shown = filterGallery(groups, query, text);

    const add = (definition: SectionDefinition) => {
        if (commands.insert(point.zone, point.index, definition.type)) onDone();
    };

    return (
        <div className="flex flex-col gap-4 pb-4" data-testid="composer-gallery">
            {groups.length > 0 ? (
                <label className="relative block">
                    <span className="sr-only">{t("search")}</span>
                    <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <input
                        type="search"
                        inputMode="search"
                        enterKeyHint="search"
                        autoComplete="off"
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the gallery opens to be searched; focus lands where the merchant types
                        autoFocus
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t("searchPlaceholder")}
                        className="h-11 w-full rounded-control border border-border bg-field ps-9 pe-3 text-field text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                    />
                </label>
            ) : null}
            {groups.length === 0 ? <p className="py-8 text-center text-body text-muted-foreground">{t("none")}</p> : null}
            {groups.length > 0 && shown.length === 0 ? (
                <p className="py-8 text-center text-body text-muted-foreground">{t("empty")}</p>
            ) : null}
            {shown.map((group) => (
                <section key={group.group} aria-labelledby={`gallery-${group.group}`} className="flex flex-col gap-2">
                    <h3 id={`gallery-${group.group}`} className="text-body-sm font-bold text-muted-foreground">
                        {t(`groups.${group.group}`)}
                    </h3>
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {group.entries.map(({ definition, reason }) => {
                            const blocked = reason !== null;
                            return (
                                <li key={definition.type}>
                                    <button
                                        type="button"
                                        disabled={blocked}
                                        onClick={() => add(definition)}
                                        data-testid="composer-gallery-item"
                                        data-type={definition.type}
                                        aria-describedby={`gallery-desc-${definition.type}`}
                                        className={cn(
                                            "flex w-full items-stretch gap-3 rounded-tile border border-border bg-surface p-2 text-start transition-[border-color,box-shadow,scale] duration-150",
                                            blocked
                                                ? "cursor-not-allowed opacity-60"
                                                : "pressable-card hover:border-accent hover:shadow-card-hover",
                                            FOCUS_RING,
                                        )}
                                    >
                                        <SectionThumbnail
                                            group={definition.group}
                                            icon={definition.icon}
                                            className="w-24 shrink-0"
                                        />
                                        <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 py-0.5">
                                            <span className="truncate text-body font-bold text-foreground">
                                                {label(definition.label)}
                                            </span>
                                            <span
                                                id={`gallery-desc-${definition.type}`}
                                                className="line-clamp-2 text-body-sm text-muted-foreground"
                                            >
                                                {blocked ? reasonText(reason) : label(definition.description)}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
        </div>
    );
}
