"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { DetailPageShell } from "#/components/sections/detail-page-shell";
import type { SectionSpec } from "#/components/sections/draggable-section-grid";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Card, CardContent } from "#/components/ui/card";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { MoneyInput } from "#/components/ui/money-input";
import { Progress } from "#/components/ui/progress";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, Copy, MoreHorizontal, RefreshCw, Save, SearchX, Trash2 } from "#/icons";
import { isCouponId } from "#/lib/adapters/coupons";
import { formatMoney, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type CouponWritePayload,
    useCoupon,
    useCouponCodeCheck,
    useCouponRedemptions,
    useCreateCoupon,
    useDeleteCoupon,
    useUpdateCoupon,
} from "#/lib/queries/coupons";
import type { AdminCoupon, CouponDiscountType } from "#/lib/types";
import {
    type CouponErrorField,
    type CouponFieldErrors,
    type CouponSaveError,
    hasDetail,
    parseCouponSaveError,
} from "#/views/coupons/detail/coupon-save-errors";
import { DuplicateCouponDialog } from "#/views/coupons/dialogs/duplicate-dialog";
import { ExpirySheet } from "#/views/coupons/dialogs/expiry-sheet";
import { QuickTestSheet } from "#/views/coupons/dialogs/quick-test-sheet";
import { BrandPicker } from "#/views/coupons/shared/brand-picker";
import { CategoryPicker } from "#/views/coupons/shared/category-picker";
import { IncludeExcludePicker, type IncludeExcludeValue } from "#/views/coupons/shared/include-exclude-picker";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";
import { ltrIsolate } from "#/views/coupons/shared/ltr-isolate";
import { ProductPicker } from "#/views/coupons/shared/product-picker";

interface CouponEditorProps {
    /** Existing coupon id when editing; `null` for the create flow. */
    id: number | null;
}

interface FormState {
    code: string;
    descriptionFa: string;
    descriptionEn: string;
    discountType: CouponDiscountType;
    amountPercent: string;
    amountMinor: string;
    startsAt: string;
    expiresAt: string;
    minimumAmount: string;
    maximumAmount: string;
    individualUse: boolean;
    excludeSaleItems: boolean;
    freeShipping: boolean;
    usageLimitGlobal: string;
    usageLimitPerUser: string;
    limitUsageToXItems: string;
    status: "active" | "disabled";
    emailRestrictions: string[];
    productConstraints: IncludeExcludeValue;
    categoryConstraints: IncludeExcludeValue;
    brandConstraints: IncludeExcludeValue;
}

const EMPTY_FORM: FormState = {
    code: "",
    descriptionFa: "",
    descriptionEn: "",
    discountType: "percent",
    amountPercent: "10",
    amountMinor: "",
    startsAt: "",
    expiresAt: "",
    minimumAmount: "",
    maximumAmount: "",
    individualUse: false,
    excludeSaleItems: false,
    freeShipping: false,
    usageLimitGlobal: "",
    usageLimitPerUser: "",
    limitUsageToXItems: "",
    status: "active",
    emailRestrictions: [],
    productConstraints: { include: [], exclude: [] },
    categoryConstraints: { include: [], exclude: [] },
    brandConstraints: { include: [], exclude: [] },
};

function hydrate(coupon: AdminCoupon): FormState {
    return {
        code: coupon.code,
        descriptionFa: coupon.description.fa,
        descriptionEn: coupon.description.en,
        discountType: coupon.discountType,
        amountPercent: coupon.amountPercent === null ? "" : String(coupon.amountPercent),
        amountMinor: coupon.amountMinor === null ? "" : String(coupon.amountMinor),
        startsAt: coupon.startsAt ? coupon.startsAt.slice(0, 10) : "",
        expiresAt: coupon.expiresAt ? coupon.expiresAt.slice(0, 10) : "",
        minimumAmount: coupon.minimumAmount === null ? "" : String(coupon.minimumAmount),
        maximumAmount: coupon.maximumAmount === null ? "" : String(coupon.maximumAmount),
        individualUse: coupon.individualUse,
        excludeSaleItems: coupon.excludeSaleItems,
        freeShipping: coupon.freeShipping,
        usageLimitGlobal: coupon.usageLimitGlobal === null ? "" : String(coupon.usageLimitGlobal),
        usageLimitPerUser: coupon.usageLimitPerUser === null ? "" : String(coupon.usageLimitPerUser),
        limitUsageToXItems: coupon.limitUsageToXItems === null ? "" : String(coupon.limitUsageToXItems),
        status: coupon.status,
        emailRestrictions: coupon.emailRestrictions,
        productConstraints: coupon.productConstraints,
        categoryConstraints: coupon.categoryConstraints,
        brandConstraints: coupon.brandConstraints,
    };
}

function serialize(form: FormState): CouponWritePayload {
    const nullableNumber = (value: string): number | null => {
        const trimmed = value.trim();
        if (trimmed === "") return null;
        const n = Number(trimmed);
        return Number.isFinite(n) ? n : null;
    };
    const nullableDate = (value: string): string | null => {
        if (value === "") return null;
        return `${value}T00:00:00.000Z`;
    };
    return {
        code: form.code.trim().toUpperCase(),
        discount_type: form.discountType,
        amount_percent: form.discountType === "percent" ? nullableNumber(form.amountPercent) : null,
        amount_minor:
            form.discountType === "fixed_cart" || form.discountType === "fixed_product" ? nullableNumber(form.amountMinor) : null,
        starts_at: nullableDate(form.startsAt),
        expires_at: nullableDate(form.expiresAt),
        minimum_amount: nullableNumber(form.minimumAmount),
        maximum_amount: nullableNumber(form.maximumAmount),
        individual_use: form.individualUse,
        exclude_sale_items: form.excludeSaleItems,
        free_shipping: form.freeShipping,
        usage_limit_global: nullableNumber(form.usageLimitGlobal),
        usage_limit_per_user: nullableNumber(form.usageLimitPerUser),
        limit_usage_to_x_items: nullableNumber(form.limitUsageToXItems),
        status: form.status,
        translations: [
            { locale: "fa", description: form.descriptionFa || null },
            { locale: "en", description: form.descriptionEn || null },
        ],
        email_restrictions: form.emailRestrictions.filter((e) => e.trim().length > 0),
        product_constraints: [
            ...form.productConstraints.include.map((id) => ({ product_id: id, mode: "include" as const })),
            ...form.productConstraints.exclude.map((id) => ({ product_id: id, mode: "exclude" as const })),
        ],
        category_constraints: [
            ...form.categoryConstraints.include.map((id) => ({ category_id: id, mode: "include" as const })),
            ...form.categoryConstraints.exclude.map((id) => ({ category_id: id, mode: "exclude" as const })),
        ],
        brand_constraints: [
            ...form.brandConstraints.include.map((id) => ({ brand_id: id, mode: "include" as const })),
            ...form.brandConstraints.exclude.map((id) => ({ brand_id: id, mode: "exclude" as const })),
        ],
    };
}

/**
 * Coupon editor wrapped in `DetailPageShell` so the layout matches the orders detail page —
 * 2-column grid on desktop, sections drag + collapse to taste, header actions instead of a
 * sticky bottom bar. The Save / Cancel pair lives in an `EditorActionsCard` pinned to the top
 * of the sidebar, plus a primary Save button in the header that only shows when the form is
 * dirty.
 */
export function CouponEditor({ id }: CouponEditorProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Coupons.editor");
    const tList = useTranslations("Coupons");
    const router = useRouter();
    const searchParams = useSearchParams();
    const isNew = id === null;

    const validId = isCouponId(id);
    const { data: coupon, isPending, error: loadError, refetch, isRefetching } = useCoupon(id);
    const createMutation = useCreateCoupon();
    const updateMutation = useUpdateCoupon(id ?? 0);
    const deleteMutation = useDeleteCoupon();
    const { data: redemptions } = useCouponRedemptions(id ?? 0, 1, 10);

    const [form, setForm] = useState<FormState>(EMPTY_FORM);
    const [committed, setCommitted] = useState<FormState>(EMPTY_FORM);
    const [fieldErrors, setFieldErrors] = useState<CouponFieldErrors>({});
    const [saveError, setSaveError] = useState<CouponSaveError | null>(null);

    const [duplicateOpen, setDuplicateOpen] = useState(false);
    const [expiryOpen, setExpiryOpen] = useState(false);
    const [quickTestOpen, setQuickTestOpen] = useState(false);
    const [deleteOpen, setDeleteOpen] = useState(false);

    useEffect(() => {
        if (coupon === undefined || isNew) return;
        const next = hydrate(coupon);
        setForm(next);
        setCommitted(next);
    }, [coupon, isNew]);

    useEffect(() => {
        if (coupon === undefined) return;
        if (searchParams.get("quickTest") === "1") setQuickTestOpen(true);
        if (searchParams.get("duplicate") === "1") setDuplicateOpen(true);
        if (searchParams.get("extendExpiry") === "1") setExpiryOpen(true);
    }, [coupon, searchParams]);

    const codeCheck = useCouponCodeCheck(form.code, isNew || form.code !== committed.code);

    const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(committed), [form, committed]);
    const dirtyCount = useMemo(() => {
        let n = 0;
        for (const key of Object.keys(form) as (keyof FormState)[]) {
            if (JSON.stringify(form[key]) !== JSON.stringify(committed[key])) n += 1;
        }
        return n;
    }, [form, committed]);

    const update = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
        setForm((prev) => ({ ...prev, [key]: value }));
        /** Editing a field the server rejected clears its message — the old error no longer describes the value. */
        setFieldErrors((prev) => {
            if (!(key in prev)) return prev;
            const next = { ...prev };
            delete next[key as CouponErrorField];
            return next;
        });
    }, []);

    const generateCode = () => {
        const pool = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
        let out = "";
        for (let i = 0; i < 8; i += 1) out += pool[Math.floor(Math.random() * pool.length)];
        update("code", out);
    };

    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(form.code);
        } catch {
            /** Older browsers / non-secure contexts can fall back to a manual copy by selecting the cell. */
        }
    };

    /** Toast copy for a failed write: the server's own message when it sent a readable one, else ours. */
    const failureDescription = (parsed: CouponSaveError): string => {
        if (parsed.status === undefined) return t("errors.network");
        if (parsed.status === 404) return t("errors.goneWhileEditing");
        return parsed.otherMessages[0] ?? Object.values(parsed.fieldErrors)[0] ?? t("errors.generic");
    };

    const onSave = async () => {
        const payload = serialize(form);
        setSaveError(null);
        setFieldErrors({});
        try {
            if (isNew) {
                const result = await createMutation.mutateAsync(payload);
                router.push(`/coupons/${result.data.id}`);
                return;
            }
            await updateMutation.mutateAsync(payload);
            setCommitted(form);
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
        } catch (error) {
            const parsed = parseCouponSaveError(error);
            setFieldErrors(parsed.fieldErrors);
            setSaveError(parsed);
            toast.add({
                title: t("errors.saveFailed"),
                description: failureDescription(parsed),
                timeout: 5000,
                data: { tone: "error" },
            });
        }
    };

    const onCancel = () => {
        setForm(committed);
        setFieldErrors({});
        setSaveError(null);
    };

    const onDelete = () => setDeleteOpen(true);

    /** Rejects on failure (after the error toast) so the confirm dialog stays open for a retry. */
    const confirmDelete = async () => {
        if (id === null) return;
        await runWithToast(
            () => deleteMutation.mutateAsync(id),
            { success: tList("feedback.deleted"), error: tList("feedback.deleteFailed") },
            { rethrow: true },
        );
        router.push("/coupons");
    };

    const onExtendExpiry = async (nextDate: string | null) => {
        if (id === null) return;
        await runWithToast(
            () => updateMutation.mutateAsync({ expires_at: nextDate }),
            { success: tList("feedback.expiryUpdated"), error: tList("feedback.expiryFailed") },
            { rethrow: true },
        );
        setForm((prev) => ({ ...prev, expiresAt: nextDate?.slice(0, 10) ?? "" }));
        setCommitted((prev) => ({ ...prev, expiresAt: nextDate?.slice(0, 10) ?? "" }));
        return true;
    };

    /**
     * An existing-coupon URL whose coupon can't be shown — malformed id, 404 (deleted / never
     * existed / other tenant) or a failed load. Never fall through to the form: it would render
     * `EMPTY_FORM` as if editable, and Save would PATCH the id with blank data. A failed
     * background refetch keeps the cached coupon, so it stays on the form rather than flipping here.
     */
    if (!isNew && (!validId || (!isPending && coupon === undefined))) {
        const notFound = !validId || proxyErrorStatus(loadError) === 404;
        return (
            <EmptyState
                icon={notFound ? SearchX : AlertTriangle}
                title={notFound ? t("notFound.title") : t("loadError.title")}
                description={notFound ? t("notFound.description") : t("loadError.description")}
                action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                        {!notFound && (
                            <Button type="button" size="sm" onClick={() => refetch()} isLoading={isRefetching}>
                                <RefreshCw className="me-2 size-4" aria-hidden="true" />
                                {t("loadError.retry")}
                            </Button>
                        )}
                        <Button asChild variant="outline" size="sm">
                            <Link href="/coupons">{t("backToList")}</Link>
                        </Button>
                    </div>
                }
            />
        );
    }

    if (isPending && !isNew) {
        return (
            <div className="flex flex-col gap-6">
                <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
                    <Skeleton className="h-5 w-32" />
                    <div className="grid gap-4 sm:grid-cols-2">
                        {["a", "b", "c", "d"].map((k) => (
                            <div key={k} className="flex flex-col gap-2">
                                <Skeleton className="h-3.5 w-24" />
                                <Skeleton className="h-9 w-full" />
                            </div>
                        ))}
                    </div>
                </div>
                <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
                    <Skeleton className="h-5 w-28" />
                    <div className="grid gap-4 sm:grid-cols-2">
                        {["e", "f"].map((k) => (
                            <div key={k} className="flex flex-col gap-2">
                                <Skeleton className="h-3.5 w-24" />
                                <Skeleton className="h-9 w-full" />
                            </div>
                        ))}
                    </div>
                    <Skeleton className="h-20 w-full" />
                </div>
            </div>
        );
    }

    /** Only claim "available" for a code that was actually checked — never for the coupon's own saved code. */
    const codeAvailable = (isNew || form.code !== committed.code) && codeCheck.data?.available === true;
    const codeBlocking =
        codeCheck.data !== undefined && codeCheck.data.available === false && (isNew || form.code !== committed.code);

    const isTrashed = coupon?.deletedAt !== null && coupon?.deletedAt !== undefined;
    const saving = isNew ? createMutation.isPending : updateMutation.isPending;
    /** The API refuses writes to a trashed coupon (404), so Save is off rather than failing on click. */
    const saveBlocked = codeBlocking || isTrashed;

    const mainSections: SectionSpec[] = [
        {
            id: "general",
            title: t("sections.general"),
            isCollapsible: true,
            body: (
                <GeneralSection
                    {...{
                        form,
                        update,
                        t,
                        errors: fieldErrors,
                        codeAvailable,
                        codeBlocking,
                        codeSuggestion: codeCheck.data?.suggestion ?? null,
                        generateCode,
                        copyCode,
                    }}
                />
            ),
        },
        {
            id: "discount",
            title: t("sections.discount"),
            isCollapsible: true,
            body: <DiscountSection form={form} update={update} t={t} errors={fieldErrors} tList={(key) => tList(key)} />,
        },
        {
            id: "time",
            title: t("sections.time"),
            isCollapsible: true,
            body: <TimeSection form={form} update={update} t={t} errors={fieldErrors} />,
        },
        {
            id: "cart",
            title: t("sections.cart"),
            isCollapsible: true,
            body: <CartSection form={form} update={update} t={t} errors={fieldErrors} />,
        },
        {
            id: "products",
            title: t("sections.products"),
            isCollapsible: true,
            defaultCollapsed: form.productConstraints.include.length === 0 && form.productConstraints.exclude.length === 0,
            body: (
                <IncludeExcludePicker
                    value={form.productConstraints}
                    onChange={(next) => update("productConstraints", next)}
                    labels={{
                        includeTab: t("pickers.includeTab"),
                        excludeTab: t("pickers.excludeTab"),
                        hint: t("pickers.productHint"),
                    }}
                    renderPicker={(ids, setIds) => (
                        <ProductPicker selectedIds={ids} onSelectionChange={setIds} placeholder={t("pickers.addProduct")} />
                    )}
                />
            ),
        },
        {
            id: "categories",
            title: t("sections.categories"),
            isCollapsible: true,
            defaultCollapsed: form.categoryConstraints.include.length === 0 && form.categoryConstraints.exclude.length === 0,
            body: (
                <IncludeExcludePicker
                    value={form.categoryConstraints}
                    onChange={(next) => update("categoryConstraints", next)}
                    labels={{
                        includeTab: t("pickers.includeTab"),
                        excludeTab: t("pickers.excludeTab"),
                        hint: t("pickers.categoryHint"),
                    }}
                    renderPicker={(ids, setIds) => (
                        <CategoryPicker selectedIds={ids} onSelectionChange={setIds} placeholder={t("pickers.addCategory")} />
                    )}
                />
            ),
        },
        {
            id: "brands",
            title: t("sections.brands"),
            isCollapsible: true,
            defaultCollapsed: form.brandConstraints.include.length === 0 && form.brandConstraints.exclude.length === 0,
            body: (
                <IncludeExcludePicker
                    value={form.brandConstraints}
                    onChange={(next) => update("brandConstraints", next)}
                    labels={{
                        includeTab: t("pickers.includeTab"),
                        excludeTab: t("pickers.excludeTab"),
                        hint: t("pickers.brandHint"),
                    }}
                    renderPicker={(ids, setIds) => (
                        <BrandPicker selectedIds={ids} onSelectionChange={setIds} placeholder={t("pickers.addBrand")} />
                    )}
                />
            ),
        },
        {
            id: "emails",
            title: t("sections.emails"),
            isCollapsible: true,
            defaultCollapsed: form.emailRestrictions.length === 0,
            body: <EmailsSection form={form} update={update} t={t} errors={fieldErrors} />,
        },
        {
            id: "usageLimits",
            title: t("sections.usageLimits"),
            isCollapsible: true,
            body: <UsageLimitsSection form={form} update={update} t={t} errors={fieldErrors} />,
        },
    ];

    const sidebarSections: SectionSpec[] = [
        {
            id: "editor-actions",
            title: t("sections.actions"),
            isCollapsible: false,
            isDraggable: false,
            body: (
                <EditorActionsCard
                    dirty={dirty}
                    dirtyCount={dirtyCount}
                    saving={saving}
                    disabled={saveBlocked}
                    isNew={isNew}
                    onSave={onSave}
                    onCancel={onCancel}
                    onDelete={isNew ? undefined : onDelete}
                    labels={{
                        save: isNew ? t("dirtyBar.create") : t("dirtyBar.save"),
                        cancel: t("dirtyBar.cancel"),
                        dirty: (n) => t("dirtyBar.dirty", { count: n }),
                        clean: isNew ? t("dirtyBar.unsaved") : t("dirtyBar.clean"),
                        delete: t("actions.delete"),
                    }}
                />
            ),
        },
    ];

    if (!isNew && coupon !== undefined) {
        sidebarSections.push(
            {
                id: "liveStats",
                title: t("sections.liveStats"),
                isCollapsible: true,
                body: <LiveStatsSection coupon={coupon} locale={locale} t={t} />,
            },
            {
                id: "redemptions",
                title: t("sections.redemptions"),
                isCollapsible: true,
                body: <RedemptionsSection redemptions={redemptions?.data ?? []} locale={locale} t={t} />,
            },
        );
    }

    return (
        <>
            <DetailPageShell
                title={
                    <span className="flex items-center gap-3">
                        {/** One inline box: bare rich-text nodes would each become a flex item, splitting the guillemets off the code. */}
                        <span>{isNew ? t("titleNew") : t.rich("titleEdit", { code: form.code, bdi: ltrIsolate })}</span>
                        {!isNew && coupon !== undefined && (
                            <StatusChip coupon={coupon} t={(key) => tList(`statusBadge.${key}`)} />
                        )}
                    </span>
                }
                subtitle={dirty ? t("dirtyBar.dirty", { count: dirtyCount }) : undefined}
                headerActions={
                    <div className="flex items-center gap-2">
                        <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-2 py-1">
                            <Switch
                                checked={form.status === "active"}
                                onCheckedChange={(checked) => update("status", checked ? "active" : "disabled")}
                                aria-label={t("toggleStatus")}
                            />
                            <span className="text-muted-foreground text-xs">
                                {form.status === "active" ? t("statusActive") : t("statusDisabled")}
                            </span>
                        </div>
                        {!isNew && (
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    render={(props) => (
                                        <Button
                                            {...props}
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            aria-label={t("moreActions")}
                                        >
                                            <MoreHorizontal className="me-2 size-4" aria-hidden="true" />
                                            {t("moreActions")}
                                        </Button>
                                    )}
                                />
                                <DropdownMenuContent align="end" className="w-56">
                                    <DropdownMenuItem onClick={() => setQuickTestOpen(true)}>
                                        {t("actions.quickTest")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => setDuplicateOpen(true)}>
                                        {t("actions.duplicate")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => setExpiryOpen(true)}>
                                        {t("actions.extendExpiry")}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        onClick={onDelete}
                                        className="text-danger hover:bg-danger/10 hover:text-danger"
                                    >
                                        <Trash2 className="me-2 size-4" aria-hidden="true" />
                                        {t("actions.delete")}
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                        {dirty && (
                            <Button type="button" onClick={onSave} disabled={saving || saveBlocked} size="sm">
                                <Save className="me-2 size-4" aria-hidden="true" />
                                {isNew ? t("dirtyBar.create") : t("dirtyBar.save")}
                            </Button>
                        )}
                    </div>
                }
                banner={
                    isTrashed || saveError !== null ? (
                        <div className="flex flex-col gap-3">
                            {isTrashed && (
                                <Card className="border-destructive/40">
                                    <CardContent className="flex items-center justify-between gap-3 py-4 text-sm">
                                        <span className="text-destructive">{t("trashedBanner")}</span>
                                        <Badge variant="outline">{tList("statusBadge.trashed")}</Badge>
                                    </CardContent>
                                </Card>
                            )}
                            {saveError !== null && <SaveErrorBanner error={saveError} t={t} />}
                        </div>
                    ) : null
                }
                mainSections={mainSections}
                sidebarSections={sidebarSections}
                storageKeyPrefix={`admin.coupons.editor.${isNew ? "new" : "edit"}`}
                labels={{
                    grabHandle: t("dnd.grabHandle"),
                    collapse: t("dnd.collapse"),
                    expand: t("dnd.expand"),
                }}
            />

            {!isNew && coupon !== undefined && (
                <>
                    <DuplicateCouponDialog
                        open={duplicateOpen}
                        onOpenChange={setDuplicateOpen}
                        sourceCoupon={coupon}
                        sourcePayload={serialize(committed)}
                    />
                    <ExpirySheet
                        open={expiryOpen}
                        onOpenChange={setExpiryOpen}
                        currentExpiresAt={committed.expiresAt}
                        onApply={onExtendExpiry}
                    />
                    <QuickTestSheet open={quickTestOpen} onOpenChange={setQuickTestOpen} couponId={Number(coupon.id)} />
                    <ConfirmDialog
                        open={deleteOpen}
                        onOpenChange={setDeleteOpen}
                        title={tList("rowActions.deleteConfirm")}
                        description={<bdi dir="ltr">{coupon.code}</bdi>}
                        confirmLabel={tList("rowActions.delete")}
                        cancelLabel={tList("bulk.cancel")}
                        tone="danger"
                        onConfirm={confirmDelete}
                    />
                </>
            )}
        </>
    );
}

function StatusChip({ coupon, t }: { coupon: AdminCoupon; t: (key: string) => string }) {
    if (coupon.deletedAt !== null) return <Badge variant="outline">{t("trashed")}</Badge>;
    if (coupon.expiresAt !== null && new Date(coupon.expiresAt).getTime() < Date.now()) {
        return <Badge variant="destructive">{t("expired")}</Badge>;
    }
    if (coupon.status === "disabled") return <Badge variant="outline">{t("disabled")}</Badge>;
    if (coupon.startsAt !== null && new Date(coupon.startsAt).getTime() > Date.now()) {
        return <Badge variant="secondary">{t("scheduled")}</Badge>;
    }
    return <Badge variant="secondary">{t("active")}</Badge>;
}

interface EditorActionsCardProps {
    dirty: boolean;
    dirtyCount: number;
    saving: boolean;
    disabled: boolean;
    isNew: boolean;
    onSave: () => void;
    onCancel: () => void;
    onDelete?: () => void;
    labels: {
        save: string;
        cancel: string;
        dirty: (count: number) => string;
        clean: string;
        delete: string;
    };
}

/**
 * Sidebar action card — equivalent of the orders detail's `ActionsCard`. Renders the dirty
 * state (and unsaved-field count), the Save + Cancel buttons, and a divider followed by
 * Delete (when editing). Lives at the top of the sidebar so an operator scrolled past the
 * header still has Save in reach without scrolling back.
 */
function EditorActionsCard({
    dirty,
    dirtyCount,
    saving,
    disabled,
    isNew,
    onSave,
    onCancel,
    onDelete,
    labels,
}: EditorActionsCardProps) {
    return (
        <div className="flex flex-col gap-3 text-sm">
            <p className={dirty ? "text-foreground" : "text-muted-foreground"}>
                {dirty ? labels.dirty(dirtyCount) : labels.clean}
            </p>
            <div className="flex flex-col gap-2">
                <Button type="button" onClick={onSave} disabled={saving || disabled || (!dirty && !isNew)} className="w-full">
                    <Save className="me-2 size-4" aria-hidden="true" />
                    {labels.save}
                </Button>
                {dirty && (
                    <Button type="button" variant="outline" onClick={onCancel} disabled={saving} className="w-full">
                        {labels.cancel}
                    </Button>
                )}
            </div>
            {onDelete !== undefined && (
                <>
                    <div className="-mx-4 border-border border-t" />
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={onDelete}
                        className="w-full justify-start text-danger hover:bg-danger/10 hover:text-danger"
                    >
                        <Trash2 className="me-2 size-4" aria-hidden="true" />
                        {labels.delete}
                    </Button>
                </>
            )}
        </div>
    );
}

interface GeneralSectionProps {
    form: FormState;
    update: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
    t: (key: string, values?: Record<string, string | number>) => string;
    errors: CouponFieldErrors;
    codeAvailable: boolean;
    codeBlocking: boolean;
    codeSuggestion: string | null;
    generateCode: () => void;
    copyCode: () => void;
}

function GeneralSection({
    form,
    update,
    t,
    errors,
    codeAvailable,
    codeBlocking,
    codeSuggestion,
    generateCode,
    copyCode,
}: GeneralSectionProps) {
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5 md:col-span-2">
                <Label htmlFor="code">{t("fields.code")}</Label>
                <div className="flex items-center gap-2">
                    <Input
                        id="code"
                        aria-invalid={errors.code !== undefined || undefined}
                        aria-describedby={errors.code !== undefined ? "code-error" : undefined}
                        value={form.code}
                        onChange={(e) => update("code", e.target.value.toUpperCase())}
                        dir="ltr"
                        className="text-start font-mono"
                    />
                    <IconButton type="button" variant="outline" onClick={generateCode} aria-label={t("fields.generate")}>
                        <RefreshCw className="size-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton type="button" variant="outline" onClick={copyCode} aria-label={t("fields.copy")}>
                        <Copy className="size-4" aria-hidden="true" />
                    </IconButton>
                </div>
                <FieldError id="code-error" message={errors.code} />
                {form.code.length >= 2 && (
                    <p
                        className={
                            codeBlocking
                                ? "text-destructive text-xs"
                                : codeAvailable
                                  ? "text-success text-xs"
                                  : "text-muted-foreground text-xs"
                        }
                    >
                        {codeBlocking
                            ? codeSuggestion !== null
                                ? t("codeTakenWithSuggestion", { suggestion: codeSuggestion })
                                : t("codeTaken")
                            : codeAvailable
                              ? t("codeAvailable")
                              : ""}
                    </p>
                )}
            </div>

            <div className="flex flex-col gap-1.5">
                <Label htmlFor="description-fa">{t("fields.descriptionFa")}</Label>
                <Textarea
                    id="description-fa"
                    aria-invalid={errors.descriptionFa !== undefined || undefined}
                    aria-describedby={errors.descriptionFa !== undefined ? "description-fa-error" : undefined}
                    value={form.descriptionFa}
                    onChange={(e) => update("descriptionFa", e.target.value)}
                    rows={3}
                    dir="rtl"
                />
                <FieldError id="description-fa-error" message={errors.descriptionFa} />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="description-en">{t("fields.descriptionEn")}</Label>
                <Textarea
                    id="description-en"
                    aria-invalid={errors.descriptionEn !== undefined || undefined}
                    aria-describedby={errors.descriptionEn !== undefined ? "description-en-error" : undefined}
                    value={form.descriptionEn}
                    onChange={(e) => update("descriptionEn", e.target.value)}
                    rows={3}
                    dir="ltr"
                />
                <FieldError id="description-en-error" message={errors.descriptionEn} />
            </div>
        </div>
    );
}

interface SectionShellProps {
    form: FormState;
    update: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
    t: (key: string, values?: Record<string, string | number>) => string;
    /** Server-side validation messages from the last rejected save, keyed by form field. */
    errors: CouponFieldErrors;
}

function DiscountSection({ form, update, t, errors, tList }: SectionShellProps & { tList: (key: string) => string }) {
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
                {(["percent", "fixed_cart", "fixed_product", "free_shipping"] as CouponDiscountType[]).map((type) => (
                    <Button
                        key={type}
                        type="button"
                        variant={form.discountType === type ? "default" : "outline"}
                        size="sm"
                        onClick={() => update("discountType", type)}
                    >
                        {tList(`discountType.${type}`)}
                    </Button>
                ))}
            </div>
            <FieldError id="discount-type-error" message={errors.discountType} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {form.discountType === "percent" && (
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="amount-percent">{t("fields.amountPercent")}</Label>
                        <Input
                            id="amount-percent"
                            aria-invalid={errors.amountPercent !== undefined || undefined}
                            aria-describedby={errors.amountPercent !== undefined ? "amount-percent-error" : undefined}
                            type="number"
                            step="0.5"
                            min="0"
                            max="100"
                            value={form.amountPercent}
                            onChange={(e) => update("amountPercent", e.target.value)}
                            dir="ltr"
                            className="text-start"
                        />
                        <FieldError id="amount-percent-error" message={errors.amountPercent} />
                    </div>
                )}
                {(form.discountType === "fixed_cart" || form.discountType === "fixed_product") && (
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="amount-minor">{t("fields.amountMinor")}</Label>
                        <MoneyInput
                            id="amount-minor"
                            aria-invalid={errors.amountMinor !== undefined || undefined}
                            aria-describedby={errors.amountMinor !== undefined ? "amount-minor-error" : undefined}
                            valueMinor={minorOrNull(form.amountMinor)}
                            onChangeMinor={(next) => update("amountMinor", next === null ? "" : String(next))}
                            nullable
                        />
                        <FieldError id="amount-minor-error" message={errors.amountMinor} />
                    </div>
                )}
                {form.discountType === "free_shipping" && (
                    <p className="text-muted-foreground text-sm md:col-span-2">{t("fields.freeShippingOnly")}</p>
                )}
                {/** The free-shipping type already grants it; the extra toggle only makes sense on the other types. */}
                {form.discountType !== "free_shipping" && (
                    <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/30 px-3 py-2 md:col-span-2">
                        <div className="flex flex-col">
                            <span className="font-medium text-sm">{t("fields.freeShipping")}</span>
                            <span className="text-muted-foreground text-xs">{t("fields.freeShippingHint")}</span>
                        </div>
                        <Switch checked={form.freeShipping} onCheckedChange={(checked) => update("freeShipping", checked)} />
                    </div>
                )}
            </div>
        </div>
    );
}

function TimeSection({ form, update, t, errors }: SectionShellProps) {
    const setExpiryRelative = (days: number) => {
        const next = new Date();
        next.setDate(next.getDate() + days);
        update("expiresAt", next.toISOString().slice(0, 10));
    };
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
                <IsoDateField
                    label={t("fields.startsAt")}
                    value={form.startsAt}
                    onChange={(next) => update("startsAt", next)}
                    aria-invalid={errors.startsAt !== undefined || undefined}
                    aria-describedby={errors.startsAt !== undefined ? "starts-at-error" : undefined}
                />
                <FieldError id="starts-at-error" message={errors.startsAt} />
            </div>
            <div className="flex flex-col gap-1.5">
                <IsoDateField
                    label={t("fields.expiresAt")}
                    value={form.expiresAt}
                    onChange={(next) => update("expiresAt", next)}
                    aria-invalid={errors.expiresAt !== undefined || undefined}
                    aria-describedby={errors.expiresAt !== undefined ? "expires-at-error" : undefined}
                />
                <FieldError id="expires-at-error" message={errors.expiresAt} />
            </div>
            <div className="flex flex-wrap gap-2 md:col-span-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setExpiryRelative(1)}>
                    {t("fields.preset24h")}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setExpiryRelative(7)}>
                    {t("fields.preset7d")}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setExpiryRelative(30)}>
                    {t("fields.preset30d")}
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                        const end = new Date();
                        end.setMonth(end.getMonth() + 1, 0);
                        update("expiresAt", end.toISOString().slice(0, 10));
                    }}
                >
                    {t("fields.presetEndOfMonth")}
                </Button>
            </div>
        </div>
    );
}

/** Form money fields hold BASE-minor amounts as strings; `""` is "no value". */
function minorOrNull(value: string): number | null {
    if (value.trim() === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function CartSection({ form, update, t, errors }: SectionShellProps) {
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="min-amount">{t("fields.minimumAmount")}</Label>
                <MoneyInput
                    id="min-amount"
                    aria-invalid={errors.minimumAmount !== undefined || undefined}
                    aria-describedby={errors.minimumAmount !== undefined ? "min-amount-error" : undefined}
                    valueMinor={minorOrNull(form.minimumAmount)}
                    onChangeMinor={(next) => update("minimumAmount", next === null ? "" : String(next))}
                    nullable
                />
                <FieldError id="min-amount-error" message={errors.minimumAmount} />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="max-amount">{t("fields.maximumAmount")}</Label>
                <MoneyInput
                    id="max-amount"
                    aria-invalid={errors.maximumAmount !== undefined || undefined}
                    aria-describedby={errors.maximumAmount !== undefined ? "max-amount-error" : undefined}
                    valueMinor={minorOrNull(form.maximumAmount)}
                    onChangeMinor={(next) => update("maximumAmount", next === null ? "" : String(next))}
                    nullable
                />
                <FieldError id="max-amount-error" message={errors.maximumAmount} />
            </div>
            <div className="flex flex-col gap-1.5 md:col-span-2">
                <Label htmlFor="limit-x">{t("fields.limitUsageToXItems")}</Label>
                <Input
                    id="limit-x"
                    aria-invalid={errors.limitUsageToXItems !== undefined || undefined}
                    aria-describedby={errors.limitUsageToXItems !== undefined ? "limit-x-error" : undefined}
                    type="number"
                    min="0"
                    value={form.limitUsageToXItems}
                    onChange={(e) => update("limitUsageToXItems", e.target.value)}
                    placeholder={t("fields.allItems")}
                />
                <FieldError id="limit-x-error" message={errors.limitUsageToXItems} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/30 px-3 py-2 md:col-span-2">
                <div className="flex flex-col">
                    <span className="font-medium text-sm">{t("fields.individualUse")}</span>
                    <span className="text-muted-foreground text-xs">{t("fields.individualUseHint")}</span>
                </div>
                <Switch checked={form.individualUse} onCheckedChange={(checked) => update("individualUse", checked)} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/30 px-3 py-2 md:col-span-2">
                <div className="flex flex-col">
                    <span className="font-medium text-sm">{t("fields.excludeSaleItems")}</span>
                    <span className="text-muted-foreground text-xs">{t("fields.excludeSaleItemsHint")}</span>
                </div>
                <Switch checked={form.excludeSaleItems} onCheckedChange={(checked) => update("excludeSaleItems", checked)} />
            </div>
        </div>
    );
}

function EmailsSection({ form, update, t, errors }: SectionShellProps) {
    const [draft, setDraft] = useState("");
    const addOne = () => {
        const trimmed = draft.trim();
        if (trimmed.length === 0 || form.emailRestrictions.includes(trimmed)) return;
        update("emailRestrictions", [...form.emailRestrictions, trimmed]);
        setDraft("");
    };
    return (
        <div className="flex flex-col gap-3">
            <p className="text-muted-foreground text-sm">{t("fields.emailsHint")}</p>
            <div className="flex flex-wrap gap-1.5">
                {form.emailRestrictions.map((email) => (
                    <Badge key={email} variant="secondary" className="gap-1">
                        <span dir="ltr">{email}</span>
                        <button
                            type="button"
                            aria-label={t("fields.emailsRemove")}
                            onClick={() =>
                                update(
                                    "emailRestrictions",
                                    form.emailRestrictions.filter((e) => e !== email),
                                )
                            }
                            className="ms-1 text-muted-foreground hover:text-foreground"
                        >
                            ×
                        </button>
                    </Badge>
                ))}
            </div>
            <div className="flex items-center gap-2">
                <Input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            e.preventDefault();
                            addOne();
                        }
                    }}
                    placeholder="user@example.com"
                    dir="ltr"
                    aria-label={t("fields.emailsAdd")}
                    aria-invalid={errors.emailRestrictions !== undefined || undefined}
                    aria-describedby={errors.emailRestrictions !== undefined ? "emails-error" : undefined}
                />
                <Button type="button" variant="outline" onClick={addOne} disabled={draft.trim().length === 0}>
                    {t("fields.emailsAdd")}
                </Button>
            </div>
            <FieldError id="emails-error" message={errors.emailRestrictions} />
        </div>
    );
}

function UsageLimitsSection({ form, update, t, errors }: SectionShellProps) {
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="usage-global">{t("fields.usageLimitGlobal")}</Label>
                <Input
                    id="usage-global"
                    aria-invalid={errors.usageLimitGlobal !== undefined || undefined}
                    aria-describedby={errors.usageLimitGlobal !== undefined ? "usage-global-error" : undefined}
                    type="number"
                    min="0"
                    value={form.usageLimitGlobal}
                    onChange={(e) => update("usageLimitGlobal", e.target.value)}
                    placeholder={t("fields.unlimited")}
                />
                <FieldError id="usage-global-error" message={errors.usageLimitGlobal} />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="usage-per-user">{t("fields.usageLimitPerUser")}</Label>
                <Input
                    id="usage-per-user"
                    aria-invalid={errors.usageLimitPerUser !== undefined || undefined}
                    aria-describedby={errors.usageLimitPerUser !== undefined ? "usage-per-user-error" : undefined}
                    type="number"
                    min="0"
                    value={form.usageLimitPerUser}
                    onChange={(e) => update("usageLimitPerUser", e.target.value)}
                    placeholder={t("fields.unlimited")}
                />
                <FieldError id="usage-per-user-error" message={errors.usageLimitPerUser} />
            </div>
        </div>
    );
}

/** Inline server validation message under a field; renders nothing when the field is clean. */
function FieldError({ id, message }: { id: string; message: string | undefined }) {
    if (message === undefined) return null;
    return (
        <p id={id} className="text-destructive text-xs">
            {message}
        </p>
    );
}

/**
 * Summary of the last rejected save, above the sections: field errors are already inline, so this
 * says how many fields need attention and lists anything that has no input to sit under
 * (constraint pickers, domain errors). Falls back to network / generic copy when the server said
 * nothing readable (5xx bodies are never shown).
 */
function SaveErrorBanner({
    error,
    t,
}: {
    error: CouponSaveError;
    t: (key: string, values?: Record<string, string | number>) => string;
}) {
    const fieldCount = Object.keys(error.fieldErrors).length;
    let fallback: string | null = null;
    if (error.status === undefined) fallback = t("errors.network");
    else if (error.status === 404) fallback = t("errors.goneWhileEditing");
    else if (!hasDetail(error)) fallback = t("errors.generic");
    return (
        <Card role="alert" className="border-destructive/40">
            <CardContent className="flex items-start gap-3 py-4 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium text-destructive">{t("errors.saveFailed")}</span>
                    {fieldCount > 0 && <span>{t("errors.fieldsNeedAttention", { count: fieldCount })}</span>}
                    {fallback !== null && <span>{fallback}</span>}
                    {fallback === null && error.otherMessages.length > 0 && (
                        <ul className="list-disc ps-5">
                            {error.otherMessages.map((message) => (
                                <li key={message}>{message}</li>
                            ))}
                        </ul>
                    )}
                </div>
            </CardContent>
        </Card>
    );
}

function LiveStatsSection({
    coupon,
    locale,
    t,
}: {
    coupon: AdminCoupon;
    locale: Locale;
    t: (key: string, values?: Record<string, string | number>) => string;
}) {
    return (
        <div className="flex flex-col gap-3">
            <StatRow label={t("stats.usageCount")} value={formatNumber(coupon.usageCount, locale)} />
            <StatRow label={t("stats.recent7d")} value={formatNumber(coupon.recentRedemptions7d, locale)} />
            <StatRow
                label={t("stats.limit")}
                value={coupon.usageLimitGlobal === null ? "∞" : formatNumber(coupon.usageLimitGlobal, locale)}
            />
            <StatRow
                label={t("stats.perUser")}
                value={coupon.usageLimitPerUser === null ? "∞" : formatNumber(coupon.usageLimitPerUser, locale)}
            />
            {coupon.usageLimitGlobal !== null && coupon.usageLimitGlobal > 0 && (
                <Progress value={Math.min(100, (coupon.usageCount / coupon.usageLimitGlobal) * 100)} className="h-2" />
            )}
        </div>
    );
}

function StatRow({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{label}</span>
            <span className="font-medium tabular-nums">{value}</span>
        </div>
    );
}

function RedemptionsSection({
    redemptions,
    locale,
    t,
}: {
    redemptions: { id: number; email: string | null; customer_id: number | null; redeemed_at: string; discount_minor: number }[];
    locale: Locale;
    t: (key: string, values?: Record<string, string | number>) => string;
}) {
    if (redemptions.length === 0) {
        return <span className="text-muted-foreground text-sm">{t("redemptionsEmpty")}</span>;
    }
    return (
        <div className="flex flex-col gap-2 text-sm">
            {redemptions.map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-3 border-border border-b pb-2 last:border-b-0">
                    <div className="flex min-w-0 flex-col">
                        <span className="truncate text-xs">{row.email ?? `#${row.customer_id ?? "—"}`}</span>
                        <span className="text-muted-foreground text-xs">{formatRelativeTime(row.redeemed_at, locale)}</span>
                    </div>
                    <span className="text-xs tabular-nums">{formatMoney(row.discount_minor, locale)}</span>
                </div>
            ))}
        </div>
    );
}
