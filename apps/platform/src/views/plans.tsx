"use client";

import { useDialogTarget } from "@calibra/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsBoolean, parseAsString, useQueryStates } from "nuqs";
import { useState } from "react";

import { Code } from "#/components/Code";
import { Money } from "#/components/Money";
import { PageHeader } from "#/components/PageHeader";
import { Page } from "#/components/Panel";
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
import { formatBytes, formatCompact, formatGrouped } from "#/lib/format";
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
        sheetReady
            ? { plan: sheet?.mode === "new" ? null : sheetPlan, duplicate: sheet?.mode === "dup", sheetParam: url.sheet ?? "" }
            : null,
    );

    function openSheet(value: string | null) {
        void setUrl({ sheet: value });
    }

    return (
        <Page>
            <PageHeader
                title={t("title")}
                description={t("subtitle")}
                actions={
                    <>
                        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md px-1 text-muted-foreground text-sm">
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
                <div className="mission-panel overflow-hidden">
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
                                <TableHead className="console-sticky-end">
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
                    /**
                     * Re-key per opening and per target (plan:1 → plan:2 while open re-seeds the form), but
                     * from the FROZEN target — keying on the live `url.sheet` remounted the sheet the moment
                     * the param cleared, so it vanished without its exit animation.
                     */
                    key={`${editor.key}:${editor.value.sheetParam}`}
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
        </Page>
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
                <div className="flex flex-col items-start gap-1">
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
                        {archived ? <StatusPill tone="neutral">{t("archived")}</StatusPill> : null}
                    </span>
                    <Code className="text-[11px]">{plan.key}</Code>
                </div>
            </TableCell>
            <TableCell className="text-end">
                <PriceCell value={plan.monthly_price} />
            </TableCell>
            <TableCell className="text-end">
                <PriceCell value={plan.yearly_price} />
                {plan.yearly_discount_pct !== null && plan.yearly_discount_pct > 0 ? (
                    <div className="text-muted-foreground text-xs">
                        {t("discount", { pct: formatGrouped(plan.yearly_discount_pct, locale) })}
                    </div>
                ) : null}
            </TableCell>
            <TableCell className="text-end">
                {plan.setup_fee > 0 ? <Money value={plan.setup_fee} /> : <span className="text-muted-foreground/60">—</span>}
            </TableCell>
            <TableCell>
                <StatusPill tone={plan.db_tier === "dedicated" ? "info" : "neutral"}>
                    {plan.db_tier === "dedicated" ? t("dedicated") : t("shared")}
                </StatusPill>
            </TableCell>
            <TableCell>
                <LimitChips limits={plan.limits as Record<string, number>} />
            </TableCell>
            <TableCell className="text-end">
                <Link href={`/tenants?plan=${plan.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                    {formatGrouped(plan.tenant_count, locale)}
                </Link>
            </TableCell>
            <TableCell className="console-sticky-end text-end" onClick={(e) => e.stopPropagation()}>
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

/** Price or a muted "free" (free plans are common in the catalogue, so they shouldn't shout). */
function PriceCell({ value }: { value: number }) {
    const t = useTranslations("Plans");
    return value > 0 ? <Money value={value} /> : <span className="text-muted-foreground">{t("free")}</span>;
}

/**
 * The four known caps as an aligned mini-grid — value over a short label, the same slot order on
 * every row so a column of plans scans like a table — `∞` for an absent cap, and a "+N" hover card
 * for custom keys. Counts are all compact (`۵ هزار`, `۱ میلیون`) with the exact figure on hover, and
 * the grid folds to 2×2 below `xl` so the table fits a laptop panel.
 */
function LimitChips({ limits }: { limits: Record<string, number> }) {
    const t = useTranslations("Plans");
    const locale = useLocale();
    const value = (key: string) => {
        const v = limits[key];
        if (typeof v !== "number") return "∞";
        return key === "max_storage_bytes" ? formatBytes(v, locale) : formatCompact(v, locale);
    };
    const custom = Object.entries(limits).filter(([k]) => !KNOWN.includes(k));
    return (
        <div className="flex items-center gap-4">
            <dl className="grid grid-cols-[repeat(2,minmax(3.75rem,auto))] gap-x-4 gap-y-1.5 xl:grid-cols-[repeat(4,minmax(3.75rem,auto))]">
                {KNOWN.map((key) => (
                    <div key={key} className="flex flex-col">
                        <dd
                            className="font-medium text-sm tabular-nums"
                            title={typeof limits[key] === "number" ? formatGrouped(limits[key], locale) : undefined}
                        >
                            {value(key)}
                        </dd>
                        <dt className="text-muted-foreground text-xs">{t(`short_${key}` as "short_max_products")}</dt>
                    </div>
                ))}
            </dl>
            {custom.length > 0 ? (
                <HoverCard>
                    <HoverCardTrigger
                        render={
                            <button
                                type="button"
                                aria-label={t("customLimits")}
                                className="rounded bg-muted px-1.5 py-0.5 text-xs tabular-nums"
                            />
                        }
                    >
                        +{formatGrouped(custom.length, locale)}
                    </HoverCardTrigger>
                    <HoverCardContent className="w-56">
                        <ul className="flex flex-col gap-1 text-xs">
                            {custom.map(([k, v]) => (
                                <li key={k} className="flex justify-between gap-2">
                                    <Code bare>{k}</Code>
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
