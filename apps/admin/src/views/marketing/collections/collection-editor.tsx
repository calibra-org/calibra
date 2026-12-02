"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { BrandPicker } from "#/components/business/brand-picker";
import { CategoryPicker } from "#/components/business/category-picker";
import { MoneyInput } from "#/components/business/money-input";
import { ProductPicker } from "#/components/business/product-picker";
import { MediaFieldPreview, type MediaFieldValue } from "#/components/media-picker/media-field-preview";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { SortableHandle, SortableItem, SortableList } from "#/components/ui/sortable-list";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Package, X } from "#/icons";
import { useMoney } from "#/lib/currency/provider";
import { formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { apiGet, proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminCollection,
    type CollectionRules,
    useCollection,
    useCollectionPreview,
    useSaveCollection,
} from "#/lib/queries/marketing";

type CollectionType = AdminCollection["type"];
type RuleSort = NonNullable<CollectionRules["sort"]>;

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

/** One hand-picked item in the manual list (label + thumbnail resolved from the product search). */
interface PickedItem {
    id: number;
    label: string;
    imageUrl: string | null;
}

const EMPTY_RULES: CollectionRules = {
    category_ids: [],
    brand_ids: [],
    tag_ids: [],
    attribute_term_ids: [],
    min_price: null,
    max_price: null,
    min_discount: null,
    featured: false,
    in_stock: true,
    on_deal: false,
    on_sale: false,
    sort: "featured",
    limit: 24,
};

/** A slug suggestion from the English title (lowercase latin, digits, dashes). */
function slugify(value: string): string {
    return value
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 120);
}

/** Loader: the editor for `/marketing/collections/<id>` (or `new`). */
export function CollectionEditorPage({ id }: { id: number | null }) {
    const collection = useCollection(id);
    if (id !== null && !collection.data) {
        return (
            <div className="flex flex-col gap-4">
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-96 w-full" />
            </div>
        );
    }
    return <CollectionEditor collection={collection.data ?? null} />;
}

/**
 * The collection editor: fa/en title + description, the public address, an image from the media
 * library, the public / home switches and the content — hand-picked products in drag-and-drop order
 * (`manual`), or a rule (categories, brands, price range, minimum discount, featured / in stock / on
 * deal / on sale, sort, limit) with a live "N products match" preview from the API.
 */
function CollectionEditor({ collection }: { collection: AdminCollection | null }) {
    const t = useTranslations("Marketing.collections.editor");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const save = useSaveCollection();
    const fa = collection?.translations.find((row) => row.locale === "fa");
    const en = collection?.translations.find((row) => row.locale === "en");
    const [titleFa, setTitleFa] = useState(fa?.title ?? "");
    const [titleEn, setTitleEn] = useState(en?.title ?? "");
    const [descriptionFa, setDescriptionFa] = useState(fa?.description ?? "");
    const [descriptionEn, setDescriptionEn] = useState(en?.description ?? "");
    const [slug, setSlug] = useState(collection?.slug ?? "");
    const [slugTouched, setSlugTouched] = useState(collection !== null);
    const [type, setType] = useState<CollectionType>(collection?.type ?? "manual");
    const [isPublic, setIsPublic] = useState(collection?.is_public ?? true);
    const [showOnHome, setShowOnHome] = useState(collection?.show_on_home ?? false);
    const [image, setImage] = useState<MediaFieldValue | null>(
        collection?.image ? { id: collection.image.id, url: collection.image.thumbnail_url ?? collection.image.url ?? "" } : null,
    );
    const [rules, setRules] = useState<CollectionRules>({ ...EMPTY_RULES, ...collection?.rules });
    const [items, setItems] = useState<PickedItem[]>([]);
    const [itemsReady, setItemsReady] = useState((collection?.product_ids ?? []).length === 0);

    /** Resolve the saved items' names and thumbnails once (the API returns ids only). */
    useEffect(() => {
        const ids = collection?.product_ids ?? [];
        if (ids.length === 0) return;
        let cancelled = false;
        void apiGet<{ data: { id: number; name: string | null; featured_image_url?: string | null }[] }>("products", {
            locale,
            query: { ids: ids.join(","), limit: ids.length },
        }).then((res) => {
            if (cancelled) return;
            const byId = new Map(res.data.map((row) => [row.id, row]));
            setItems(
                ids.map((id) => ({
                    id,
                    label: byId.get(id)?.name ?? `#${id}`,
                    imageUrl: byId.get(id)?.featured_image_url ?? null,
                })),
            );
            setItemsReady(true);
        });
        return () => {
            cancelled = true;
        };
    }, [collection?.product_ids, locale]);

    const slugValid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
    const body = {
        slug,
        type,
        is_public: isPublic,
        show_on_home: showOnHome,
        image_media_id: image?.id ?? null,
        translations: [
            { locale: "fa" as const, title: titleFa.trim(), description: descriptionFa.trim() || null },
            ...(titleEn.trim()
                ? [{ locale: "en" as const, title: titleEn.trim(), description: descriptionEn.trim() || null }]
                : []),
        ],
        rules,
        product_ids: items.map((item) => item.id),
    };
    const draft = JSON.stringify(body);
    /**
     * The form as loaded (once the saved items resolve), so the header Save stays disabled-as-secondary
     * until something changes (spec §5.1 (9)). Set during render, React's "adjust state on change" pattern.
     */
    const [baseline, setBaseline] = useState<string | null>(null);
    if (itemsReady && baseline === null) setBaseline(draft);
    const dirty = collection === null || (baseline !== null && draft !== baseline);
    const canSave = titleFa.trim() !== "" && slugValid && itemsReady && dirty && !save.isPending;

    const submit = () => {
        if (!canSave) return;
        save.mutate(
            { id: collection?.id ?? null, body },
            {
                onSuccess: (res) => {
                    setBaseline(draft);
                    toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                    if (collection === null) router.replace(`/marketing/collections/${res.data.id}` as never);
                },
                onError: (error) =>
                    toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 5000, data: { tone: "error" } }),
            },
        );
    };

    return (
        <div className="flex max-w-[72rem] flex-col gap-5">
            <PageHeader
                back={{ href: "/marketing/collections", label: t("back") }}
                title={collection === null ? t("newTitle") : collection.title}
                subtitle={t("subtitle")}
                badges={
                    collection === null ? undefined : (
                        <StatusBadge tone={collection.is_public ? "success" : "neutral"}>
                            {collection.is_public ? t("statusPublic") : t("statusHidden")}
                        </StatusBadge>
                    )
                }
                primaryAction={
                    <Button variant="primary" size="sm" onClick={submit} disabled={!canSave}>
                        {t("save")}
                    </Button>
                }
            />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
                <div className="flex flex-col gap-4">
                    <section className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-lg border border-border bg-card shadow-xs p-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="grid gap-1.5">
                                <Label htmlFor="collection-title-fa">{t("titleFa")}</Label>
                                <Input
                                    id="collection-title-fa"
                                    value={titleFa}
                                    onChange={(event) => setTitleFa(event.target.value)}
                                />
                            </div>
                            <div className="grid gap-1.5">
                                <Label htmlFor="collection-title-en">{t("titleEn")}</Label>
                                <Input
                                    id="collection-title-en"
                                    dir="ltr"
                                    value={titleEn}
                                    onChange={(event) => {
                                        setTitleEn(event.target.value);
                                        if (!slugTouched) setSlug(slugify(event.target.value));
                                    }}
                                />
                            </div>
                            <div className="grid gap-1.5">
                                <Label htmlFor="collection-description-fa">{t("descriptionFa")}</Label>
                                <Textarea
                                    id="collection-description-fa"
                                    rows={3}
                                    value={descriptionFa}
                                    onChange={(event) => setDescriptionFa(event.target.value)}
                                />
                            </div>
                            <div className="grid gap-1.5">
                                <Label htmlFor="collection-description-en">{t("descriptionEn")}</Label>
                                <Textarea
                                    id="collection-description-en"
                                    dir="ltr"
                                    rows={3}
                                    value={descriptionEn}
                                    onChange={(event) => setDescriptionEn(event.target.value)}
                                />
                            </div>
                        </div>
                        <div className="grid gap-1.5">
                            <Label htmlFor="collection-slug">{t("slug")}</Label>
                            <div className="flex items-center gap-2" dir="ltr">
                                <span className="text-meta text-muted-foreground">/collections/</span>
                                <Input
                                    id="collection-slug"
                                    value={slug}
                                    aria-invalid={(slug !== "" && !slugValid) || undefined}
                                    onChange={(event) => {
                                        setSlugTouched(true);
                                        setSlug(event.target.value.toLowerCase());
                                    }}
                                />
                            </div>
                            <p className="text-meta text-muted-foreground">{t("slugHint")}</p>
                        </div>
                    </section>

                    <section className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-lg border border-border bg-card shadow-xs p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <h2 className="font-semibold text-body">{t("content")}</h2>
                            <SegmentedControl<CollectionType>
                                size="sm"
                                value={type}
                                onValueChange={setType}
                                aria-label={t("content")}
                            >
                                <SegmentedControlItem value="manual">{t("manual")}</SegmentedControlItem>
                                <SegmentedControlItem value="rule">{t("rule")}</SegmentedControlItem>
                            </SegmentedControl>
                        </div>
                        {type === "manual" ? (
                            <ManualItems items={items} onChange={setItems} />
                        ) : (
                            <RuleBuilder rules={rules} onChange={setRules} locale={locale} />
                        )}
                    </section>
                </div>

                <aside className="flex flex-col gap-4">
                    <section className="grid gap-3 rounded-lg border border-border bg-card shadow-xs p-4">
                        <ToggleRow label={t("public")} hint={t("publicHint")} checked={isPublic} onChange={setIsPublic} />
                        <ToggleRow label={t("home")} hint={t("homeHint")} checked={showOnHome} onChange={setShowOnHome} />
                    </section>
                    <section className="rounded-lg border border-border bg-card shadow-xs p-4">
                        <MediaFieldPreview label={t("image")} value={image} onChange={setImage} aspectClassName="aspect-video" />
                    </section>
                </aside>
            </div>
        </div>
    );
}

function ToggleRow({
    label,
    hint,
    checked,
    onChange,
}: {
    label: string;
    hint: string;
    checked: boolean;
    onChange: (next: boolean) => void;
}) {
    return (
        <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col">
                <span className="font-medium text-ui">{label}</span>
                <span className="text-meta text-muted-foreground">{hint}</span>
            </div>
            <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
        </div>
    );
}

/** Hand-picked products: add through the product picker, order by drag and drop, remove inline. */
function ManualItems({ items, onChange }: { items: PickedItem[]; onChange: (next: PickedItem[]) => void }) {
    const t = useTranslations("Marketing.collections.editor");
    const commonT = useTranslations("Common");
    const ids = items.map((item) => item.id);
    return (
        <div className="flex flex-col gap-3">
            <ProductPicker
                selectedIds={ids}
                hideChips
                placeholder={t("addProducts")}
                onSelectionChange={(next) => onChange(items.filter((item) => next.includes(item.id)))}
                onAdd={(option) =>
                    onChange([...items, { id: Number(option.id), label: option.label, imageUrl: option.imageUrl ?? null }])
                }
            />
            {items.length === 0 ? (
                <p className="rounded-md bg-inset px-3 py-6 text-center text-muted-foreground text-ui">{t("noItems")}</p>
            ) : (
                <SortableList
                    id="collection-items"
                    items={items}
                    getId={(item) => item.id}
                    getLabel={(item) => item.label}
                    onReorder={(order) => {
                        const byId = new Map(items.map((item) => [item.id, item]));
                        onChange(order.map((id) => byId.get(Number(id))!).filter(Boolean));
                    }}
                    renderOverlay={(item) => <ItemRow item={item} />}
                >
                    <ul className="flex flex-col divide-y rounded-md border bg-card" data-testid="collection-items">
                        {items.map((item) => (
                            <SortableItem key={item.id} id={item.id} className="flex items-center gap-3 bg-card px-3 py-2">
                                {(handle) => (
                                    <>
                                        <SortableHandle {...handle} />
                                        <ItemRow item={item} />
                                        <IconButton
                                            variant="ghost"
                                            size="sm"
                                            aria-label={commonT("delete")}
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
            )}
        </div>
    );
}

function ItemRow({ item }: { item: PickedItem }) {
    return (
        <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-muted">
                {item.imageUrl ? (
                    // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns differ per tenant bucket
                    <img src={item.imageUrl} alt="" className="size-full object-cover" />
                ) : (
                    <Package aria-hidden="true" className="size-4 text-muted-foreground" />
                )}
            </div>
            <span className="truncate text-ui">{item.label}</span>
        </div>
    );
}

/** The rule's filters with a live preview: how many products match and the first ones, from the API. */
function RuleBuilder({
    rules,
    onChange,
    locale,
}: {
    rules: CollectionRules;
    onChange: (next: CollectionRules) => void;
    locale: Locale;
}) {
    const t = useTranslations("Marketing.collections.editor");
    const money = useMoney();
    const [settled, setSettled] = useState(rules);
    useEffect(() => {
        const timer = setTimeout(() => setSettled(rules), 400);
        return () => clearTimeout(timer);
    }, [rules]);
    const preview = useCollectionPreview(settled);
    const set = <K extends keyof CollectionRules>(key: K, value: CollectionRules[K]) => onChange({ ...rules, [key]: value });
    const sortLabel = useMemo(() => (sort: string) => t(`sorts.${sort}`), [t]);

    return (
        <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                    <Label>{t("categories")}</Label>
                    <CategoryPicker
                        selectedIds={rules.category_ids ?? []}
                        onSelectionChange={(next) => set("category_ids", next)}
                        placeholder={t("any")}
                    />
                </div>
                <div className="grid gap-1.5">
                    <Label>{t("brands")}</Label>
                    <BrandPicker
                        selectedIds={rules.brand_ids ?? []}
                        onSelectionChange={(next) => set("brand_ids", next)}
                        placeholder={t("any")}
                    />
                </div>
                <div className="grid gap-1.5">
                    <Label htmlFor="rule-min-price">{t("minPrice")}</Label>
                    <MoneyInput
                        id="rule-min-price"
                        valueMinor={rules.min_price ?? null}
                        onChangeMinor={(next) => set("min_price", next)}
                        nullable
                    />
                </div>
                <div className="grid gap-1.5">
                    <Label htmlFor="rule-max-price">{t("maxPrice")}</Label>
                    <MoneyInput
                        id="rule-max-price"
                        valueMinor={rules.max_price ?? null}
                        onChangeMinor={(next) => set("max_price", next)}
                        nullable
                    />
                </div>
                <div className="grid gap-1.5">
                    <Label htmlFor="rule-min-discount">{t("minDiscount")}</Label>
                    <NumberField
                        id="rule-min-discount"
                        value={rules.min_discount ?? null}
                        onValueChange={(next) => set("min_discount", next)}
                        nullable
                        min={1}
                        max={99}
                        suffix="٪"
                    />
                </div>
                <div className="grid gap-1.5">
                    <Label htmlFor="rule-limit">{t("limit")}</Label>
                    <NumberField
                        id="rule-limit"
                        value={rules.limit ?? 24}
                        onValueChange={(next) => set("limit", next ?? 24)}
                        min={1}
                        max={200}
                    />
                </div>
                <div className="grid gap-1.5">
                    <Label htmlFor="rule-sort">{t("sort")}</Label>
                    <Select value={rules.sort ?? "featured"} onValueChange={(value) => set("sort", value as RuleSort)}>
                        <SelectTrigger id="rule-sort" aria-label={t("sort")}>
                            <SelectValue>{(value) => sortLabel(String(value ?? "featured"))}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {RULE_SORTS.map((sort) => (
                                <SelectItem key={sort} value={sort}>
                                    {sortLabel(sort)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
                {RULE_FLAGS.map((flag) => (
                    <ToggleRow
                        key={flag}
                        label={t(`flags.${flag}`)}
                        hint={t(`flagHints.${flag}`)}
                        checked={rules[flag] === true}
                        onChange={(next) => set(flag, next)}
                    />
                ))}
            </div>
            <div
                className="grid gap-3 rounded-md border border-border bg-inset p-3"
                data-testid="rule-preview"
                aria-live="polite"
            >
                <p className="font-medium text-ui">
                    {preview.data
                        ? t("matches", {
                              count: preview.data.count,
                              formatted: formatNumber(preview.data.count, locale),
                              matched: formatNumber(preview.data.matched, locale),
                          })
                        : t("matching")}
                </p>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                    {(preview.data?.products ?? []).map((product) => (
                        <li key={product.id} className="flex flex-col gap-1 rounded-md border border-border bg-card p-2">
                            <div className="aspect-square overflow-hidden rounded bg-muted">
                                {product.featured_image_url ? (
                                    // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns differ per tenant bucket
                                    <img src={product.featured_image_url} alt="" className="size-full object-cover" />
                                ) : null}
                            </div>
                            <span className="line-clamp-2 text-meta">{product.name}</span>
                            {product.effective_price !== null && product.effective_price !== undefined ? (
                                <span className="font-medium text-meta tabular-nums">
                                    {money.format(product.effective_price)}
                                </span>
                            ) : null}
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}
