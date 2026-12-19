"use client";

import { MAX_RELATED_POSTS } from "@raayti/composer/post";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useRef } from "react";

import { type ContentLocale, readLocalized, useEditingLocale } from "#/components/localized";
import { IconButton } from "#/components/ui/button";
import { Combobox, type ComboboxOption } from "#/components/ui/combobox";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { SortableHandle, SortableItem, SortableList } from "#/components/ui/sortable-list";
import { FileText, Plus, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type AdminPostRelated, type AdminPostSummary, useRelatedPostSearch } from "#/lib/queries/posts";
import { cn } from "#/lib/utils";

import { SubLabel } from "../inspector-section";

type Title = AdminPostRelated["title"];

/** A post's title in the editing language, the Persian one when it has none. */
function titleIn(title: Title, locale: ContentLocale): string {
    const text = readLocalized({ fa: title.fa, en: title.en ?? "" }, locale).trim();
    return text === "" ? title.fa : text;
}

/** A search row as the picker keeps it once chosen. */
export function relatedFromSummary(post: AdminPostSummary): AdminPostRelated {
    return { id: post.id, title: post.title, slug: post.slug, cover_url: post.cover_url, display_status: post.display_status };
}

/**
 * What the picker may offer from a search: never the post itself, a post already picked or one in
 * the trash (the storefront could never show it).
 */
export function relatedCandidates(
    rows: readonly AdminPostSummary[],
    selfId: number,
    picked: readonly number[],
): AdminPostSummary[] {
    return rows.filter((row) => row.id !== selfId && !picked.includes(row.id) && row.display_status !== "trashed");
}

function Thumb({ url }: { url: string | null }) {
    if (url) {
        return (
            // oxlint-disable-next-line nextjs/no-img-element -- a 24px cover thumbnail from the shop's own storage
            <img src={url} alt="" loading="lazy" className="size-6 shrink-0 rounded-sm bg-inset object-cover" />
        );
    }
    return (
        <span className="grid size-6 shrink-0 place-items-center rounded-sm bg-inset text-muted-foreground">
            <FileText className="size-3.5" aria-hidden="true" />
        </span>
    );
}

interface RelatedPostsFieldProps {
    /** The post being edited (never offered as its own related post). */
    postId: number;
    value: readonly AdminPostRelated[];
    onChange: (next: AdminPostRelated[]) => void;
    disabled?: boolean;
}

/**
 * «نوشته‌های مرتبط» (feature F10): up to three posts the editor picks to show under this one, in
 * drag-and-drop order; the storefront shows the live ones first and fills the rest automatically,
 * so an empty list reads «خودکار». A post that is not live keeps its status beside its title.
 */
export function RelatedPostsField({ postId, value, onChange, disabled = false }: RelatedPostsFieldProps) {
    const t = useTranslations("PostEditor.related");
    const tStatus = useTranslations("Posts.status");
    const locale = useLocale() as Locale;
    const { editingLocale } = useEditingLocale();
    const search = useRelatedPostSearch();
    const seen = useRef(new Map<number, AdminPostSummary>());
    const pickedIds = useMemo(() => value.map((post) => post.id), [value]);
    const full = value.length >= MAX_RELATED_POSTS;

    const onSearch = useCallback(
        async (query: string): Promise<ComboboxOption[]> => {
            const rows = relatedCandidates(await search(query), postId, pickedIds);
            for (const row of rows) seen.current.set(row.id, row);
            return rows.map((row) => ({
                id: row.id,
                label: titleIn(row.title, editingLocale),
                sublabel: row.display_status === "published" ? undefined : tStatus(row.display_status),
                imageUrl: row.cover_url,
            }));
        },
        [search, postId, pickedIds, editingLocale, tStatus],
    );

    const add = (id: number | string | null) => {
        if (id === null) return;
        const row = seen.current.get(Number(id));
        if (row === undefined || pickedIds.includes(row.id) || full) return;
        onChange([...value, relatedFromSummary(row)]);
    };
    const remove = (id: number) => onChange(value.filter((post) => post.id !== id));
    const reorder = (ids: Array<string | number>) => {
        const byId = new Map(value.map((post) => [post.id, post]));
        onChange(ids.map((id) => byId.get(Number(id))).filter((post): post is AdminPostRelated => post !== undefined));
    };

    const row = (post: AdminPostRelated) => (
        <>
            <Thumb url={post.cover_url} />
            <span className="min-w-0 flex-1 truncate text-foreground text-ui">
                <bdi>{titleIn(post.title, editingLocale)}</bdi>
            </span>
            {post.display_status === "published" ? null : (
                <span className="shrink-0 text-meta text-muted-foreground">{tStatus(post.display_status)}</span>
            )}
        </>
    );

    return (
        <div className="flex min-w-0 flex-col gap-2" data-field="relatedPosts" data-testid="post-related">
            <div className="flex items-center gap-1">
                <SubLabel>{t("title")}</SubLabel>
                <HelperTooltip>{t("hint")}</HelperTooltip>
                {value.length === 0 ? null : (
                    <span className="ms-auto text-meta text-muted-foreground tabular-nums">
                        {t("count", { count: formatNumber(value.length, locale), max: formatNumber(MAX_RELATED_POSTS, locale) })}
                    </span>
                )}
            </div>
            {value.length === 0 ? null : (
                <SortableList
                    id={`post-related-${postId}`}
                    items={[...value]}
                    getId={(post) => post.id}
                    getLabel={(post) => titleIn(post.title, editingLocale)}
                    onReorder={reorder}
                    disabled={disabled}
                    renderOverlay={(post) => (
                        <div className="flex h-9 items-center gap-2 rounded-md bg-background px-2">{row(post)}</div>
                    )}
                >
                    <ul aria-label={t("title")} className="-mx-1 flex flex-col">
                        {value.map((post) => (
                            <SortableItem
                                key={post.id}
                                id={post.id}
                                className="group/related flex h-9 items-center gap-1.5 rounded-md ps-0 pe-1 hover:bg-inset"
                            >
                                {(handle) => (
                                    <>
                                        <SortableHandle {...handle} />
                                        {row(post)}
                                        {disabled ? null : (
                                            <IconButton
                                                type="button"
                                                size="xs"
                                                variant="ghost"
                                                aria-label={t("remove", { title: titleIn(post.title, editingLocale) })}
                                                onClick={() => remove(post.id)}
                                                className="opacity-0 transition-opacity duration-150 group-focus-within/related:opacity-100 group-hover/related:opacity-100 motion-reduce:transition-none"
                                                data-testid={`post-related-remove-${post.id}`}
                                            >
                                                <X aria-hidden="true" />
                                            </IconButton>
                                        )}
                                    </>
                                )}
                            </SortableItem>
                        ))}
                    </ul>
                </SortableList>
            )}
            {disabled || full ? null : (
                <Combobox
                    value={null}
                    onValueChange={add}
                    onSearch={onSearch}
                    labels={{ placeholder: t("add"), search: t("search"), empty: t("empty") }}
                    renderTriggerButton={(props) => (
                        <button
                            {...props}
                            type="button"
                            data-testid="post-related-add"
                            className={cn(
                                "flex h-6 items-center gap-1 self-start rounded-md border border-border-strong border-dashed px-2 text-meta text-muted-foreground outline-none",
                                "transition-colors duration-150 hover:border-solid hover:bg-accent hover:text-foreground hover:duration-0 data-[popup-open]:border-solid data-[popup-open]:bg-accent motion-reduce:transition-none",
                                "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                            )}
                        >
                            <Plus className="size-3" aria-hidden="true" />
                            {t("add")}
                        </button>
                    )}
                />
            )}
        </div>
    );
}
