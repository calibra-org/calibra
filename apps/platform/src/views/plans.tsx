"use client";

import { useDialogTarget } from "@calibra/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsBoolean, parseAsString, useQueryStates } from "nuqs";
import { useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { PlanEditorSheet } from "#/components/plans/PlanEditorSheet";
import { StatusPill } from "#/components/StatusPill";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "#/components/ui/hover-card";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { Archive, ArchiveRestore, Copy, Layers, MoreHorizontal, Pencil, Plus, Star, Trash2, TriangleAlert } from "#/icons";
import { formatBytes, formatGrouped, formatMoneyExact } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { usePlanAction, usePlans } from "#/lib/queries";
import type { Plan } from "#/lib/types";
import { cn } from "#/lib/utils";

const KNOWN = ["max_products", "max_orders_per_month", "max_staff", "max_storage_bytes"];

/** `?sheet=plan:new` · `plan:12` · `plan:dup:12` — the editor is URL-synced so reload / back work. */
function parseSheet(raw: string | null): { mode: "new" | "edit" | "dup"; id: number | null } | null {
    if (!raw?.startsWith("plan:")) return null;
    const rest = raw.slice(5);
    if (rest === "new") return { mode: "new", id: null };
    if (rest.startsWith("dup:")) return { mode: "dup", id: Number(rest.slice(4)) || null };
    return Number(rest) ? { mode: "edit", id: Number(rest) } : null;
}

export function PlansView() {
    const t = useTranslations("Plans");
    const tc = useTranslations("Common");
    const [url, setUrl] = useQueryStates(
        { sheet: parseAsString, archived: parseAsBoolean.withDefault(false) },
        { history: "push" },
    );
    const plans = usePlans(url.archived);
    const action = usePlanAction();
    const [pendingDelete, setPendingDelete] = useState<Plan | null>(null);

    const sheet = parseSheet(url.sheet);
    const sheetPlan = sheet?.id ? (plans.data?.find((p) => p.id === sheet.id) ?? null) : null;
    /** Wait for the list before mounting an edit/dup sheet so its draft seeds from real data. */
    const sheetReady = sheet !== null && (sheet.mode === "new" || sheetPlan !== null);
    /** Keeps the editor mounted (with its last plan) while it slides out; re-keyed on every opening. */
    const editor = useDialogTarget(
        sheetReady ? { plan: sheet?.mode === "new" ? null : sheetPlan, duplicate: sheet?.mode === "dup" } : null,
    );

    function openSheet(value: string | null) {
        void setUrl({ sheet: value });
    }

    return (
        <div className="flex flex-col gap-4">
            <PageHeader
                title={t("title")}
                actions={
                    <>
                        <label className="flex items-center gap-2 text-muted-foreground text-sm">
                            <Switch checked={url.archived} onCheckedChange={(v) => void setUrl({ archived: v || null })} />
                            {t("showArchived")}
                        </label>
                        <Button onClick={() => openSheet("plan:new")}>
                            <Plus className="size-4" aria-hidden="true" />
                            {t("newPlan")}
                        </Button>
                    </>
                }
            />

            {plans.isError ? (
                <EmptyState
                    icon={TriangleAlert}
                    title={tc("errorTitle")}
                    description={tc("error")}
                    action={
                        <Button variant="outline" onClick={() => plans.refetch()}>
                            {tc("retry")}
                        </Button>
                    }
                />
            ) : !plans.isPending && (plans.data ?? []).length === 0 ? (
                <EmptyState
                    icon={Layers}
                    title={t("empty")}
                    action={<Button onClick={() => openSheet("plan:new")}>{t("newPlan")}</Button>}
                />
            ) : (
                <div className="mission-panel overflow-x-auto">
                    <Table className="console-table">
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("colPlan")}</TableHead>
                                <TableHead className="text-end">{t("monthly")}</TableHead>
                                <TableHead className="text-end">{t("yearly")}</TableHead>
                                <TableHead className="text-end">{t("setupFee")}</TableHead>
                                <TableHead>{t("dbTier")}</TableHead>
                                <TableHead>{t("limits")}</TableHead>
                                <TableHead className="text-end">{t("colShops")}</TableHead>
                                <TableHead>
                                    <span className="sr-only">{t("colActions")}</span>
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {plans.isPending
                                ? ["r1", "r2", "r3"].map((k) => (
                                      <TableRow key={k}>
                                          {Array.from({ length: 8 }, (_, i) => (
                                              <TableCell key={i}>
                                                  <Skeleton className="h-5 w-full" />
                                              </TableCell>
                                          ))}
                                      </TableRow>
                                  ))
                                : (plans.data ?? []).map((plan) => (
                                      <PlanRow
                                          key={plan.id}
                                          plan={plan}
                                          onEdit={() => openSheet(`plan:${plan.id}`)}
                                          onDuplicate={() => openSheet(`plan:dup:${plan.id}`)}
                                          onAction={(a) => action.mutate({ id: plan.id, action: a })}
                                          onDelete={() => setPendingDelete(plan)}
                                      />
                                  ))}
                        </TableBody>
                    </Table>
                </div>
            )}

            {editor.value !== null ? (
                <PlanEditorSheet
                    key={`${editor.key}:${url.sheet ?? ""}`}
                    open={editor.open}
                    onOpenChange={(next) => {
                        if (!next) openSheet(null);
                    }}
                    plan={editor.value.plan}
                    duplicate={editor.value.duplicate}
                />
            ) : null}

            <ConfirmDialog
                open={pendingDelete !== null}
                onOpenChange={(next) => {
                    if (!next) setPendingDelete(null);
                }}
                title={t("deleteTitle", { name: pendingDelete?.name ?? "" })}
                description={t("deleteBody")}
                confirmLabel={t("delete")}
                cancelLabel={tc("cancel")}
                tone="danger"
                onConfirm={() => (pendingDelete ? action.mutateAsync({ id: pendingDelete.id, action: "delete" }) : undefined)}
            />
        </div>
    );
}

function PlanRow({
    plan,
    onEdit,
    onDuplicate,
    onAction,
    onDelete,
}: {
    plan: Plan;
    onEdit: () => void;
    onDuplicate: () => void;
    onAction: (action: "default" | "archive" | "unarchive") => void;
    onDelete: () => void;
}) {
    const t = useTranslations("Plans");
    const locale = useLocale();
    const archived = Boolean(plan.archived_at);
    const deleteBlocked = plan.tenant_count > 0 || plan.is_default;

    return (
        <TableRow
            className={cn("cursor-pointer transition-colors hover:bg-accent/40", archived && "opacity-60")}
            onClick={onEdit}
        >
            <TableCell>
                <div className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-1.5 font-medium">
                        {plan.is_default ? (
                            <Tooltip>
                                <TooltipTrigger render={<span className="inline-flex" />}>
                                    <Star className="size-3.5 fill-warning text-warning" aria-label={t("default")} />
                                </TooltipTrigger>
                                <TooltipContent>{t("default")}</TooltipContent>
                            </Tooltip>
                        ) : null}
                        {plan.name}
                    </span>
                    <span dir="ltr" className="text-start font-mono text-muted-foreground text-xs">
                        {plan.key}
                    </span>
                    {archived ? (
                        <span className="w-fit">
                            <StatusPill tone="neutral">{t("archived")}</StatusPill>
                        </span>
                    ) : null}
                </div>
            </TableCell>
            <TableCell className="text-end tabular-nums">
                {plan.monthly_price > 0 ? formatMoneyExact(plan.monthly_price, locale) : t("free")}
            </TableCell>
            <TableCell className="text-end tabular-nums">
                {plan.yearly_price > 0 ? formatMoneyExact(plan.yearly_price, locale) : t("free")}
                {plan.yearly_discount_pct !== null && plan.yearly_discount_pct > 0 ? (
                    <div className="text-muted-foreground text-xs">
                        {t("discount", { pct: formatGrouped(plan.yearly_discount_pct, locale) })}
                    </div>
                ) : null}
            </TableCell>
            <TableCell className="text-end tabular-nums">
                {plan.setup_fee > 0 ? formatMoneyExact(plan.setup_fee, locale) : "—"}
            </TableCell>
            <TableCell>
                <StatusPill tone={plan.db_tier === "dedicated" ? "info" : "neutral"}>
                    {plan.db_tier === "dedicated" ? t("dedicated") : t("shared")}
                </StatusPill>
            </TableCell>
            <TableCell>
                <LimitChips limits={plan.limits as Record<string, number>} />
            </TableCell>
            <TableCell className="text-end tabular-nums">
                <Link href={`/tenants?plan=${plan.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                    {formatGrouped(plan.tenant_count, locale)}
                </Link>
            </TableCell>
            <TableCell className="text-end" onClick={(e) => e.stopPropagation()}>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <IconButton variant="ghost" aria-label={t("rowActions", { name: plan.name })}>
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                            </IconButton>
                        }
                    />
                    <DropdownMenuContent>
                        <DropdownMenuItem onClick={onEdit}>
                            <Pencil className="size-4" aria-hidden="true" />
                            {t("edit")}
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={archived || plan.is_default} onClick={() => onAction("default")}>
                            <Star className="size-4" aria-hidden="true" />
                            {t("setDefault")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={onDuplicate}>
                            <Copy className="size-4" aria-hidden="true" />
                            {t("duplicate")}
                        </DropdownMenuItem>
                        {archived ? (
                            <DropdownMenuItem onClick={() => onAction("unarchive")}>
                                <ArchiveRestore className="size-4" aria-hidden="true" />
                                {t("unarchive")}
                            </DropdownMenuItem>
                        ) : (
                            <DropdownMenuItem disabled={plan.is_default} onClick={() => onAction("archive")}>
                                <Archive className="size-4" aria-hidden="true" />
                                {t("archive")}
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="danger" disabled={deleteBlocked} onClick={onDelete}>
                            <Trash2 className="size-4" aria-hidden="true" />
                            {deleteBlocked
                                ? plan.is_default
                                    ? t("deleteBlockedDefault")
                                    : t("deleteBlocked", { count: formatGrouped(plan.tenant_count, locale) })
                                : t("delete")}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </TableCell>
        </TableRow>
    );
}

/** Real caps as chips (`۵۰۰ محصول · …`), `∞` for an absent known cap, and a "+N" hover card for custom keys. */
function LimitChips({ limits }: { limits: Record<string, number> }) {
    const t = useTranslations("Plans");
    const locale = useLocale();
    const chip = (key: string) => {
        const v = limits[key];
        if (key === "max_storage_bytes") return typeof v === "number" ? formatBytes(v, locale) : `∞ ${t("chip_storage")}`;
        const value = typeof v === "number" ? formatGrouped(v, locale) : "∞";
        return t(`chip_${key}`, { value });
    };
    const custom = Object.entries(limits).filter(([k]) => !KNOWN.includes(k));
    return (
        <div className="flex flex-wrap items-center gap-1">
            {KNOWN.map((key) => (
                <span key={key} className="rounded bg-muted px-1.5 py-0.5 text-xs tabular-nums">
                    {chip(key)}
                </span>
            ))}
            {custom.length > 0 ? (
                <HoverCard>
                    <HoverCardTrigger
                        render={
                            <button
                                type="button"
                                aria-label={t("customLimits")}
                                className="rounded bg-muted px-1.5 py-0.5 text-xs"
                            />
                        }
                    >
                        +{formatGrouped(custom.length, locale)}
                    </HoverCardTrigger>
                    <HoverCardContent className="w-56">
                        <ul className="flex flex-col gap-1 text-xs">
                            {custom.map(([k, v]) => (
                                <li key={k} className="flex justify-between gap-2">
                                    <span dir="ltr" className="font-mono">
                                        {k}
                                    </span>
                                    <span className="tabular-nums">{formatGrouped(v, locale)}</span>
                                </li>
                            ))}
                        </ul>
                    </HoverCardContent>
                </HoverCard>
            ) : null}
        </div>
    );
}
