"use client";

import { SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { type FocusEvent, useCallback, useEffect, useRef, useState } from "react";

import { DebouncedSearch, Pager } from "#/components/billing/ListParts";
import { Code } from "#/components/Code";
import { ListFrame } from "#/components/ListFrame";
import { PageHeader } from "#/components/PageHeader";
import { FilterBar, Page } from "#/components/Panel";
import { ToneDot } from "#/components/StatusPill";
import { TabStrip } from "#/components/TabStrip";
import { Button, IconButton } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Copy, ExternalLink, Inbox, TriangleAlert } from "#/icons";
import { copyText } from "#/lib/clipboard";
import { formatDateTime, formatNumber, formatRelativeTime, localizeDigits } from "#/lib/format";
import { instagramHandle, isKnownRef, leadStatusTone, normalizeNote } from "#/lib/leads";
import { LEAD_STATUSES, LEAD_TABS, useLeads, useUpdateLeadNote, useUpdateLeadStatus } from "#/lib/queries";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import type { Lead, LeadStatus } from "#/lib/types";

/** Toolbar state in the URL, so a filtered view survives reload / back and can be shared. */
const urlState = {
    q: parseAsString.withDefault(""),
    tab: parseAsStringLiteral(LEAD_TABS).withDefault("all"),
    page: parseAsInteger.withDefault(1),
};

const COLUMNS = 6;

type LeadsT = ReturnType<typeof useTranslations<"Leads">>;

/**
 * Console → Leads: the phones left on raayti.com's lead form. Status tabs with counts, a search over
 * phone digits and shop names, and one row per phone: when it arrived (and how often it came back),
 * the masked number as a call link with a copy button, the shop name or Instagram handle, which CTA
 * it came from, the status select (settle-then-persist, one PATCH per settled change) and a
 * free-text note. When the panel is narrower than 56rem (a phone, or a tablet beside the sidebar) the same rows
 * restack into cards (`.leads-table` in `globals.css`), so
 * the status and note stay in reach on a phone without a second copy of every control.
 *
 * The "new leads in 24 h" count lives in the page subtitle rather than as an overview KPI tile
 * (PLAN P5 task 8): a seventh tile would orphan in the overview grid. Recorded in AGENTS.md for the
 * owner to decide.
 */
export function LeadsView() {
    const t = useTranslations("Leads");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const [{ q, tab, page }, setUrl] = useQueryStates(urlState, { history: "replace" });
    const list = useLeads({ page, q: q || undefined, tab });
    const rows = list.data?.data ?? [];
    const meta = list.data?.meta;
    const onSearch = useCallback((next: string) => void setUrl({ q: next || null, page: null }), [setUrl]);
    const filtered = q !== "" || tab !== "all";
    const keepFocus = useRowFocusKeeper(rows);

    return (
        <Page fill>
            <PageHeader
                title={t("title")}
                description={meta ? t("subtitleRecent", { count: formatNumber(meta.new_last_24h, locale) }) : t("subtitle")}
            />

            <TabStrip
                label={t("tabsLabel")}
                value={tab}
                onChange={(key) => void setUrl({ tab: key === "all" ? null : key, page: null })}
                items={LEAD_TABS.map((key) => ({ key, label: t(`tab_${key}`), count: meta?.status_counts[key] }))}
            />

            <FilterBar>
                <DebouncedSearch value={q} onCommit={onSearch} placeholder={t("searchPlaceholder")} className="min-w-48 flex-1" />
            </FilterBar>

            <ListFrame busy={list.isPlaceholderData} rows={rows.length} meta={meta} pending={list.isPending}>
                {list.isError ? (
                    <EmptyState
                        icon={TriangleAlert}
                        title={tc("errorTitle")}
                        description={tc("error")}
                        action={
                            <Button variant="outline" onClick={() => list.refetch()}>
                                {tc("retry")}
                            </Button>
                        }
                    />
                ) : !list.isPending && rows.length === 0 ? (
                    <EmptyState
                        icon={Inbox}
                        title={filtered ? t("emptyFiltered") : t("empty")}
                        description={filtered ? undefined : t("emptyBody")}
                    />
                ) : (
                    <div className="@container mission-panel overflow-hidden" onFocus={keepFocus.onFocus}>
                        <Table className="console-table leads-table">
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-40">{t("colTime")}</TableHead>
                                    <TableHead className="w-44">{t("colPhone")}</TableHead>
                                    <TableHead>{t("colShop")}</TableHead>
                                    <TableHead className="w-32">{t("colRef")}</TableHead>
                                    <TableHead className="w-44">{t("colStatus")}</TableHead>
                                    <TableHead className="min-w-56">{t("colNote")}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <SettledTableBody>
                                {list.isPending
                                    ? ["r1", "r2", "r3", "r4", "r5", "r6"].map((k) => (
                                          <TableRow key={k}>
                                              <TableCell colSpan={COLUMNS} data-cell="skeleton">
                                                  <Skeleton className="h-5 w-full" />
                                              </TableCell>
                                          </TableRow>
                                      ))
                                    : rows.map((lead) => <LeadRow key={lead.id} lead={lead} locale={locale} t={t} />)}
                            </SettledTableBody>
                        </Table>
                    </div>
                )}
            </ListFrame>

            {meta ? (
                <Pager
                    page={meta.page}
                    limit={meta.limit}
                    total={meta.total}
                    lastPage={meta.lastPage}
                    onPage={(next) => void setUrl({ page: next <= 1 ? null : next })}
                />
            ) : null}
        </Page>
    );
}

function LeadRow({ lead, locale, t }: { lead: Lead; locale: string; t: LeadsT }) {
    return (
        <TableRow data-lead={lead.id} className="transition-colors hover:bg-accent">
            <TableCell data-cell="time">
                <div
                    className="flex flex-col gap-0.5 @max-4xl:flex-row @max-4xl:gap-2"
                    title={formatDateTime(lead.created_at, locale)}
                >
                    <span className="truncate">{formatRelativeTime(lead.created_at, locale)}</span>
                    {lead.submit_count > 1 ? (
                        <span className="truncate text-muted-foreground text-xs">
                            {t("repeat", { count: formatNumber(lead.submit_count, locale) })}
                        </span>
                    ) : null}
                </div>
            </TableCell>
            <TableCell data-cell="phone">
                <PhoneCell lead={lead} locale={locale} t={t} />
            </TableCell>
            <TableCell data-cell="shop" className="max-w-64 @max-4xl:max-w-none">
                <ShopCell shopName={lead.shop_name} t={t} />
            </TableCell>
            <TableCell data-cell="ref">
                <RefCell refCode={lead.source_ref} t={t} />
            </TableCell>
            <TableCell data-cell="status">
                <StatusSelect lead={lead} t={t} />
            </TableCell>
            <TableCell data-cell="note">
                <NoteInput lead={lead} t={t} />
            </TableCell>
        </TableRow>
    );
}

/**
 * The masked number (what the list shows, in the locale's digits) as a `tel:` link that dials the
 * full number, and a copy button that copies the full number in Latin digits for a dialer or chat.
 */
function PhoneCell({ lead, locale, t }: { lead: Lead; locale: string; t: LeadsT }) {
    const shown = localizeDigits(lead.phone_masked, locale);
    return (
        <span className="inline-flex items-center gap-1">
            <a
                href={`tel:${lead.phone}`}
                dir="ltr"
                aria-label={t("callPhone", { phone: shown })}
                className="rounded-sm text-foreground underline-offset-4 hover:underline @max-4xl:py-1 @max-4xl:text-[0.9375rem]"
            >
                <bdi dir="ltr" className="font-mono text-[0.8125rem] tabular-nums @max-4xl:text-[0.9375rem]">
                    {shown}
                </bdi>
            </a>
            <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("copyPhone", { phone: shown })}
                title={t("copyPhoneShort")}
                onClick={() => void copyText(lead.phone, t("copied"), t("copyFailed"))}
            >
                <Copy className="size-3.5" aria-hidden="true" />
            </IconButton>
        </span>
    );
}

/** A shop name as text; an `@handle` or instagram.com link as a link to the profile. */
function ShopCell({ shopName, t }: { shopName: string | null; t: LeadsT }) {
    const handle = instagramHandle(shopName);
    if (handle !== null) {
        return (
            <a
                href={`https://instagram.com/${handle}`}
                target="_blank"
                rel="noreferrer noopener"
                title={t("openInstagram")}
                className="inline-flex max-w-full items-center gap-1 text-foreground underline-offset-4 hover:underline"
            >
                <bdi dir="ltr" className="truncate">
                    @{handle}
                </bdi>
                <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </a>
        );
    }
    if (!shopName) return <span className="text-faint">—</span>;
    return (
        <span className="block truncate" title={shopName}>
            {shopName}
        </span>
    );
}

function RefCell({ refCode, t }: { refCode: string | null; t: LeadsT }) {
    if (!refCode) return <span className="text-faint">—</span>;
    if (isKnownRef(refCode)) return <span className="text-muted-foreground">{t(`ref_${refCode}`)}</span>;
    return (
        <Code bare className="text-muted-foreground text-xs">
            {refCode}
        </Code>
    );
}

/**
 * Status is a conversational control (AGENTS.md settle-then-persist): the select shows the pick at
 * once, and one PATCH goes out after 1.2 s of quiet, only when the settled value differs from what
 * the server holds. A failed write toasts and the select falls back to the committed status.
 */
function StatusSelect({ lead, t }: { lead: Lead; t: LeadsT }) {
    const update = useUpdateLeadStatus();
    const settle = useSettleMutation({
        committedValue: lead.status,
        mutate: (next: LeadStatus) => update.mutateAsync({ id: lead.id, status: next }),
    });
    useFlushOnUnmount(settle.isDebouncing, settle.flush);
    const items = LEAD_STATUSES.map((status) => ({ value: status, label: t(`status_${status}`) }));
    return (
        <Select value={settle.pending} onValueChange={(next) => settle.setPending(next as LeadStatus)} items={items}>
            <SelectTrigger
                className="h-7 w-36 gap-1.5 @max-4xl:h-9 @max-4xl:w-full"
                loading={settle.isSaving}
                aria-busy={settle.isSaving}
                aria-label={t("statusFor", { phone: lead.phone_masked })}
            >
                <ToneDot tone={leadStatusTone(settle.pending)} />
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                        <span className="inline-flex items-center gap-2">
                            <ToneDot tone={leadStatusTone(item.value)} />
                            {item.label}
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/**
 * The note is typed, not toggled, so it is a discrete save: on blur or Enter, and only when the
 * trimmed text differs from the stored note. Escape restores the stored note. Enter saves in place
 * and keeps focus; the field goes read-only (not disabled, which would drop focus) while it saves.
 */
function NoteInput({ lead, t }: { lead: Lead; t: LeadsT }) {
    const update = useUpdateLeadNote(t("noteSaved"));
    const [draft, setDraft] = useState(lead.note ?? "");
    const [synced, setSynced] = useState(lead.note);
    /** Adopt a refetched note during render while the field holds no unsaved edit. */
    if (synced !== lead.note) {
        setSynced(lead.note);
        if (normalizeNote(draft) === synced) setDraft(lead.note ?? "");
    }

    function save() {
        if (update.isPending) return;
        const next = normalizeNote(draft);
        if (next === lead.note) return;
        update.mutate({ id: lead.id, note: next });
    }

    return (
        <Input
            value={draft}
            maxLength={2000}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={save}
            onKeyDown={(event) => {
                if (event.key === "Enter") save();
                if (event.key === "Escape") setDraft(lead.note ?? "");
            }}
            placeholder={t("notePlaceholder")}
            aria-label={t("noteFor", { phone: lead.phone_masked })}
            title={draft || undefined}
            readOnly={update.isPending}
            aria-busy={update.isPending || undefined}
            className="h-7 border-transparent bg-transparent text-ui hover:border-input focus-visible:bg-field @max-4xl:h-9 @max-4xl:border-input @max-4xl:bg-field"
        />
    );
}

/**
 * Saves a status the operator picked but that has not settled yet when the row unmounts: a tab,
 * page or search change inside the 1.2 s window would otherwise drop it with nothing on screen to
 * say so. `useSettleMutation` leaves save-on-unmount to its caller; a failed write still reaches the
 * global error toast.
 */
function useFlushOnUnmount(isDebouncing: boolean, flush: () => Promise<void>) {
    const latest = useRef({ isDebouncing, flush });
    useEffect(() => {
        latest.current = { isDebouncing, flush };
    }, [isDebouncing, flush]);
    useEffect(
        () => () => {
            if (latest.current.isDebouncing) latest.current.flush().catch(() => undefined);
        },
        [],
    );
}

/**
 * Keeps keyboard focus on the list when the focused row leaves it: a status change on a filtered
 * tab refetches the page without that row, and its focused select would otherwise drop focus to
 * `<body>`. Focus moves to the status select of the row that took its place (or the new last row),
 * or to the active tab when the page is empty.
 */
function useRowFocusKeeper(rows: Lead[]) {
    const last = useRef<{ id: number; index: number } | null>(null);
    useEffect(() => {
        const seen = last.current;
        if (seen === null || rows.some((lead) => lead.id === seen.id)) return;
        last.current = null;
        const active = document.activeElement;
        if (active !== null && active !== document.body) return;
        const next = rows[Math.min(seen.index, rows.length - 1)];
        const target = next
            ? document.querySelector<HTMLElement>(`[data-lead="${next.id}"] [data-slot=select-trigger]`)
            : document.querySelector<HTMLElement>("[role=tab][aria-selected=true]");
        target?.focus();
    }, [rows]);
    const onFocus = useCallback(
        (event: FocusEvent<HTMLElement>) => {
            const id = Number(event.target.closest<HTMLElement>("[data-lead]")?.dataset.lead);
            const index = rows.findIndex((lead) => lead.id === id);
            last.current = index === -1 ? null : { id, index };
        },
        [rows],
    );
    return { onFocus };
}
