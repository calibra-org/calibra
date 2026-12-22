"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";

import { DocumentPageSkeleton } from "#/components/page-skeletons";
import { PageHeader } from "#/components/PageHeader";
import { EMPTY_PROOF, proofIsEmpty, ReauthField, type ReauthProof, useReauthToken } from "#/components/reauth-field";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Dialog } from "#/components/ui/dialog";
import { EmptyState } from "#/components/ui/empty-state";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, Info } from "#/icons";
import { formatDateTime, formatNumber } from "#/lib/format";
import { type AiApproval, useAiApproval, useAiPolicy, useApproveAiPlan, useDenyAiPlan } from "#/lib/queries/ai";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { routes } from "#/lib/routes";
import { useCan, useShop } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";
import { apiErrorCode } from "#/views/profile/errors";

import { aiNoteText, approvePurpose, approverReason, isDeniable, planStatusTone } from "./plan-model";
import { AiNoteBox, PlanAffected, PlanBudgets, PlanDelta, PlanItems, PlanSkipped } from "./plan-parts";

const REAUTH_ERRORS: ReadonlySet<string> = new Set([
    "E_REAUTH_FAILED",
    "E_REAUTH_REQUIRED",
    "E_REAUTH_CODE_INVALID",
    "E_INVALID_CREDENTIALS",
]);

/**
 * One plan's approval page (`docs/mcp.md` §4.6, §7.3). Everything on it is what the API rendered
 * from the stored operations and the current database state (per-item before → after, count, total
 * price change, budgets, an export's filter and fields); the AI app's own note sits apart in a box
 * that says Raayti did not check it. An approver approves behind a re-auth bound to this plan; the
 * requester or an approver can deny. The page says in words why someone cannot approve.
 */
export function AiApprovalView({ id }: { id: string }) {
    const t = useTranslations("ai.approvals");
    const query = useAiApproval(id);

    if (query.isPending) return <DocumentPageSkeleton />;
    if (query.isError || query.data === undefined) {
        const missing = proxyErrorStatus(query.error) === 404;
        return (
            <div className="flex flex-col gap-6">
                <PageHeader title={t("detail.title")} back={{ href: routes.ai.approvals.generate(), label: t("detail.back") }} />
                <EmptyState
                    size="page"
                    title={missing ? t("detail.notFound.title") : t("loadFailed")}
                    description={missing ? t("detail.notFound.description") : undefined}
                    action={
                        missing ? undefined : (
                            <Button size="sm" onClick={() => void query.refetch()}>
                                {t("retry")}
                            </Button>
                        )
                    }
                />
            </div>
        );
    }
    return <ApprovalDetail approval={query.data} />;
}

function ApprovalDetail({ approval }: { approval: AiApproval }) {
    const t = useTranslations("ai.approvals");
    const locale = useLocale() as Locale;
    const { membership } = useShop();
    const canManage = useCan("ai.manage");
    const policy = useAiPolicy();
    const deny = useDenyAiPlan();
    const [approving, setApproving] = useState<"approve" | null>(null);
    const [denying, setDenying] = useState<"deny" | null>(null);
    const { plan, rendered } = approval;
    const isRequester = approval.requester.id === membership.id;
    const reason = approverReason({
        status: plan.status,
        canApprove: approval.can_approve,
        role: membership.role,
        canManage,
        isRequester,
        selfApprove: policy.data?.self_approve ?? false,
    });
    useTabTitle(titleParts(t(`kinds.${plan.kind}`), t(`status.${plan.status}`)));
    const mayDeny = isDeniable(plan.status) && (isRequester || canManage);

    const confirmDeny = async () => {
        try {
            await deny.mutateAsync({ id: plan.id });
            toast.add({ title: t("detail.denied"), timeout: 3000, data: { tone: "success" } });
            setDenying(null);
        } catch (failure) {
            toast.add({ title: proxyErrorMessage(failure) ?? t("detail.failed"), timeout: 5000, data: { tone: "error" } });
            throw failure;
        }
    };

    const requester = approval.requester.name ?? `#${approval.requester.id}`;
    const app = approval.client_name ?? t("unknownApp");
    const note = aiNoteText(approval.ai_note);

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title={t(`kinds.${plan.kind}`)}
                back={{ href: routes.ai.approvals.generate(), label: t("detail.back") }}
                badges={<StatusBadge tone={planStatusTone(plan.status)}>{t(`status.${plan.status}`)}</StatusBadge>}
                subtitle={t("detail.requestedBy", { member: requester, app, time: formatDateTime(plan.created_at, locale) })}
                actions={
                    mayDeny ? (
                        <Button size="sm" onClick={() => setDenying("deny")} data-testid="ai-approval-deny">
                            {t("detail.deny")}
                        </Button>
                    ) : undefined
                }
                primaryAction={
                    approval.can_approve ? (
                        <Button
                            variant="primary"
                            size="sm"
                            onClick={() => setApproving("approve")}
                            data-testid="ai-approval-approve"
                        >
                            {t("detail.approve")}
                        </Button>
                    ) : undefined
                }
            />
            <ReasonNote reason={reason} plan={approval} locale={locale} />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
                <Tile
                    label={t("detail.tiles.count")}
                    value={formatNumber(rendered.count, locale)}
                    context={t("detail.tiles.countHint")}
                />
                <Tile
                    label={t("detail.tiles.delta")}
                    value={<PlanDelta rial={rendered.rial_delta} />}
                    context={t("detail.tiles.deltaHint")}
                />
                <Tile
                    label={t("detail.tiles.skipped")}
                    value={formatNumber(rendered.skipped.length, locale)}
                    context={t("detail.tiles.skippedHint")}
                />
                <Tile
                    label={t(
                        plan.status === "awaiting_approval" || plan.status === "approved"
                            ? "detail.tiles.expires"
                            : "detail.tiles.decided",
                    )}
                    value={
                        <span className="text-heading">
                            {formatDateTime(
                                plan.status === "awaiting_approval" || plan.status === "approved"
                                    ? plan.expires_at
                                    : (plan.decided_at ?? plan.applied_at ?? plan.created_at),
                                locale,
                            )}
                        </span>
                    }
                    context={t("detail.tiles.tool", { tool: plan.tool })}
                />
            </div>
            {note !== null && <AiNoteBox note={note} appName={approval.client_name} />}
            {rendered.budgets.length > 0 && (
                <Card title={t("detail.budgetsTitle")} description={t("detail.budgetsHint")}>
                    <PlanBudgets budgets={rendered.budgets} />
                </Card>
            )}
            {rendered.export !== undefined && <ExportCard exportInfo={rendered.export} />}
            {rendered.affected !== undefined && Object.values(rendered.affected).some((count) => count > 0) && (
                <Card title={t("detail.affectedTitle")} tone="warning">
                    <PlanAffected affected={rendered.affected} />
                </Card>
            )}
            {rendered.export === undefined && (
                <Card title={t("detail.itemsTitle")} description={t("detail.itemsHint")}>
                    <PlanItems items={rendered.items} />
                </Card>
            )}
            {rendered.skipped.length > 0 && (
                <Card title={t("detail.skippedTitle")}>
                    <PlanSkipped skipped={rendered.skipped} />
                </Card>
            )}
            {plan.result !== null && <ResultCard result={plan.result} locale={locale} />}
            <OverlayTarget target={approving}>
                {(_, { open }) => <ApproveDialog open={open} approval={approval} onClose={() => setApproving(null)} />}
            </OverlayTarget>
            <OverlayTarget target={denying}>
                {(_, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDenying(null)}
                        title={t("detail.denyTitle")}
                        description={t("detail.denyBody", { app })}
                        confirmLabel={t("detail.deny")}
                        cancelLabel={t("cancel")}
                        tone="danger"
                        onConfirm={confirmDeny}
                    />
                )}
            </OverlayTarget>
        </div>
    );
}

/** A stat tile (design system §6.5): label, value, and a context line that is always there. */
function Tile({ label, value, context }: { label: string; value: ReactNode; context: string }) {
    return (
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4">
            <span className="font-medium text-meta text-muted-foreground">{label}</span>
            <span className="truncate text-foreground-heading text-kpi tabular-nums">{value}</span>
            <span className="truncate text-faint text-meta" title={context}>
                <bdi>{context}</bdi>
            </span>
        </div>
    );
}

/** Why the member can or cannot decide, in words (§7.3). Silent for an approver of an open plan. */
function ReasonNote({ reason, plan, locale }: { reason: ReturnType<typeof approverReason>; plan: AiApproval; locale: Locale }) {
    const t = useTranslations("ai.approvals");
    if (reason === "you") {
        const over = plan.rendered.budgets.some((budget) => budget.over);
        return (
            <Callout tone="info">
                {plan.plan.kind === "customer_export"
                    ? t("detail.reason.youExport", {
                          count: formatNumber(plan.rendered.export?.count ?? plan.rendered.count, locale),
                      })
                    : over
                      ? t("detail.reason.youOverBudget")
                      : t("detail.reason.you")}
            </Callout>
        );
    }
    if (reason === "closed") {
        return plan.plan.status === "approved" ? <Callout tone="info">{t("detail.reason.approved")}</Callout> : null;
    }
    return <Callout tone="neutral">{t(`detail.reason.${reason}`)}</Callout>;
}

function Callout({ tone, children }: { tone: "info" | "neutral" | "warning"; children: ReactNode }) {
    const Icon = tone === "warning" ? AlertTriangle : Info;
    return (
        <p
            className={cn(
                "flex items-start gap-2 rounded-lg px-3 py-2.5 text-ui",
                tone === "info" && "bg-info-subtle",
                tone === "warning" && "bg-warning-subtle",
                tone === "neutral" && "bg-inset",
            )}
        >
            <Icon
                className={cn(
                    "mt-0.5 size-4 shrink-0",
                    tone === "info" && "text-info",
                    tone === "warning" && "text-warning",
                    tone === "neutral" && "text-muted-foreground",
                )}
                aria-hidden="true"
            />
            <span>{children}</span>
        </p>
    );
}

/** A customer export (§4.6): the exact filter, the fields, and how many customers match now. */
function ExportCard({ exportInfo }: { exportInfo: NonNullable<AiApproval["rendered"]["export"]> }) {
    const t = useTranslations("ai.approvals");
    const locale = useLocale() as Locale;
    const filters = Object.entries(exportInfo.query).filter(([, value]) => value !== undefined && value !== null && value !== "");
    return (
        <Card title={t("detail.export.title")} description={t("detail.export.hint")}>
            <dl className="grid gap-3 text-ui sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted-foreground">{t("detail.export.count")}</dt>
                <dd className="font-medium tabular-nums">{formatNumber(exportInfo.count, locale)}</dd>
                <dt className="text-muted-foreground">{t("detail.export.fields")}</dt>
                <dd className="flex flex-wrap gap-1.5">
                    {exportInfo.fields.map((field) => (
                        <span key={field} className="rounded-md bg-muted px-2 text-meta text-muted-foreground">
                            {t(`exportFields.${field}`)}
                        </span>
                    ))}
                </dd>
                <dt className="text-muted-foreground">{t("detail.export.filter")}</dt>
                <dd>
                    {filters.length === 0 ? (
                        <span className="font-medium">{t("detail.export.allCustomers")}</span>
                    ) : (
                        <ul className="flex flex-col gap-1">
                            {filters.map(([key, value]) => (
                                <li key={key} className="flex flex-wrap gap-x-2">
                                    <bdi dir="ltr" className="text-muted-foreground text-meta">
                                        {key}
                                    </bdi>
                                    <bdi>{Array.isArray(value) ? value.join("، ") : String(value)}</bdi>
                                </li>
                            ))}
                        </ul>
                    )}
                </dd>
            </dl>
        </Card>
    );
}

function ResultCard({ result, locale }: { result: NonNullable<AiApproval["plan"]["result"]>; locale: Locale }) {
    const t = useTranslations("ai.approvals");
    return (
        <Card title={t("detail.result.title")}>
            <ul className="flex flex-col gap-1 text-ui">
                <li>{t("detail.result.applied", { count: formatNumber(result.applied, locale) })}</li>
                {result.skipped.length > 0 && (
                    <li>{t("detail.result.skipped", { count: formatNumber(result.skipped.length, locale) })}</li>
                )}
                {result.failed.length > 0 && (
                    <li className="text-danger">
                        {t("detail.result.failed", { count: formatNumber(result.failed.length, locale) })}{" "}
                        <bdi dir="ltr" className="text-meta">
                            {result.failed.map((entry) => entry.error).join(", ")}
                        </bdi>
                    </li>
                )}
            </ul>
        </Card>
    );
}

/** Approve behind a fresh re-auth bound to `ai.approve:<mpl_id>` (§7.3 step 4). */
function ApproveDialog({ open, approval, onClose }: { open: boolean; approval: AiApproval; onClose: () => void }) {
    const t = useTranslations("ai.approvals");
    const approve = useApproveAiPlan();
    const reauthToken = useReauthToken(approvePurpose(approval.plan.id));
    const [proof, setProof] = useState<ReauthProof>(EMPTY_PROOF);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        if (proofIsEmpty(proof)) {
            setError(t("approveDialog.proofRequired"));
            return;
        }
        setBusy(true);
        try {
            const token = await reauthToken(proof);
            await approve.mutateAsync({ id: approval.plan.id, body: { reauth_token: token } });
            toast.add({ title: t("approveDialog.done"), timeout: 4000, data: { tone: "success" } });
            onClose();
        } catch (failure) {
            const code = apiErrorCode(failure);
            if (code !== null && REAUTH_ERRORS.has(code)) setError(t("approveDialog.wrongProof"));
            else if (code === "E_MCP_PLAN_EXPIRED") setError(t("approveDialog.expired"));
            else if (code === "E_MCP_PLAN_STATE") setError(t("approveDialog.state"));
            else setError(proxyErrorMessage(failure) ?? t("detail.failed"));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && !busy && onClose()}
            title={t("approveDialog.title")}
            description={t("approveDialog.description", { app: approval.client_name ?? t("unknownApp") })}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose} disabled={busy}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        type="submit"
                        form="ai-approve-form"
                        isLoading={busy}
                        disabled={busy}
                        data-testid="ai-approve-confirm"
                    >
                        {t("detail.approve")}
                    </Button>
                </>
            }
        >
            <form id="ai-approve-form" onSubmit={submit} className="grid gap-4" noValidate>
                <ReauthField id="ai-approve-proof" value={proof} onChange={setProof} />
                {error !== null && (
                    <p role="alert" className="text-danger text-ui">
                        {error}
                    </p>
                )}
            </form>
        </Dialog>
    );
}
