"use client";

import { SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback, useState } from "react";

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
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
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
 * the masked number with a copy button, the shop name or Instagram handle, which CTA it came from,
 * the status select (settle-then-persist, one PATCH per settled change) and a free-text note saved
 * on blur.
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
                    <div className="mission-panel overflow-hidden">
                        <Table className="console-table">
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
                                              <TableCell colSpan={COLUMNS}>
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
            <TableCell>
                <div className="flex flex-col gap-0.5" title={formatDateTime(lead.created_at, locale)}>
                    <span className="truncate">{formatRelativeTime(lead.created_at, locale)}</span>
                    {lead.submit_count > 1 ? (
                        <span className="truncate text-muted-foreground text-xs">
                            {t("repeat", { count: formatNumber(lead.submit_count, locale) })}
                        </span>
                    ) : null}
                </div>
            </TableCell>
            <TableCell>
                <PhoneCell lead={lead} t={t} />
            </TableCell>
            <TableCell className="max-w-64">
                <ShopCell shopName={lead.shop_name} t={t} />
            </TableCell>
            <TableCell>
                <RefCell refCode={lead.source_ref} t={t} />
            </TableCell>
            <TableCell>
                <StatusSelect lead={lead} t={t} />
            </TableCell>
            <TableCell>
                <NoteInput lead={lead} t={t} />
            </TableCell>
        </TableRow>
    );
}

/** The masked number (what the list shows) and a copy button that copies the full one for a call back. */
function PhoneCell({ lead, t }: { lead: Lead; t: LeadsT }) {
    return (
        <span className="inline-flex items-center gap-1">
            <bdi dir="ltr" className="font-mono text-[0.8125rem] tabular-nums">
                {lead.phone_masked}
            </bdi>
            <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("copyPhone", { phone: lead.phone_masked })}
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
    const items = LEAD_STATUSES.map((status) => ({ value: status, label: t(`status_${status}`) }));
    return (
        <Select value={settle.pending} onValueChange={(next) => settle.setPending(next as LeadStatus)} items={items}>
            <SelectTrigger
                className="h-7 w-36 gap-1.5"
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
 * trimmed text differs from the stored note. Escape restores the stored note.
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
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") setDraft(lead.note ?? "");
            }}
            placeholder={t("notePlaceholder")}
            aria-label={t("noteFor", { phone: lead.phone_masked })}
            title={draft || undefined}
            disabled={update.isPending}
            className="h-7 border-transparent bg-transparent text-ui hover:border-input focus-visible:bg-field"
        />
    );
}
