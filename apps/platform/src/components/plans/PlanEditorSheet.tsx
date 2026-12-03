"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { ConsoleSelect } from "#/components/ConsoleSelect";
import { MoneyInput } from "#/components/MoneyInput";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { Lock, Plus, Trash2 } from "#/icons";
import { fieldErrors, serverCode, serverErrorWithCode, serverMessage } from "#/lib/errors";
import { formatMoneyExact } from "#/lib/format";
import { type PlanInput, useSavePlan } from "#/lib/queries";
import { SheetFrame, SheetLoading, SheetNotFound, useCloseSheet, useSheetGuard } from "#/lib/sheets";
import type { Plan } from "#/lib/types";

import { planEditorSheet } from "./plan-editor-sheet-definition";

const KNOWN_LIMITS = ["max_products", "max_orders_per_month", "max_storage_bytes"] as const;
type KnownLimit = (typeof KNOWN_LIMITS)[number];
const MB = 1024 ** 2;
const GB = 1024 ** 3;

interface Draft {
    key: string;
    name: string;
    description: string;
    monthly: number;
    yearly: number;
    setupFee: number;
    trialDays: number;
    dbTier: "shared" | "dedicated";
    isDefault: boolean;
    /** `null` = unlimited (key omitted from `limits`). */
    caps: Record<KnownLimit, number | null>;
    storageUnit: "MB" | "GB";
    /** Stored byte cap as loaded; re-sent verbatim unless the operator edits storage (avoids MB rounding drift). */
    storageBytes: number | null;
    storageTouched: boolean;
    custom: Array<{ id: number; key: string; value: number }>;
}

function draftFrom(plan: Plan | null, duplicate: boolean): Draft {
    const limits = (plan?.limits ?? {}) as Record<string, number>;
    const storage = limits.max_storage_bytes;
    const unit: "MB" | "GB" = typeof storage === "number" && storage > 0 && storage % GB !== 0 && storage < 10 * GB ? "MB" : "GB";
    let nextId = 0;
    return {
        key: plan && !duplicate ? plan.key : plan ? `${plan.key}-copy` : "",
        name: plan ? plan.name : "",
        description: plan?.description ?? "",
        monthly: plan?.monthly_price ?? 0,
        yearly: plan?.yearly_price ?? 0,
        setupFee: plan?.setup_fee ?? 0,
        trialDays: plan?.trial_days ?? 0,
        dbTier: (plan?.db_tier as "shared" | "dedicated") ?? "shared",
        isDefault: plan && !duplicate ? plan.is_default : false,
        caps: {
            max_products: limits.max_products ?? null,
            max_orders_per_month: limits.max_orders_per_month ?? null,
            max_storage_bytes: typeof storage === "number" ? storage / (unit === "GB" ? GB : MB) : null,
        },
        storageUnit: unit,
        storageBytes: typeof storage === "number" ? storage : null,
        storageTouched: false,
        custom: Object.entries(limits)
            .filter(([k]) => !(KNOWN_LIMITS as readonly string[]).includes(k))
            .map(([key, value]) => ({ id: nextId++, key, value })),
    };
}

function toInput(draft: Draft, creating: boolean): PlanInput {
    const limits: Record<string, number> = {};
    for (const key of KNOWN_LIMITS) {
        const cap = draft.caps[key];
        if (cap === null) continue;
        if (key === "max_storage_bytes") {
            limits[key] =
                !draft.storageTouched && draft.storageBytes !== null
                    ? draft.storageBytes
                    : Math.round(cap * (draft.storageUnit === "GB" ? GB : MB));
            continue;
        }
        limits[key] = cap;
    }
    for (const row of draft.custom) if (row.key.trim()) limits[row.key.trim()] = row.value;
    return {
        ...(creating ? { key: draft.key.trim() } : {}),
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        monthly_price: draft.monthly,
        yearly_price: draft.yearly,
        setup_fee: draft.setupFee,
        trial_days: draft.trialDays,
        db_tier: draft.dbTier,
        is_default: draft.isDefault,
        limits,
    };
}

interface PlanEditorProps {
    /** Existing plan to edit (or the source when duplicating); `null` creates a blank plan. */
    plan: Plan | null;
    duplicate?: boolean;
}

/**
 * Content of the `?sheets=plans.editor~<new|id|dup:id>` layer. The plans page hands it the loaded
 * plans; the editor waits for them so an edit / duplicate draft seeds from real data, and a plan that
 * is not there says so.
 */
export function PlanEditorSheet({ plans }: { plans: readonly Plan[] | undefined }): ReactNode {
    const target = planEditorSheet.useParams();
    if (target === null) return <SheetNotFound />;
    if (target.mode === "new") return <PlanEditor plan={null} />;
    if (plans === undefined) return <SheetLoading />;
    const plan = plans.find((row) => row.id === target.id);
    if (plan === undefined) return <SheetNotFound />;
    return <PlanEditor key={`${target.mode}:${plan.id}`} plan={plan} duplicate={target.mode === "dup"} />;
}

/**
 * Plan editor (§6.7) in a URL-synced sheet: identity, pricing (toman in, Rial stored), the four known
 * caps with "unlimited" toggles plus preserved custom limit keys, DB tier, and the default flag. A
 * DB-tier change on a plan that shops use goes through an explicit confirmation (also when the server
 * answers `E_DB_TIER_CONFIRM_REQUIRED`); closing with unsaved edits asks first. The parent re-keys
 * this component per plan so the draft always seeds from fresh data.
 */
function PlanEditor({ plan, duplicate = false }: PlanEditorProps) {
    const closeSheet = useCloseSheet();
    const onOpenChange = (_open: false) => closeSheet({ discard: true });
    const t = useTranslations("Plans");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const save = useSavePlan();
    const creating = plan === null || duplicate;
    const [initial] = useState(() => draftFrom(plan, duplicate));
    const [draft, setDraft] = useState<Draft>(initial);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [tierConfirm, setTierConfirm] = useState<number | null>(null);
    const [discardOpen, setDiscardOpen] = useState(false);

    const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
    const tierChanged = !creating && plan !== null && draft.dbTier !== plan.db_tier;
    const priceChanged =
        !creating && plan !== null && (draft.monthly !== plan.monthly_price || draft.yearly !== plan.yearly_price);

    function set<K extends keyof Draft>(key: K, value: Draft[K]) {
        setDraft((d) => ({ ...d, [key]: value }));
    }

    function setCap(key: KnownLimit, value: number | null) {
        setDraft((d) => ({
            ...d,
            caps: { ...d.caps, [key]: value },
            storageTouched: d.storageTouched || key === "max_storage_bytes",
        }));
    }

    function submit(confirmTier: boolean) {
        setFormError(null);
        const input = { ...toInput(draft, creating), ...(confirmTier ? { confirm_db_tier_change: true } : {}) };
        return save.mutateAsync({ id: creating ? undefined : plan?.id, input }).then(
            () => onOpenChange(false),
            (err: unknown) => {
                const tierConflict = serverErrorWithCode(err, "E_DB_TIER_CONFIRM_REQUIRED");
                if (tierConflict) {
                    setTierConfirm(Number(tierConflict.tenant_count ?? 0));
                    return;
                }
                const fields = fieldErrors(err);
                setErrors(fields);
                if (Object.keys(fields).length === 0) setFormError(serverMessage(err) ?? serverCode(err) ?? tc("error"));
                throw err;
            },
        );
    }

    function onSubmit(e: FormEvent) {
        e.preventDefault();
        if (tierChanged && (plan?.tenant_count ?? 0) > 0) {
            setTierConfirm(plan?.tenant_count ?? 0);
            return;
        }
        submit(false).catch(() => undefined);
    }

    /**
     * The layer asks this guard before it closes (Esc, the scrim, ×, «انصراف»): with unsaved edits the
     * discard question answers it.
     */
    const dirtyRef = useRef(false);
    useEffect(() => {
        dirtyRef.current = dirty && !save.isPending;
    });
    const answerRef = useRef<((discard: boolean) => void) | null>(null);
    const guard = useMemo(
        () => ({
            confirm: () => {
                if (!dirtyRef.current) return Promise.resolve(true);
                setDiscardOpen(true);
                return new Promise<boolean>((resolve) => {
                    answerRef.current = resolve;
                });
            },
            leave: async (navigate: () => void) => navigate(),
        }),
        [],
    );
    useSheetGuard(guard);
    const answer = (discard: boolean) => {
        setDiscardOpen(false);
        answerRef.current?.(discard);
        answerRef.current = null;
    };

    const monthlyEquivalent = draft.yearly > 0 ? Math.round(draft.yearly / 12) : 0;
    const discount = draft.monthly > 0 && draft.yearly > 0 ? Math.round((1 - draft.yearly / (12 * draft.monthly)) * 100) : null;

    return (
        <>
            <SheetFrame
                title={creating ? t("newPlan") : t("editPlan", { name: plan?.name ?? "" })}
                footer={
                    <div className="flex items-center justify-end gap-2">
                        <Button variant="outline" onClick={() => closeSheet()}>
                            {tc("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            type="submit"
                            form="plan-editor"
                            disabled={!dirty && !creating}
                            isLoading={save.isPending}
                        >
                            {tc("save")}
                        </Button>
                    </div>
                }
            >
                <form id="plan-editor" onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
                    <Section title={t("sectionIdentity")}>
                        <Field id="plan-name" label={t("name")} error={errors.name}>
                            <Input
                                id="plan-name"
                                value={draft.name}
                                maxLength={120}
                                onChange={(e) => set("name", e.target.value)}
                            />
                        </Field>
                        <Field id="plan-key" label={t("key")} error={errors.key}>
                            {creating ? (
                                <Input
                                    id="plan-key"
                                    dir="ltr"
                                    className="font-mono"
                                    value={draft.key}
                                    onChange={(e) => set("key", e.target.value.toLowerCase())}
                                    placeholder="growth"
                                />
                            ) : (
                                <div
                                    className="flex h-9 items-center gap-2 rounded-md border border-input bg-muted px-3 font-mono text-muted-foreground text-sm"
                                    dir="ltr"
                                >
                                    <Lock className="size-3.5" aria-hidden="true" />
                                    {draft.key}
                                </div>
                            )}
                        </Field>
                        <Field id="plan-description" label={t("description")} error={errors.description}>
                            <Textarea
                                id="plan-description"
                                rows={2}
                                maxLength={300}
                                value={draft.description}
                                onChange={(e) => set("description", e.target.value)}
                            />
                        </Field>
                    </Section>

                    <Section title={t("sectionPricing")}>
                        <Field id="plan-monthly" label={t("monthly")} error={errors.monthly_price}>
                            <MoneyInput id="plan-monthly" value={draft.monthly} onValueChange={(v) => set("monthly", v)} />
                        </Field>
                        <Field id="plan-yearly" label={t("yearly")} error={errors.yearly_price}>
                            <MoneyInput id="plan-yearly" value={draft.yearly} onValueChange={(v) => set("yearly", v)} />
                            {draft.yearly > 0 || draft.monthly > 0 ? (
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    {draft.yearly > 0 ? (
                                        <span className="text-muted-foreground">
                                            {t("yearlyHelper", {
                                                monthly: formatMoneyExact(monthlyEquivalent, locale),
                                                discount: discount ?? 0,
                                            })}
                                        </span>
                                    ) : null}
                                    {draft.monthly > 0 ? (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="xs"
                                            onClick={() => set("yearly", draft.monthly * 10)}
                                        >
                                            {t("twoMonthsFree")}
                                        </Button>
                                    ) : null}
                                </div>
                            ) : null}
                        </Field>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field id="plan-setup" label={t("setupFee")} error={errors.setup_fee}>
                                <MoneyInput id="plan-setup" value={draft.setupFee} onValueChange={(v) => set("setupFee", v)} />
                            </Field>
                            <Field id="plan-trial" label={t("trialDays")} error={errors.trial_days}>
                                <NumberField
                                    id="plan-trial"
                                    value={draft.trialDays}
                                    min={0}
                                    max={90}
                                    onValueChange={(v) => set("trialDays", Math.min(90, Math.max(0, Number(v ?? 0))))}
                                />
                            </Field>
                        </div>
                        {priceChanged ? <p className="text-muted-foreground text-xs">{t("priceChangeNote")}</p> : null}
                    </Section>

                    <Section title={t("sectionLimits")}>
                        {KNOWN_LIMITS.map((key) => (
                            <LimitRow
                                key={key}
                                label={t(`limit_${key}`)}
                                unlimitedLabel={t("unlimited")}
                                value={draft.caps[key]}
                                onChange={(v) => setCap(key, v)}
                                unit={
                                    key === "max_storage_bytes" ? (
                                        <ConsoleSelect
                                            ariaLabel={t("storageUnit")}
                                            className="w-20"
                                            value={draft.storageUnit}
                                            onValueChange={(v) =>
                                                setDraft((d) => ({ ...d, storageUnit: v as "MB" | "GB", storageTouched: true }))
                                            }
                                            options={[
                                                { value: "MB", label: "MB" },
                                                { value: "GB", label: "GB" },
                                            ]}
                                        />
                                    ) : null
                                }
                            />
                        ))}
                        {errors.limits ? <span className="text-danger text-xs">{errors.limits}</span> : null}
                        <details className="rounded-md border border-border p-3" open={draft.custom.length > 0}>
                            <summary className="cursor-pointer text-sm">{t("customLimits")}</summary>
                            <div className="mt-3 flex flex-col gap-2">
                                {draft.custom.map((row) => (
                                    <div key={row.id} className="flex items-center gap-2">
                                        <Input
                                            dir="ltr"
                                            className="font-mono"
                                            aria-label={t("customKey")}
                                            placeholder="max_coupons"
                                            value={row.key}
                                            onChange={(e) =>
                                                set(
                                                    "custom",
                                                    draft.custom.map((r) =>
                                                        r.id === row.id ? { ...r, key: e.target.value.toLowerCase() } : r,
                                                    ),
                                                )
                                            }
                                        />
                                        <NumberField
                                            value={row.value}
                                            min={0}
                                            className="w-32"
                                            onValueChange={(v) =>
                                                set(
                                                    "custom",
                                                    draft.custom.map((r) =>
                                                        r.id === row.id ? { ...r, value: Math.max(0, Number(v ?? 0)) } : r,
                                                    ),
                                                )
                                            }
                                        />
                                        <IconButton
                                            type="button"
                                            variant="ghost"
                                            tone="danger"
                                            aria-label={t("removeLimit")}
                                            onClick={() =>
                                                set(
                                                    "custom",
                                                    draft.custom.filter((r) => r.id !== row.id),
                                                )
                                            }
                                        >
                                            <Trash2 className="size-4" aria-hidden="true" />
                                        </IconButton>
                                    </div>
                                ))}
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="self-start"
                                    onClick={() =>
                                        set("custom", [
                                            ...draft.custom,
                                            { id: Math.max(0, ...draft.custom.map((r) => r.id)) + 1, key: "", value: 0 },
                                        ])
                                    }
                                >
                                    <Plus className="size-4" aria-hidden="true" />
                                    {t("addLimit")}
                                </Button>
                            </div>
                        </details>
                    </Section>

                    <Section title={t("sectionInfra")}>
                        <RadioGroup value={draft.dbTier} onValueChange={(v) => set("dbTier", v as "shared" | "dedicated")}>
                            <RadioCard value="shared">
                                <span className="flex flex-col">
                                    <span className="font-medium text-sm">{t("shared")}</span>
                                    <span className="text-muted-foreground text-xs">{t("sharedHint")}</span>
                                </span>
                            </RadioCard>
                            <RadioCard value="dedicated">
                                <span className="flex flex-col">
                                    <span className="font-medium text-sm">{t("dedicated")}</span>
                                    <span className="text-muted-foreground text-xs">{t("dedicatedHint")}</span>
                                </span>
                            </RadioCard>
                        </RadioGroup>
                    </Section>

                    <Section title={t("sectionDefault")}>
                        <label className="flex items-center gap-2 text-sm">
                            <Switch
                                checked={draft.isDefault}
                                disabled={Boolean(plan?.archived_at) && !duplicate}
                                onCheckedChange={(v) => set("isDefault", v)}
                            />
                            {t("defaultForNewShops")}
                        </label>
                        {errors.is_default ? <span className="text-danger text-xs">{errors.is_default}</span> : null}
                    </Section>

                    {formError ? (
                        <p role="alert" className="text-danger text-sm">
                            {formError}
                        </p>
                    ) : null}
                </form>
            </SheetFrame>

            <OverlayTarget target={tierConfirm}>
                {(count, { open: confirmOpen }) => (
                    <ConfirmDialog
                        open={confirmOpen}
                        onOpenChange={(next) => {
                            if (!next) setTierConfirm(null);
                        }}
                        title={t("tierConfirmTitle")}
                        description={t("tierConfirmBody", { name: draft.name || plan?.name || "", count })}
                        confirmLabel={t("tierConfirm")}
                        cancelLabel={tc("cancel")}
                        tone="warning"
                        onConfirm={() => submit(true)}
                    />
                )}
            </OverlayTarget>
            <ConfirmDialog
                open={discardOpen}
                onOpenChange={(next) => {
                    if (!next) answer(false);
                }}
                title={t("discardTitle")}
                description={t("discardBody")}
                confirmLabel={t("discard")}
                cancelLabel={t("keepEditing")}
                tone="danger"
                onConfirm={() => answer(true)}
            />
        </>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-3">
            <h3 className="border-border-subtle border-b pb-2 font-semibold text-sm">{title}</h3>
            {children}
        </section>
    );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            {children}
            {error ? (
                <span role="alert" className="text-danger text-xs">
                    {error}
                </span>
            ) : null}
        </div>
    );
}

function LimitRow({
    label,
    unlimitedLabel,
    value,
    onChange,
    unit,
}: {
    label: string;
    unlimitedLabel: string;
    value: number | null;
    onChange: (next: number | null) => void;
    unit?: ReactNode;
}) {
    const unlimited = value === null;
    return (
        <div className="flex flex-wrap items-center gap-3">
            <span className="min-w-36 text-sm">{label}</span>
            <NumberField
                className="w-36"
                value={unlimited ? null : value}
                nullable
                min={0}
                disabled={unlimited}
                onValueChange={(v) => onChange(Math.max(0, Number(v ?? 0)))}
            />
            {unit}
            <label className="ms-auto flex items-center gap-2 text-muted-foreground text-xs">
                <Switch checked={unlimited} onCheckedChange={(v) => onChange(v ? null : 0)} />
                {unlimitedLabel}
            </label>
        </div>
    );
}
