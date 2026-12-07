"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { DocumentPageSkeleton } from "#/components/page-skeletons";
import { PageHeader } from "#/components/PageHeader";
import { LeaveGuard } from "#/components/record/leave-guard";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { EmptyState } from "#/components/ui/empty-state";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Switch } from "#/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Info } from "#/icons";
import { formatDateTime } from "#/lib/format";
import {
    AI_BUDGET_ROLES,
    type AiBudgetRole,
    type AiPolicyDetail,
    type AiPolicyPatch,
    type AiStaffMode,
    useAiPolicy,
    useUpdateAiPolicy,
} from "#/lib/queries/ai";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { useRefusal } from "#/lib/shop/shop-context";
import { AiSectionTabs } from "#/views/ai/ai-section-tabs";

import {
    BUDGET_METRICS,
    type BudgetMetric,
    type BudgetProblem,
    type BudgetTable,
    budgetProblems,
    budgetsPatch,
    budgetUnit,
    copyTable,
    hostsText,
    isDefaultTable,
    MEDIA_HOSTS_MAX,
    parseHosts,
    sameHosts,
} from "./policy-model";

type UnverifiedMode = AiPolicyDetail["unverified_clients"];

const STAFF_MODES: readonly AiStaffMode[] = ["off", "read", "read_write"];
const UNVERIFIED_MODES: readonly UnverifiedMode[] = ["off", "owners_admins", "all"];

/**
 * The owner's AI policy (`docs/mcp.md` §4.4, §7.1, §7.4–§7.6): the kill switch, what staff may do,
 * who may connect apps Raayti has not verified, whether an admin may approve their own requests,
 * the hosts AI apps may import images from, and the daily budgets per role. Every member reads it;
 * only the owner (`ai.policy`) changes it. Switches and segments settle-then-persist (one PATCH once
 * the owner stops changing them); the host list and the budgets save with the header's button, and
 * the leave guard asks before unsaved host or budget edits are dropped.
 */
export function AiPolicyView() {
    const t = useTranslations("ai.policy");
    const policy = useAiPolicy();

    if (policy.isPending) return <DocumentPageSkeleton />;
    if (policy.isError || policy.data === undefined) {
        return (
            <div className="flex flex-col gap-6">
                <PageHeader title={t("title")} subtitle={t("subtitle")} />
                <AiSectionTabs />
                <EmptyState
                    size="page"
                    title={t("loadFailed")}
                    action={
                        <Button size="sm" onClick={() => void policy.refetch()}>
                            {t("retry")}
                        </Button>
                    }
                />
            </div>
        );
    }
    return <PolicyEditor policy={policy.data} />;
}

function PolicyEditor({ policy }: { policy: AiPolicyDetail }) {
    const t = useTranslations("ai.policy");
    const roles = useTranslations("Roles");
    const locale = useLocale() as Locale;
    const refusal = useRefusal("ai.policy");
    const readOnly = refusal !== null;
    const update = useUpdateAiPolicy();
    const [hostsDraft, setHostsDraft] = useState<string | null>(null);
    const [budgetDraft, setBudgetDraft] = useState<BudgetTable | null>(null);
    const [saving, setSaving] = useState(false);

    const parsedHosts = parseHosts(hostsDraft ?? hostsText(policy.media_import_hosts));
    const table = budgetDraft ?? policy.budgets;
    const problems = budgetProblems(table);
    const hostsChanged = hostsDraft !== null && !sameHosts(parsedHosts.hosts, policy.media_import_hosts);
    const budgetChanges = budgetDraft === null ? undefined : budgetsPatch(policy.budgets, budgetDraft);
    const dirty = hostsChanged || budgetChanges !== undefined;
    const invalid = parsedHosts.problem !== null || problems.size > 0;

    const save = async () => {
        if (!dirty || invalid) return;
        const body: AiPolicyPatch = {
            ...(hostsChanged ? { media_import_hosts: parsedHosts.hosts } : {}),
            ...(budgetChanges !== undefined ? { budgets: budgetChanges } : {}),
        };
        setSaving(true);
        try {
            await update.mutateAsync(body);
            setHostsDraft(null);
            setBudgetDraft(null);
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
        } catch (failure) {
            toast.add({ title: proxyErrorMessage(failure) ?? t("saveFailed"), timeout: 5000, data: { tone: "error" } });
        } finally {
            setSaving(false);
        }
    };

    const setCell = (role: AiBudgetRole, metric: BudgetMetric, value: number | null) => {
        const next = copyTable(table);
        next[role][metric] = value ?? 0;
        setBudgetDraft(next);
    };

    return (
        <LeaveGuard when={dirty && !saving}>
            <div className="flex flex-col gap-6">
                <PageHeader
                    title={t("title")}
                    subtitle={
                        policy.updated_at === null
                            ? t("neverSaved")
                            : t("updated", {
                                  time: formatDateTime(policy.updated_at, locale),
                                  member: policy.updated_by?.name ?? t("someone"),
                              })
                    }
                    actions={
                        dirty ? (
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                    setHostsDraft(null);
                                    setBudgetDraft(null);
                                }}
                                disabled={saving}
                            >
                                {t("discard")}
                            </Button>
                        ) : undefined
                    }
                    primaryAction={
                        readOnly ? undefined : (
                            <Button
                                variant="primary"
                                size="sm"
                                disabled={!dirty || invalid || saving}
                                isLoading={saving}
                                onClick={() => void save()}
                                data-testid="ai-policy-save"
                            >
                                {t("save")}
                            </Button>
                        )
                    }
                />
                <AiSectionTabs />
                {readOnly && (
                    <p className="flex items-start gap-2 rounded-lg bg-inset px-3 py-2.5 text-ui">
                        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span>{t("readOnly", { role: roles(refusal) })}</span>
                    </p>
                )}
                <Card title={t("access.title")} description={t("access.description")}>
                    <SettingRowGroup>
                        <SwitchSetting
                            id="ai-policy-enabled"
                            committed={policy.enabled}
                            patch={(value) => ({ enabled: value })}
                            label={t("access.enabled.label")}
                            hint={t(policy.enabled ? "access.enabled.on" : "access.enabled.off")}
                            disabled={readOnly}
                        />
                        <ChoiceSetting<AiStaffMode>
                            id="ai-policy-staff-mode"
                            committed={policy.staff_mode}
                            options={STAFF_MODES}
                            optionLabel={(mode) => t(`access.staffMode.options.${mode}`)}
                            patch={(value) => ({ staff_mode: value })}
                            label={t("access.staffMode.label")}
                            hint={(mode) => t(`access.staffMode.hints.${mode}`)}
                            disabled={readOnly}
                        />
                        <ChoiceSetting<UnverifiedMode>
                            id="ai-policy-unverified"
                            committed={policy.unverified_clients}
                            options={UNVERIFIED_MODES}
                            optionLabel={(mode) => t(`access.unverified.options.${mode}`)}
                            patch={(value) => ({ unverified_clients: value })}
                            label={t("access.unverified.label")}
                            hint={(mode) => t(`access.unverified.hints.${mode}`)}
                            disabled={readOnly}
                        />
                        <SwitchSetting
                            id="ai-policy-self-approve"
                            committed={policy.self_approve}
                            patch={(value) => ({ self_approve: value })}
                            label={t("access.selfApprove.label")}
                            hint={t("access.selfApprove.hint")}
                            disabled={readOnly}
                        />
                    </SettingRowGroup>
                </Card>
                <Card title={t("media.title")} description={t("media.description", { max: MEDIA_HOSTS_MAX })}>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="ai-policy-hosts" className="font-medium text-ui">
                            {t("media.label")}
                        </label>
                        <Textarea
                            id="ai-policy-hosts"
                            dir="ltr"
                            rows={4}
                            className="max-w-[32rem] text-ui"
                            value={hostsDraft ?? hostsText(policy.media_import_hosts)}
                            onChange={(event) => setHostsDraft(event.target.value)}
                            placeholder="cdn.example.com"
                            disabled={readOnly}
                            aria-invalid={parsedHosts.problem !== null}
                            aria-describedby="ai-policy-hosts-hint"
                        />
                        <p
                            id="ai-policy-hosts-hint"
                            className={parsedHosts.problem === null ? "text-meta text-muted-foreground" : "text-danger text-meta"}
                        >
                            {parsedHosts.problem === null
                                ? t(parsedHosts.hosts.length === 0 ? "media.off" : "media.hint")
                                : t(`media.problems.${parsedHosts.problem.reason}`, {
                                      host: parsedHosts.problem.host,
                                      max: MEDIA_HOSTS_MAX,
                                  })}
                        </p>
                    </div>
                </Card>
                <Card
                    title={t("budgets.title")}
                    description={t("budgets.description")}
                    action={
                        readOnly || isDefaultTable(table, policy.defaults) ? undefined : (
                            <Button size="sm" variant="ghost" onClick={() => setBudgetDraft(copyTable(policy.defaults))}>
                                {t("budgets.reset")}
                            </Button>
                        )
                    }
                >
                    <BudgetGrid table={table} problems={problems} readOnly={readOnly} onChange={setCell} />
                </Card>
            </div>
        </LeaveGuard>
    );
}

/**
 * One policy control's settle-then-persist write: a PATCH once the owner stops changing it, and
 * still one when the page unmounts inside the quiet window (these controls sit outside the header's
 * Save, so leaving right after turning AI off must not drop it). A refused write toasts the API's
 * reason; the control falls back to the stored value.
 */
function useSettledPolicy<T>(committed: T, patch: (value: T) => AiPolicyPatch) {
    const t = useTranslations("ai.policy");
    const update = useUpdateAiPolicy();
    const settle = useSettleMutation<T, unknown>({
        committedValue: committed,
        flushOnUnmount: true,
        mutate: (value) =>
            update.mutateAsync(patch(value)).catch((failure: unknown) => {
                toast.add({ title: proxyErrorMessage(failure) ?? t("saveFailed"), timeout: 5000, data: { tone: "error" } });
                throw failure;
            }),
    });
    return { ...settle, failed: update.isError };
}

/** A switch that writes itself once the owner stops toggling it (settle-then-persist). */
function SwitchSetting({
    id,
    committed,
    patch,
    label,
    hint,
    disabled,
}: {
    id: string;
    committed: boolean;
    patch: (value: boolean) => AiPolicyPatch;
    label: string;
    hint: string;
    disabled: boolean;
}) {
    const t = useTranslations("ai.policy");
    const { pending, isDebouncing, isSaving, failed, setPending } = useSettledPolicy<boolean>(committed, patch);
    return (
        <SettingRow
            htmlFor={id}
            label={label}
            hint={
                <span aria-live="polite">
                    {hint}
                    <SettleState debouncing={isDebouncing} saving={isSaving} failed={failed} t={t} />
                </span>
            }
            control={
                <Switch
                    id={id}
                    checked={pending}
                    disabled={disabled}
                    onCheckedChange={() => setPending(!pending)}
                    aria-describedby={`${id}-hint`}
                />
            }
        />
    );
}

/** A segmented choice that writes itself once the owner settles on a value. */
function ChoiceSetting<T extends string>({
    id,
    committed,
    options,
    optionLabel,
    patch,
    label,
    hint,
    disabled,
}: {
    id: string;
    committed: T;
    options: readonly T[];
    optionLabel: (value: T) => string;
    patch: (value: T) => AiPolicyPatch;
    label: string;
    hint: (value: T) => string;
    disabled: boolean;
}) {
    const t = useTranslations("ai.policy");
    const { pending, isDebouncing, isSaving, failed, setPending } = useSettledPolicy<T>(committed, patch);
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
                <span id={`${id}-label`} className="font-medium text-foreground text-ui">
                    {label}
                </span>
                <p id={`${id}-hint`} className="text-meta text-muted-foreground" aria-live="polite">
                    {hint(pending)}
                    <SettleState debouncing={isDebouncing} saving={isSaving} failed={failed} t={t} />
                </p>
            </div>
            <SegmentedControl<T>
                size="sm"
                value={pending}
                onValueChange={(next) => setPending(next)}
                aria-labelledby={`${id}-label`}
                aria-describedby={`${id}-hint`}
                className="self-start"
                disabled={disabled}
            >
                {options.map((option) => (
                    <SegmentedControlItem key={option} value={option}>
                        {optionLabel(option)}
                    </SegmentedControlItem>
                ))}
            </SegmentedControl>
        </div>
    );
}

function SettleState({
    debouncing,
    saving,
    failed,
    t,
}: {
    debouncing: boolean;
    saving: boolean;
    failed: boolean;
    t: ReturnType<typeof useTranslations<"ai.policy">>;
}) {
    if (saving) return <span className="ms-2 text-faint">{t("settle.saving")}</span>;
    if (debouncing) return <span className="ms-2 text-faint">{t("settle.pending")}</span>;
    if (failed) return <span className="ms-2 text-danger">{t("settle.failed")}</span>;
    return null;
}

/** The budgets per role (§7.4): one row per limit, one column per role; money in the store's currency. */
function BudgetGrid({
    table,
    problems,
    readOnly,
    onChange,
}: {
    table: BudgetTable;
    problems: Map<string, BudgetProblem>;
    readOnly: boolean;
    onChange: (role: AiBudgetRole, metric: BudgetMetric, value: number | null) => void;
}) {
    const t = useTranslations("ai.policy");
    const roles = useTranslations("Roles");
    return (
        <Table className="min-w-[40rem]">
            <TableHeader>
                <TableRow>
                    <TableHead>{t("budgets.metric")}</TableHead>
                    {AI_BUDGET_ROLES.map((role) => (
                        <TableHead key={role} className="w-44">
                            {roles(role)}
                        </TableHead>
                    ))}
                </TableRow>
            </TableHeader>
            <TableBody>
                {BUDGET_METRICS.map((metric) => (
                    <TableRow key={metric} className="align-top hover:bg-transparent">
                        <TableCell className="py-2.5 pe-3">
                            <span className="flex flex-col gap-0.5">
                                <span className="font-medium">{t(`budgets.metrics.${metric}.label`)}</span>
                                <span className="text-meta text-muted-foreground">{t(`budgets.metrics.${metric}.hint`)}</span>
                            </span>
                        </TableCell>
                        {AI_BUDGET_ROLES.map((role) => (
                            <TableCell key={role} className="px-1.5 py-2">
                                <BudgetCell
                                    id={`ai-budget-${role}-${metric}`}
                                    metric={metric}
                                    value={table[role][metric]}
                                    problem={problems.get(`${role}.${metric}`) ?? null}
                                    readOnly={readOnly}
                                    label={`${t(`budgets.metrics.${metric}.label`)} · ${roles(role)}`}
                                    onChange={(value) => onChange(role, metric, value)}
                                />
                            </TableCell>
                        ))}
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

function BudgetCell({
    id,
    metric,
    value,
    problem,
    readOnly,
    label,
    onChange,
}: {
    id: string;
    metric: BudgetMetric;
    value: number;
    problem: BudgetProblem | null;
    readOnly: boolean;
    label: string;
    onChange: (value: number | null) => void;
}) {
    const t = useTranslations("ai.policy");
    const roles = useTranslations("Roles");
    const unit = budgetUnit(metric);
    const errorId = `${id}-error`;
    let message: ReactNode = null;
    if (problem?.kind === "ceiling") message = t("budgets.problems.ceiling", { max: problem.max });
    else if (problem?.kind === "aboveRole") message = t("budgets.problems.aboveRole", { role: roles(problem.role) });
    else if (problem?.kind === "negative") message = t("budgets.problems.negative");
    const shared = {
        id,
        disabled: readOnly,
        "aria-invalid": problem !== null,
        "aria-describedby": problem === null ? undefined : errorId,
    };
    return (
        <div className="flex flex-col gap-1">
            <label htmlFor={id} className="sr-only">
                {label}
            </label>
            {unit === "rial" ? (
                <MoneyInput {...shared} valueMinor={value} onChangeMinor={onChange} />
            ) : (
                <NumberField
                    {...shared}
                    value={value}
                    onValueChange={onChange}
                    min={0}
                    step={1}
                    suffix={unit === "percent" ? "٪" : undefined}
                />
            )}
            {message !== null && (
                <p id={errorId} className="text-danger text-meta">
                    {message}
                </p>
            )}
        </div>
    );
}
