"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Controller, type FieldPath, useForm, type UseFormReturn, useWatch } from "react-hook-form";

import { BrandPicker } from "#/components/business/brand-picker";
import { CategoryPicker } from "#/components/business/category-picker";
import { MoneyInput } from "#/components/business/money-input";
import { ProductPicker } from "#/components/business/product-picker";
import { MediaFieldPreview } from "#/components/media-picker/media-field-preview";
import { Field, FieldGrid, fieldDescribedBy } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { RecordSaveButton, useRecordForm } from "#/components/record/record-form";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { IconButton } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { Input } from "#/components/ui/input";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { SortableHandle, SortableItem, SortableList } from "#/components/ui/sortable-list";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Copy, ExternalLink, Package, Trash2, X } from "#/icons";
import { useMoney } from "#/lib/currency/provider";
import { formatDate, formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { apiGet, proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type AdminCollection,
    type CollectionRules,
    useCollection,
    useCollectionPreview,
    useDeleteCollection,
    useSaveCollection,
} from "#/lib/queries/marketing";
import { useShopInfo } from "#/lib/shop/shop-info-context";

import {
    COLLECTION_FIELD_ORDER,
    COLLECTION_SLUG,
    type CollectionFormValues,
    type CollectionType,
    collectionBody,
    collectionItemCount,
    collectionToForm,
    EMPTY_COLLECTION_FORM,
    type PickedItem,
    sameCollectionBody,
    slugifyCollection,
} from "./collection-form";

type RuleSort = NonNullable<CollectionRules["sort"]>;
type EditorT = ReturnType<typeof useTranslations<"Marketing.collections.editor">>;
type ItemNames = ReadonlyMap<number, { name: string | null; imageUrl: string | null }>;

const RULE_SORTS: readonly RuleSort[] = [
    "featured",
    "newest",
    "price_asc",
    "price_desc",
    "popularity",
    "discount",
    "deal_ending",
];
const RULE_FLAGS = ["featured", "in_stock", "on_deal", "on_sale"] as const;
/** The preview well shows at most this many product tiles. */
const PREVIEW_TILES = 12;
const NO_NAMES: ItemNames = new Map();

/** The hand-picked items' names and thumbnails (the collection carries ids only). */
function useItemNames(ids: readonly number[]) {
    const locale = useLocale();
    return useQuery({
        queryKey: ["admin", "collections", "items", [...ids].sort((a, b) => a - b), { locale }],
        queryFn: ({ signal }) =>
            apiGet<{ data: { id: number; name: string | null; featured_image_url?: string | null }[] }>("products", {
                locale,
                signal,
                query: { ids: ids.join(","), limit: ids.length, view: "summary" },
            }),
        select: (res): ItemNames =>
            new Map(res.data.map((row) => [row.id, { name: row.name, imageUrl: row.featured_image_url ?? null }])),
        enabled: ids.length > 0,
        placeholderData: (previous) => previous,
    });
}

/**
 * `/marketing/collections/<id>` (or `new`), archetype A (`docs/detail-pages.md` §4.A). This shell
 * resolves which record to show: the route skeleton while the collection and its items load, a
 * not-found or load-error page, else {@link CollectionRecord} keyed by the collection.
 */
export function CollectionEditorPage({ id }: { id: number | null }) {
    const t = useTranslations("Marketing.collections.editor");
    const collection = useCollection(id);
    const names = useItemNames(collection.data?.product_ids ?? []);

    if (id === null) return <CollectionRecord collection={null} names={NO_NAMES} />;
    if (collection.data !== undefined) {
        const waiting = collection.data.product_ids.length > 0 && names.data === undefined && !names.isError;
        if (!waiting)
            return <CollectionRecord key={collection.data.id} collection={collection.data} names={names.data ?? NO_NAMES} />;
    }
    if (collection.isPending || collection.data !== undefined)
        return <RecordPageSkeleton archetype="split" mainCards={3} asideCards={3} />;

    const notFound = proxyErrorStatus(collection.error) === 404;
    return (
        <RecordPage
            archetype="single"
            header={{ title: t("resource"), back: { href: "/marketing/collections", label: t("back") }, sticky: false }}
            main={
                notFound ? (
                    <RecordNotFound resource={t("resource")} backHref="/marketing/collections" backLabel={t("back")} />
                ) : (
                    <RecordLoadError onRetry={() => void collection.refetch()} isRetrying={collection.isRefetching} />
                )
            }
        />
    );
}

/** The first validation or server message for a field. */
function errorOf(form: UseFormReturn<CollectionFormValues>, name: FieldPath<CollectionFormValues>): string | undefined {
    const error = form.getFieldState(name, form.formState).error;
    return typeof error?.message === "string" && error.message !== "" ? error.message : undefined;
}

/** A picker without its own `id`: a borderless fieldset whose legend names it. */
function PickerField({ label, children }: { label: string; children: ReactNode }) {
    return (
        <fieldset className="flex min-w-0 flex-col gap-1.5">
            <legend className="mb-1.5 font-medium text-foreground text-ui">{label}</legend>
            {children}
        </fieldset>
    );
}

/**
 * The collection record page: one react-hook-form form saved from the header (or ⌘S), the leave
 * guard, «اطلاعات پایه» → «کالاها» (hand-picked in drag order, or a rule) → «پیش‌نمایش» in the main
 * column; visibility, the image and the facts in the aside.
 */
function CollectionRecord({ collection, names }: { collection: AdminCollection | null; names: ItemNames }) {
    const t = useTranslations("Marketing.collections.editor");
    const tList = useTranslations("Marketing.collections");
    const commonT = useTranslations("Common");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const shop = useShopInfo();
    const copy = useCopyToClipboard();
    const save = useSaveCollection();
    const remove = useDeleteCollection();
    const [deleting, setDeleting] = useState<AdminCollection | null>(null);

    const saved = useMemo(
        () => (collection === null ? EMPTY_COLLECTION_FORM : collectionToForm(collection, names)),
        [collection, names],
    );
    const form = useForm<CollectionFormValues>({ defaultValues: saved, mode: "onSubmit" });
    /** A refetch re-seeds the form only when the server's copy says something new (labels never count). */
    useEffect(() => {
        if (!sameCollectionBody(saved, form.getValues())) {
            if (!form.formState.isDirty) form.reset(saved);
        }
    }, [saved, form]);
    const [slugTouched, setSlugTouched] = useState(collection !== null);

    const record = useRecordForm({
        form,
        fieldOrder: COLLECTION_FIELD_ORDER,
        onSubmit: async (values, { leave }) => {
            try {
                const res = await save.mutateAsync({ id: collection?.id ?? null, body: collectionBody(values) });
                form.reset(values);
                toast.add({ title: collection === null ? t("created") : t("saved"), timeout: 2500, data: { tone: "success" } });
                if (collection === null) await leave(() => router.replace(`/marketing/collections/${res.data.id}` as never));
            } catch (error) {
                toast.add({
                    title: t("saveError"),
                    description: proxyErrorMessage(error) ?? undefined,
                    timeout: 6000,
                    data: { tone: "error" },
                });
            }
        },
    });

    const values = useWatch({ control: form.control }) as CollectionFormValues;
    const storeUrl =
        collection !== null && collection.is_public && shop !== null
            ? `${shop.storefrontUrl.replace(/\/+$/, "")}/collections/${collection.slug}`
            : null;

    const overflow: RecordMenuItem[] =
        collection === null
            ? []
            : [
                  {
                      id: "view",
                      label: t("actions.viewOnStore"),
                      icon: <ExternalLink aria-hidden="true" />,
                      href: storeUrl ?? undefined,
                      external: true,
                      disabled: storeUrl === null,
                  },
                  {
                      id: "copy",
                      label: t("actions.copyLink"),
                      icon: <Copy aria-hidden="true" />,
                      disabled: storeUrl === null,
                      onSelect: () => storeUrl !== null && copy(storeUrl),
                  },
                  {
                      id: "delete",
                      label: commonT("delete"),
                      icon: <Trash2 aria-hidden="true" />,
                      tone: "danger",
                      separatorBefore: true,
                      onSelect: () => setDeleting(collection),
                  },
              ];

    const count = collectionItemCount(values, collection);
    const meta =
        collection === null ? undefined : (
            <>
                <bdi dir="ltr">/collections/{collection.slug}</bdi>
                {" · "}
                {t("meta.items", { count, formatted: formatNumber(count, locale) })}
                {collection.updated_at ? (
                    <>
                        {" · "}
                        <span title={formatDateTime(collection.updated_at, locale)}>
                            {t("meta.updated", { when: formatRelativeTime(collection.updated_at, locale) })}
                        </span>
                    </>
                ) : null}
            </>
        );

    return (
        <RecordPage
            archetype="split"
            form={record}
            header={{
                title: collection === null ? t("newTitle") : collection.title,
                back: { href: "/marketing/collections", label: t("back") },
                badges:
                    collection === null ? undefined : (
                        <StatusBadge tone={collection.is_public ? "success" : "neutral"}>
                            {collection.is_public ? t("statusPublic") : t("statusHidden")}
                        </StatusBadge>
                    ),
                subtitle: meta,
                overflow: overflow.length > 0 ? <RecordOverflowMenu items={overflow} /> : undefined,
                primaryAction: <RecordSaveButton label={collection === null ? t("create") : t("save")} />,
            }}
            lead={<VisibilityCard form={form} />}
            main={
                <>
                    <BasicsCard form={form} slugTouched={slugTouched} onSlugTouched={() => setSlugTouched(true)} t={t} />
                    <ItemsCard form={form} />
                    {values.type === "rule" && <PreviewCard rules={values.rules} locale={locale} storeUrl={storeUrl} />}
                </>
            }
            aside={
                <>
                    <RecordCard title={t("image")}>
                        <Controller
                            control={form.control}
                            name="image"
                            render={({ field }) => (
                                <MediaFieldPreview
                                    label={t("image")}
                                    hideLabel
                                    value={field.value}
                                    onChange={field.onChange}
                                    aspectClassName="h-40"
                                />
                            )}
                        />
                    </RecordCard>
                    {collection !== null && (
                        <RecordCard title={t("details.title")}>
                            <KeyValueList>
                                <KeyValue label={t("details.type")} value={tList(`types.${values.type}`)} />
                                <KeyValue
                                    label={t("details.items")}
                                    value={<span className="tabular-nums">{formatNumber(count, locale)}</span>}
                                />
                                {collection.created_at ? (
                                    <KeyValue
                                        label={t("details.created")}
                                        value={formatDate(collection.created_at, locale)}
                                        title={formatDateTime(collection.created_at, locale)}
                                    />
                                ) : null}
                                {collection.updated_at ? (
                                    <KeyValue
                                        label={t("details.updated")}
                                        value={formatRelativeTime(collection.updated_at, locale)}
                                        title={formatDateTime(collection.updated_at, locale)}
                                    />
                                ) : null}
                                <KeyValue
                                    label={t("details.id")}
                                    value={<span className="tabular-nums">{formatNumber(collection.id, locale)}</span>}
                                    copy={String(collection.id)}
                                />
                            </KeyValueList>
                        </RecordCard>
                    )}
                </>
            }
        >
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={tList("deleteTitle", { name: row.title })}
                        description={tList("deleteBody")}
                        confirmLabel={commonT("delete")}
                        cancelLabel={commonT("cancel")}
                        tone="danger"
                        isConfirming={remove.isPending}
                        onConfirm={async () => {
                            try {
                                await remove.mutateAsync(row.id);
                            } catch (error) {
                                toast.add({
                                    title: proxyErrorMessage(error) ?? tList("deleteError"),
                                    timeout: 5000,
                                    data: { tone: "error" },
                                });
                                return;
                            }
                            toast.add({ title: tList("deleted"), timeout: 2500, data: { tone: "success" } });
                            await record.guard.leave(() => router.push("/marketing/collections" as never));
                        }}
                    />
                )}
            </OverlayTarget>
        </RecordPage>
    );
}

/** The lead «نمایش»: whether the collection page is open, and the home rail. */
function VisibilityCard({ form }: { form: UseFormReturn<CollectionFormValues> }) {
    const t = useTranslations("Marketing.collections.editor");
    return (
        <RecordCard title={t("visibility")}>
            <Field label={t("visibilityField")} htmlFor="collection-visibility" name="isPublic">
                <Controller
                    control={form.control}
                    name="isPublic"
                    render={({ field }) => (
                        <Select
                            value={field.value ? "public" : "hidden"}
                            onValueChange={(next) => field.onChange(next === "public")}
                        >
                            <SelectTrigger id="collection-visibility">
                                <SelectValue>
                                    {(value) => (value === "public" ? t("statusPublic") : t("statusHidden"))}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="public">{t("statusPublic")}</SelectItem>
                                <SelectItem value="hidden">{t("statusHidden")}</SelectItem>
                            </SelectContent>
                        </Select>
                    )}
                />
            </Field>
            <Controller
                control={form.control}
                name="showOnHome"
                render={({ field }) => (
                    <SettingRow
                        htmlFor="collection-home"
                        label={t("home")}
                        hint={t("homeHint")}
                        control={
                            <Switch
                                id="collection-home"
                                checked={field.value}
                                onCheckedChange={(next) => field.onChange(next)}
                                aria-describedby="collection-home-hint"
                            />
                        }
                    />
                )}
            />
        </RecordCard>
    );
}

/** «اطلاعات پایه»: the titles, the public address and the descriptions. */
function BasicsCard({
    form,
    slugTouched,
    onSlugTouched,
    t,
}: {
    form: UseFormReturn<CollectionFormValues>;
    slugTouched: boolean;
    onSlugTouched: () => void;
    t: EditorT;
}) {
    const titleError = errorOf(form, "titleFa");
    const slugError = errorOf(form, "slug");
    const titleEn = form.register("titleEn");
    const slug = form.register("slug", {
        validate: (value) =>
            value === "" ? t("errors.slugRequired") : COLLECTION_SLUG.test(value) ? true : t("errors.slugInvalid"),
        setValueAs: (value: string) => value.toLowerCase(),
    });
    return (
        <RecordCard title={t("basics")}>
            <FieldGrid>
                <Field label={t("titleFa")} htmlFor="collection-title-fa" name="titleFa" required error={titleError}>
                    <Input
                        id="collection-title-fa"
                        aria-invalid={titleError !== undefined || undefined}
                        aria-describedby={fieldDescribedBy("collection-title-fa", { error: titleError })}
                        {...form.register("titleFa", {
                            validate: (value) => (value.trim() === "" ? t("errors.titleRequired") : true),
                        })}
                    />
                </Field>
                <Field label={t("titleEn")} htmlFor="collection-title-en" name="titleEn">
                    <Input
                        id="collection-title-en"
                        dir="ltr"
                        {...titleEn}
                        onChange={(event) => {
                            void titleEn.onChange(event);
                            if (!slugTouched) form.setValue("slug", slugifyCollection(event.target.value), { shouldDirty: true });
                        }}
                    />
                </Field>
                <Field
                    label={t("slug")}
                    htmlFor="collection-slug"
                    name="slug"
                    required
                    span="full"
                    error={slugError}
                    hint={t("slugHint")}
                >
                    <div className="flex min-w-0 items-center gap-2" dir="ltr">
                        <span className="shrink-0 text-meta text-muted-foreground">/collections/</span>
                        <Input
                            id="collection-slug"
                            dir="auto"
                            autoComplete="off"
                            spellCheck={false}
                            aria-invalid={slugError !== undefined || undefined}
                            aria-describedby={fieldDescribedBy("collection-slug", { error: slugError, hint: t("slugHint") })}
                            {...slug}
                            onChange={(event) => {
                                onSlugTouched();
                                void slug.onChange(event);
                            }}
                        />
                    </div>
                </Field>
                <Field label={t("descriptionFa")} htmlFor="collection-description-fa" name="descriptionFa">
                    <Textarea id="collection-description-fa" rows={3} {...form.register("descriptionFa")} />
                </Field>
                <Field label={t("descriptionEn")} htmlFor="collection-description-en" name="descriptionEn">
                    <Textarea id="collection-description-en" dir="ltr" rows={3} {...form.register("descriptionEn")} />
                </Field>
            </FieldGrid>
        </RecordCard>
    );
}

/** «کالاها»: hand-picked products in drag order, or a rule that fills the collection. */
function ItemsCard({ form }: { form: UseFormReturn<CollectionFormValues> }) {
    const t = useTranslations("Marketing.collections.editor");
    return (
        <RecordCard title={t("content")} description={t("contentHint")}>
            <Controller
                control={form.control}
                name="type"
                render={({ field }) => (
                    <SegmentedControl<CollectionType>
                        value={field.value}
                        onValueChange={field.onChange}
                        aria-label={t("content")}
                        className="w-full sm:w-auto [&>*]:flex-1"
                    >
                        <SegmentedControlItem value="manual">{t("manual")}</SegmentedControlItem>
                        <SegmentedControlItem value="rule">{t("rule")}</SegmentedControlItem>
                    </SegmentedControl>
                )}
            />
            {form.watch("type") === "manual" ? (
                <Controller
                    control={form.control}
                    name="items"
                    render={({ field }) => <ManualItems items={field.value} onChange={field.onChange} />}
                />
            ) : (
                <Controller
                    control={form.control}
                    name="rules"
                    render={({ field }) => <RuleBuilder rules={field.value} onChange={field.onChange} />}
                />
            )}
        </RecordCard>
    );
}

/** Hand-picked products: add through the product picker, order by drag and drop, remove inline. */
function ManualItems({ items, onChange }: { items: PickedItem[]; onChange: (next: PickedItem[]) => void }) {
    const t = useTranslations("Marketing.collections.editor");
    const commonT = useTranslations("Common");
    const locale = useLocale() as Locale;
    const ids = items.map((item) => item.id);
    return (
        <div className="flex flex-col gap-3">
            <PickerField label={t("addProductsLabel")}>
                <ProductPicker
                    selectedIds={ids}
                    hideChips
                    placeholder={t("addProducts")}
                    onSelectionChange={(next) => onChange(items.filter((item) => next.includes(item.id)))}
                    onAdd={(option) =>
                        onChange([...items, { id: Number(option.id), label: option.label, imageUrl: option.imageUrl ?? null }])
                    }
                />
            </PickerField>
            {items.length === 0 ? (
                <p className="rounded-md bg-inset px-3 py-6 text-center text-muted-foreground text-ui">{t("noItems")}</p>
            ) : (
                <>
                    <p className="text-meta text-muted-foreground">
                        {t("dragHint", { count: items.length, formatted: formatNumber(items.length, locale) })}
                    </p>
                    <SortableList
                        id="collection-items"
                        items={items}
                        getId={(item) => item.id}
                        getLabel={(item) => item.label}
                        onReorder={(order) => {
                            const byId = new Map(items.map((item) => [item.id, item]));
                            onChange(
                                order.map((id) => byId.get(Number(id))).filter((item): item is PickedItem => item !== undefined),
                            );
                        }}
                        renderOverlay={(item) => <ItemRow item={item} />}
                    >
                        <ul
                            className="flex flex-col divide-y divide-border-subtle rounded-md border border-border"
                            data-testid="collection-items"
                        >
                            {items.map((item) => (
                                <SortableItem key={item.id} id={item.id} className="flex items-center gap-3 bg-card px-3 py-2">
                                    {(handle) => (
                                        <>
                                            <SortableHandle {...handle} />
                                            <ItemRow item={item} />
                                            <IconButton
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                aria-label={`${commonT("delete")}: ${item.label}`}
                                                onClick={() => onChange(items.filter((other) => other.id !== item.id))}
                                            >
                                                <X aria-hidden="true" />
                                            </IconButton>
                                        </>
                                    )}
                                </SortableItem>
                            ))}
                        </ul>
                    </SortableList>
                </>
            )}
        </div>
    );
}

function ItemRow({ item }: { item: PickedItem }) {
    return (
        <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-inset">
                {item.imageUrl ? (
                    // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns differ per tenant bucket
                    <img src={item.imageUrl} alt="" className="size-full object-contain" />
                ) : (
                    <Package aria-hidden="true" className="size-4 text-muted-foreground" />
                )}
            </div>
            <span className="truncate text-ui" title={item.label}>
                {item.label}
            </span>
        </div>
    );
}

/** The rule's filters: what to include, the price window, the flags (one per row), sort and size. */
function RuleBuilder({ rules, onChange }: { rules: CollectionRules; onChange: (next: CollectionRules) => void }) {
    const t = useTranslations("Marketing.collections.editor");
    const set = <K extends keyof CollectionRules>(key: K, value: CollectionRules[K]) => onChange({ ...rules, [key]: value });
    return (
        <div className="flex flex-col gap-4">
            <FieldGrid>
                <PickerField label={t("categories")}>
                    <CategoryPicker
                        selectedIds={rules.category_ids ?? []}
                        onSelectionChange={(next) => set("category_ids", next)}
                        placeholder={t("any")}
                    />
                </PickerField>
                <PickerField label={t("brands")}>
                    <BrandPicker
                        selectedIds={rules.brand_ids ?? []}
                        onSelectionChange={(next) => set("brand_ids", next)}
                        placeholder={t("any")}
                    />
                </PickerField>
                <Field label={t("minPrice")} htmlFor="rule-min-price">
                    <MoneyInput
                        id="rule-min-price"
                        valueMinor={rules.min_price ?? null}
                        onChangeMinor={(next) => set("min_price", next)}
                        nullable
                    />
                </Field>
                <Field label={t("maxPrice")} htmlFor="rule-max-price">
                    <MoneyInput
                        id="rule-max-price"
                        valueMinor={rules.max_price ?? null}
                        onChangeMinor={(next) => set("max_price", next)}
                        nullable
                    />
                </Field>
                <Field label={t("minDiscount")} htmlFor="rule-min-discount">
                    <NumberField
                        id="rule-min-discount"
                        value={rules.min_discount ?? null}
                        onValueChange={(next) => set("min_discount", next)}
                        nullable
                        min={1}
                        max={99}
                        suffix="٪"
                    />
                </Field>
                <Field label={t("sort")} htmlFor="rule-sort">
                    <Select value={rules.sort ?? "featured"} onValueChange={(value) => set("sort", value as RuleSort)}>
                        <SelectTrigger id="rule-sort">
                            <SelectValue>{(value) => t(`sorts.${String(value ?? "featured")}` as never)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {RULE_SORTS.map((sort) => (
                                <SelectItem key={sort} value={sort}>
                                    {t(`sorts.${sort}`)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                <Field label={t("limit")} htmlFor="rule-limit" hint={t("limitHint")}>
                    <NumberField
                        id="rule-limit"
                        value={rules.limit ?? 24}
                        onValueChange={(next) => set("limit", next ?? 24)}
                        min={1}
                        max={200}
                        aria-describedby="rule-limit-hint"
                    />
                </Field>
            </FieldGrid>
            <SettingRowGroup className="border-border-subtle border-t pt-4">
                {RULE_FLAGS.map((flag) => (
                    <SettingRow
                        key={flag}
                        htmlFor={`rule-flag-${flag}`}
                        label={t(`flags.${flag}`)}
                        hint={t(`flagHints.${flag}`)}
                        control={
                            <Switch
                                id={`rule-flag-${flag}`}
                                checked={rules[flag] === true}
                                onCheckedChange={(next) => set(flag, next)}
                                aria-describedby={`rule-flag-${flag}-hint`}
                            />
                        }
                    />
                ))}
            </SettingRowGroup>
        </div>
    );
}

/** «پیش‌نمایش»: what the rule matches right now, as the storefront rail would show it (debounced). */
function PreviewCard({ rules, locale, storeUrl }: { rules: CollectionRules; locale: Locale; storeUrl: string | null }) {
    const t = useTranslations("Marketing.collections.editor");
    const money = useMoney();
    const [settled, setSettled] = useState(rules);
    useEffect(() => {
        const timer = setTimeout(() => setSettled(rules), 400);
        return () => clearTimeout(timer);
    }, [rules]);
    const preview = useCollectionPreview(settled);
    const products = (preview.data?.products ?? []).slice(0, PREVIEW_TILES);
    const summary = preview.data
        ? t("matches", {
              count: preview.data.count,
              formatted: formatNumber(preview.data.count, locale),
              matched: formatNumber(preview.data.matched, locale),
          })
        : t("matching");

    return (
        <RecordCard
            title={t("preview")}
            description={
                <span aria-live="polite" data-testid="rule-preview-count">
                    {summary}
                </span>
            }
            action={
                storeUrl === null ? undefined : (
                    <a
                        href={storeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-link text-ui hover:underline"
                    >
                        {t("actions.viewOnStore")}
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                )
            }
        >
            <div data-testid="rule-preview" className="rounded-md bg-inset p-3">
                {products.length === 0 ? (
                    <p className="py-6 text-center text-muted-foreground text-ui">
                        {preview.isPending ? t("matching") : t("previewEmpty")}
                    </p>
                ) : (
                    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                        {products.map((product) => (
                            <li key={product.id} className="flex min-w-0 flex-col gap-1">
                                <div className="aspect-square overflow-hidden rounded-md bg-card">
                                    {product.featured_image_url ? (
                                        // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns differ per tenant bucket
                                        <img src={product.featured_image_url} alt="" className="size-full object-contain" />
                                    ) : null}
                                </div>
                                <span className="line-clamp-2 text-meta" title={product.name ?? undefined}>
                                    {product.name}
                                </span>
                                {product.effective_price !== null && product.effective_price !== undefined ? (
                                    <span className="font-medium text-meta tabular-nums">
                                        {money.format(product.effective_price)}
                                    </span>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </RecordCard>
    );
}
