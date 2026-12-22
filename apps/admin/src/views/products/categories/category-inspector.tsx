"use client";

import type { Locale } from "@raayti/shared/i18n";
import { FolderPlus, ListTree, MoreHorizontal, Trash2, Wand2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ChangeEvent, useEffect, useMemo, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { MediaFieldPreview, type MediaFieldValue } from "#/components/media-picker";
import { Button, IconButton } from "#/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { collectSubtreeIds } from "#/components/ui/sortable-tree";
import { Textarea } from "#/components/ui/textarea";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { AdminCategory, LocalizedString } from "#/lib/types";

import { type InspectorVariant, inspectorPanelClassName } from "../_taxonomy-shared/inspector-surface";
import { SlugInput } from "../_taxonomy-shared/slug-input";
import { slugify } from "../_taxonomy-shared/slugify";
import { WorkbenchInspectorIdle } from "../_taxonomy-shared/workbench-list-parts";

import { CategoryIconField } from "./category-icon-field";
import { ParentPicker } from "./parent-picker";

/** Category row as the inspector edits it — kept as an alias so existing imports keep resolving. */
export type AdminCategoryLike = AdminCategory;

interface CategoryInspectorProps {
    rows: AdminCategoryLike[];
    selected: AdminCategoryLike | null;
    draft: AdminCategoryLike | null;
    locale: Locale;
    onDraftChange: (draft: AdminCategoryLike | null) => void;
    onCreateNew: (parentId: number | null) => void;
    onSave: (draft: AdminCategoryLike) => void;
    onDelete: (id: number) => void;
    onClose: () => void;
    /** Outer surface — `card` (default) for the management aside, `plain` inside the detail sheet. */
    variant?: InspectorVariant;
}

/**
 * Right-hand inspector pane (design-system spec §6.4): idle it is one quiet line pointing at the
 * header's "Add category"; it edits the currently-selected category, and is the "create new" form
 * when `draft.id` is negative (we use a sentinel id so the picker can still exclude the
 * row from the parent dropdown even before the server assigns a real one).
 */
export function CategoryInspector({
    rows,
    selected,
    draft,
    locale,
    onDraftChange,
    onCreateNew,
    onSave,
    onDelete,
    onClose,
    variant,
}: CategoryInspectorProps) {
    const t = useTranslations("Categories.inspector");

    if (draft === null) {
        return <WorkbenchInspectorIdle icon={ListTree}>{t("empty.idle")}</WorkbenchInspectorIdle>;
    }

    return (
        <InspectorForm
            t={t}
            rows={rows}
            selected={selected}
            draft={draft}
            locale={locale}
            onDraftChange={onDraftChange}
            onSave={onSave}
            onDelete={onDelete}
            onClose={onClose}
            onCreateNew={onCreateNew}
            variant={variant}
        />
    );
}

interface InspectorFormProps {
    t: ReturnType<typeof useTranslations<"Categories.inspector">>;
    rows: AdminCategoryLike[];
    selected: AdminCategoryLike | null;
    draft: AdminCategoryLike;
    locale: Locale;
    onDraftChange: (draft: AdminCategoryLike) => void;
    onSave: (draft: AdminCategoryLike) => void;
    onDelete: (id: number) => void;
    onClose: () => void;
    onCreateNew: (parentId: number | null) => void;
    variant?: InspectorVariant;
}

function InspectorForm({
    t,
    rows,
    selected,
    draft,
    locale,
    onDraftChange,
    onSave,
    onDelete,
    onClose,
    onCreateNew,
    variant,
}: InspectorFormProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const isNew = draft.id < 0;
    /** A pristine edit has nothing to commit: Save stays disabled (secondary) until a field changes (spec §5.1 (9)). */
    const pristine = !isNew && selected !== null && sameCategoryFields(draft, selected, editingLocale);

    /** Auto-slug as the user types into name until they touch the slug field manually. */
    const [slugTouched, setSlugTouched] = useState(false);
    const reasons = useTranslations("Common.reasons");
    useEffect(() => {
        if (slugTouched) return;
        const next = slugify(draft.name[editingLocale] ?? "");
        if ((draft.slug[editingLocale] ?? "") === next) return;
        onDraftChange({
            ...draft,
            slug: { ...draft.slug, [editingLocale]: next },
        });
    }, [draft, locale, onDraftChange, slugTouched, editingLocale]);

    /** Descendant set of the row being edited — fed to {@link ParentPicker} to prevent cycles. */
    const excludeDescendants = useMemo(() => {
        if (isNew || draft.id < 0) return new Set<number>();
        return collectSubtreeIds(rows, draft.id);
    }, [rows, draft.id, isNew]);

    const updateLocalized = (field: "name" | "slug" | "description", value: string, l: Locale) => {
        const current = (draft[field] ?? { fa: "", en: "" }) as LocalizedString;
        onDraftChange({
            ...draft,
            [field]: { ...current, [l]: value },
        });
    };

    const handleNameChange = (event: ChangeEvent<HTMLInputElement>) => updateLocalized("name", event.target.value, editingLocale);
    const handleSlugChange = (event: ChangeEvent<HTMLInputElement>) => {
        setSlugTouched(true);
        updateLocalized("slug", event.target.value, editingLocale);
    };
    const handleDescriptionChange = (event: ChangeEvent<HTMLTextAreaElement>) =>
        updateLocalized("description", event.target.value, editingLocale);

    const childrenCount = useMemo(
        () => rows.filter((row) => row.parentId === draft.id && draft.id >= 0).length,
        [rows, draft.id],
    );

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                onSave(draft);
            }}
            className={inspectorPanelClassName(variant)}
        >
            <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-border border-b ps-4 pe-2">
                <h2 className="min-w-0 truncate font-semibold text-body text-foreground">
                    {isNew ? t("newTitle") : draft.name[editingLocale] || t("untitledHeader")}
                </h2>
                <div className="flex shrink-0 items-center gap-0.5">
                    {variant === "plain" ? (
                        /**
                         * In the detail sheet "add subcategory" / "create sibling" don't apply (you
                         * opened one term to edit it), so collapse the overflow menu to a direct
                         * delete button — matching the brand / tag inspectors.
                         */
                        !isNew && (
                            <IconButton
                                type="button"
                                size="sm"
                                tone="danger"
                                aria-label={t("menu.delete")}
                                onClick={() => onDelete(draft.id)}
                            >
                                <Trash2 aria-hidden="true" />
                            </IconButton>
                        )
                    ) : (
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={(props) => (
                                    <IconButton {...props} type="button" size="sm" aria-label={t("menu.more")}>
                                        <MoreHorizontal aria-hidden="true" />
                                    </IconButton>
                                )}
                            />
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => onCreateNew(isNew ? null : draft.id)}>
                                    <FolderPlus aria-hidden="true" />
                                    {isNew ? t("menu.createSibling") : t("menu.createChild")}
                                </DropdownMenuItem>
                                {!isNew && (
                                    <DropdownMenuItem onClick={() => onDelete(draft.id)} variant="danger">
                                        <Trash2 aria-hidden="true" />
                                        {t("menu.delete")}
                                    </DropdownMenuItem>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                    <IconButton type="button" size="sm" aria-label={t("close")} onClick={onClose}>
                        <X aria-hidden="true" />
                    </IconButton>
                </div>
            </header>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
                <CoverField
                    value={
                        draft.imageMediaId !== null && draft.imageUrl !== null
                            ? { id: draft.imageMediaId, url: draft.imageUrl }
                            : null
                    }
                    onChange={(next) => onDraftChange({ ...draft, imageMediaId: next?.id ?? null, imageUrl: next?.url ?? null })}
                />

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="cat-name">{t("fields.name.label")}</Label>
                    <Input
                        id="cat-name"
                        value={draft.name[editingLocale] ?? ""}
                        onChange={handleNameChange}
                        placeholder={t("fields.name.placeholder")}
                        autoComplete="off"
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                        <Label htmlFor="cat-slug">{t("fields.slug.label")}</Label>
                        {slugTouched && (
                            <Button
                                type="button"
                                variant="link"
                                size="xs"
                                onClick={() => {
                                    setSlugTouched(false);
                                    updateLocalized("slug", slugify(draft.name[editingLocale] ?? ""), editingLocale);
                                }}
                            >
                                <Wand2 aria-hidden="true" />
                                {t("fields.slug.regenerate")}
                            </Button>
                        )}
                    </div>
                    <SlugInput
                        id="cat-slug"
                        value={draft.slug[editingLocale] ?? ""}
                        onChange={handleSlugChange}
                        placeholder={t("fields.slug.placeholder")}
                    />
                    <p className="text-muted-foreground text-meta">{t("fields.slug.hint")}</p>
                </div>

                <CategoryIconField
                    value={draft.icon ?? null}
                    categoryName={draft.name[editingLocale] ?? ""}
                    onChange={(icon) => onDraftChange({ ...draft, icon })}
                />

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="cat-parent">{t("fields.parent.label")}</Label>
                    <ParentPicker
                        rows={rows}
                        excludeId={isNew ? null : draft.id}
                        excludeDescendants={excludeDescendants}
                        value={draft.parentId}
                        onChange={(parentId) => onDraftChange({ ...draft, parentId })}
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="cat-description">{t("fields.description.label")}</Label>
                    <Textarea
                        id="cat-description"
                        value={draft.description?.[editingLocale] ?? ""}
                        onChange={handleDescriptionChange}
                        placeholder={t("fields.description.placeholder")}
                        rows={3}
                    />
                </div>

                {!isNew && (
                    <dl className="grid grid-cols-3 gap-3 rounded-md bg-inset p-3">
                        <Stat
                            label={t("stats.products")}
                            value={formatNumber(draft.productCount, locale)}
                            href={
                                draft.productCount > 0
                                    ? routes.products.list.generate(undefined, { extras: { category: draft.id } })
                                    : undefined
                            }
                        />
                        <Stat label={t("stats.children")} value={formatNumber(childrenCount, locale)} />
                        <Stat label={t("stats.depth")} value={formatNumber(depthOf(rows, draft.id), locale)} />
                    </dl>
                )}
            </div>

            <footer className="flex shrink-0 items-center justify-end gap-2 border-border border-t px-4 py-3">
                <Button type="button" variant="ghost" onClick={onClose}>
                    {t("buttons.cancel")}
                </Button>
                <Button
                    variant="primary"
                    type="submit"
                    disabledReason={
                        draft.name[editingLocale]?.trim().length === 0
                            ? reasons("nameRequired")
                            : pristine
                              ? reasons("nothingChanged")
                              : undefined
                    }
                >
                    {isNew ? t("buttons.create") : t("buttons.save")}
                </Button>
            </footer>
        </form>
    );
}

interface CoverFieldProps {
    value: MediaFieldValue | null;
    onChange: (next: MediaFieldValue | null) => void;
}

/** Thin wrapper that maps the category-specific label onto the shared media field. */
function CoverField({ value, onChange }: CoverFieldProps) {
    const t = useTranslations("Categories.inspector.cover");
    return <MediaFieldPreview label={t("label")} value={value} onChange={onChange} />;
}

interface StatProps {
    label: string;
    value: string;
    /** A list the figure opens (the term's products), so the count is a way in, not a dead end. */
    href?: string;
}

function Stat({ label, value, href }: StatProps) {
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="text-meta text-muted-foreground">{label}</dt>
            <dd className="font-medium text-foreground text-ui tabular-nums">
                {href === undefined ? (
                    value
                ) : (
                    <Link href={href as never} prefetch={false} className="text-link underline-offset-4 hover:underline">
                        {value}
                    </Link>
                )}
            </dd>
        </div>
    );
}

/** True when the draft's editable fields in `locale` (parent, cover, icon included) still equal the saved row's. */
function sameCategoryFields(draft: AdminCategoryLike, saved: AdminCategoryLike, locale: Locale): boolean {
    return (
        (draft.name[locale] ?? "") === (saved.name[locale] ?? "") &&
        (draft.slug[locale] ?? "") === (saved.slug[locale] ?? "") &&
        (draft.description?.[locale] ?? "") === (saved.description?.[locale] ?? "") &&
        draft.parentId === saved.parentId &&
        draft.imageMediaId === saved.imageMediaId &&
        (draft.icon ?? null) === (saved.icon ?? null)
    );
}

/** Depth (0 = top level) of `id` inside the flat rows. Used by the inspector stats block. */
function depthOf(rows: AdminCategoryLike[], id: number): number {
    let depth = 0;
    let current = rows.find((row) => row.id === id);
    while (current?.parentId !== null && current !== undefined) {
        depth += 1;
        const parentId = current.parentId;
        current = rows.find((row) => row.id === parentId);
        if (depth > 64) break;
    }
    return depth;
}
