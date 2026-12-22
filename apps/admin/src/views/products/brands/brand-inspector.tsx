"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { MediaFieldPreview, type MediaFieldValue } from "#/components/media-picker";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Textarea } from "#/components/ui/textarea";
import { Ribbon, Trash2, Wand2, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { AdminBrand, LocalizedString } from "#/lib/types";

import { type InspectorVariant, inspectorPanelClassName } from "../_taxonomy-shared/inspector-surface";
import { SlugInput } from "../_taxonomy-shared/slug-input";
import { slugify } from "../_taxonomy-shared/slugify";
import { WorkbenchInspectorIdle } from "../_taxonomy-shared/workbench-list-parts";

/**
 * Brand shape the inspector edits. `description` is local-only today (mirrors how the tags +
 * categories inspectors treat it) — the API schema accepts `translations[].description` on
 * write, but the listing doesn't echo it back, so the draft carries it and we ship it on save
 * without merging it into the row afterwards.
 */
export interface AdminBrandDraft extends AdminBrand {
    description?: LocalizedString;
}

interface BrandInspectorProps {
    draft: AdminBrandDraft | null;
    selected: AdminBrandDraft | null;
    locale: Locale;
    submitting: boolean;
    onDraftChange: (draft: AdminBrandDraft) => void;
    onSave: (draft: AdminBrandDraft) => void;
    onDelete: (id: number) => void;
    onClose: () => void;
    /** Outer surface — `card` (default) for the management aside, `plain` inside the detail sheet. */
    variant?: InspectorVariant;
}

/**
 * The workbench inspector (design-system spec §6.4, shaped like the tag inspector). Idle it is one
 * quiet line pointing at the header's "Add brand" (the view's primary); creating or editing, its
 * commit is the view's primary and the header action demotes to an outline (§5.1 (4)).
 */
export function BrandInspector({
    draft,
    selected,
    locale,
    submitting,
    onDraftChange,
    onSave,
    onDelete,
    onClose,
    variant,
}: BrandInspectorProps) {
    const t = useTranslations("Brands.inspector");

    if (draft === null) {
        return <WorkbenchInspectorIdle icon={Ribbon}>{t("empty.idle")}</WorkbenchInspectorIdle>;
    }

    /**
     * `key={draft.id}` remounts the form whenever the inspector swaps to a different row, so
     * `slugTouched` and any other inner state resets cleanly instead of leaking across rows.
     */
    return (
        <InspectorForm
            key={draft.id}
            t={t}
            draft={draft}
            selected={selected}
            locale={locale}
            submitting={submitting}
            onDraftChange={onDraftChange}
            onSave={onSave}
            onDelete={onDelete}
            onClose={onClose}
            variant={variant}
        />
    );
}

interface InspectorFormProps {
    t: ReturnType<typeof useTranslations<"Brands.inspector">>;
    draft: AdminBrandDraft;
    selected: AdminBrandDraft | null;
    locale: Locale;
    submitting: boolean;
    onDraftChange: (draft: AdminBrandDraft) => void;
    onSave: (draft: AdminBrandDraft) => void;
    onDelete: (id: number) => void;
    onClose: () => void;
    variant?: InspectorVariant;
}

function InspectorForm({
    t,
    draft,
    selected,
    locale,
    submitting,
    onDraftChange,
    onSave,
    onDelete,
    onClose,
    variant,
}: InspectorFormProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const reasons = useTranslations("Common.reasons");
    const [slugTouched, setSlugTouched] = useState(false);
    const isNew = draft.id < 0;
    /** A pristine edit has nothing to commit: its Save is disabled, so it reads as secondary until a field changes (spec §5.1 (9)). */
    const pristine = !isNew && selected !== null && sameBrandFields(draft, selected, editingLocale);

    /**
     * Auto-derive the slug from the name on create only, until the user touches the slug field.
     * Existing rows keep their stored slug — re-deriving it would silently rewrite a live URL
     * the moment the row is opened. The parent remounts this form on row change via
     * `key={draft.id}`, so the touched flag starts fresh for every selection.
     */
    useEffect(() => {
        if (!isNew || slugTouched) return;
        const next = slugify(draft.name[editingLocale] ?? "");
        if ((draft.slug[editingLocale] ?? "") === next) return;
        onDraftChange({ ...draft, slug: { ...draft.slug, [editingLocale]: next } });
    }, [draft, isNew, locale, onDraftChange, slugTouched, editingLocale]);

    const updateLocalized = (field: "name" | "slug" | "description", value: string, l: Locale) => {
        const current = (draft[field] ?? { fa: "", en: "" }) as LocalizedString;
        onDraftChange({ ...draft, [field]: { ...current, [l]: value } });
    };

    const handleNameChange = (event: ChangeEvent<HTMLInputElement>) => updateLocalized("name", event.target.value, editingLocale);
    const handleSlugChange = (event: ChangeEvent<HTMLInputElement>) => {
        setSlugTouched(true);
        updateLocalized("slug", event.target.value, editingLocale);
    };
    const handleDescriptionChange = (event: ChangeEvent<HTMLTextAreaElement>) =>
        updateLocalized("description", event.target.value, editingLocale);

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (submitting) return;
        if (draft.name[editingLocale]?.trim().length === 0) return;
        onSave(draft);
    };

    return (
        <form onSubmit={handleSubmit} className={inspectorPanelClassName(variant)}>
            <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-border border-b ps-4 pe-2">
                <h2 className="min-w-0 truncate font-semibold text-body text-foreground">
                    {isNew ? t("newTitle") : draft.name[editingLocale] || t("untitledHeader")}
                </h2>
                <div className="flex shrink-0 items-center gap-0.5">
                    {!isNew && (
                        <IconButton
                            type="button"
                            size="sm"
                            tone="danger"
                            aria-label={t("deleteAria")}
                            onClick={() => onDelete(draft.id)}
                        >
                            <Trash2 aria-hidden="true" />
                        </IconButton>
                    )}
                    <IconButton type="button" size="sm" aria-label={t("close")} onClick={onClose}>
                        <X aria-hidden="true" />
                    </IconButton>
                </div>
            </header>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
                <LogoField
                    value={
                        draft.imageMediaId !== null && draft.logoUrl !== null
                            ? { id: draft.imageMediaId, url: draft.logoUrl }
                            : null
                    }
                    onChange={(next) => onDraftChange({ ...draft, imageMediaId: next?.id ?? null, logoUrl: next?.url ?? null })}
                />

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="brand-name">{t("fields.name.label")}</Label>
                    <Input
                        id="brand-name"
                        value={draft.name[editingLocale] ?? ""}
                        onChange={handleNameChange}
                        placeholder={t("fields.name.placeholder")}
                        autoComplete="off"
                        autoFocus={isNew}
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                        <Label htmlFor="brand-slug">{t("fields.slug.label")}</Label>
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
                        id="brand-slug"
                        value={draft.slug[editingLocale] ?? ""}
                        onChange={handleSlugChange}
                        placeholder={t("fields.slug.placeholder")}
                    />
                    <p className="text-muted-foreground text-meta">{t("fields.slug.hint")}</p>
                </div>

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="brand-description">{t("fields.description.label")}</Label>
                    <Textarea
                        id="brand-description"
                        value={draft.description?.[editingLocale] ?? ""}
                        onChange={handleDescriptionChange}
                        placeholder={t("fields.description.placeholder")}
                        rows={3}
                    />
                </div>

                {!isNew && (
                    <dl className="grid grid-cols-2 gap-3 rounded-md bg-inset p-3">
                        <Stat
                            label={t("stats.products")}
                            value={formatNumber(draft.productCount, locale)}
                            href={
                                draft.productCount > 0
                                    ? routes.products.list.generate(undefined, { extras: { brand: draft.id } })
                                    : undefined
                            }
                        />
                        <Stat label={t("stats.id")} value={`#${formatNumber(draft.id, locale)}`} />
                    </dl>
                )}
            </div>

            <footer className="flex shrink-0 items-center justify-end gap-2 border-border border-t px-4 py-3">
                <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
                    {t("buttons.cancel")}
                </Button>
                <Button
                    variant="primary"
                    type="submit"
                    isLoading={submitting}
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

interface LogoFieldProps {
    value: MediaFieldValue | null;
    onChange: (next: MediaFieldValue | null) => void;
}

/** Thin wrapper that maps the inspector's brand-specific label onto the shared media field. */
function LogoField({ value, onChange }: LogoFieldProps) {
    const t = useTranslations("Brands.inspector.fields.logo");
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

/** True when the draft's editable fields in `locale` (and the logo) still equal the saved row's. */
function sameBrandFields(draft: AdminBrandDraft, saved: AdminBrandDraft, locale: Locale): boolean {
    return (
        (draft.name[locale] ?? "") === (saved.name[locale] ?? "") &&
        (draft.slug[locale] ?? "") === (saved.slug[locale] ?? "") &&
        (draft.description?.[locale] ?? "") === (saved.description?.[locale] ?? "") &&
        draft.imageMediaId === saved.imageMediaId
    );
}
