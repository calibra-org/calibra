"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { TimePicker } from "@raayti/panel-kit/date-picker";
import { useLocale, useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useState } from "react";

import { ConsoleSelect } from "#/components/ConsoleSelect";
import { DateInput } from "#/components/DateInput";
import { PageHeader } from "#/components/PageHeader";
import { Page, Panel } from "#/components/Panel";
import { formatDuration, SupportSubnav } from "#/components/support/SupportParts";
import { TabStrip } from "#/components/TabStrip";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Lock, Plus, Trash2 } from "#/icons";
import { formatCalendarDate, formatNumber } from "#/lib/format";
import {
    SUPPORT_PRIORITIES,
    useSupportCalendar,
    useSupportHolidayCrud,
    useSupportHolidays,
    useSupportSlaPolicies,
    useSupportSlaPolicyCrud,
    useUpdateSupportCalendar,
} from "#/lib/queries/support";
import type { SupportCalendar, SupportHoliday, SupportSlaPolicy } from "#/lib/types";

import { CategoriesSection, MacrosSection, SnippetsSection, TeamsSection } from "./settings-catalog";

type SupportT = ReturnType<typeof useTranslations<"Support">>;

const TABS = ["calendar", "sla", "categories", "macros", "snippets", "teams"] as const;
const DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;
type Day = (typeof DAYS)[number];

/**
 * Console → Support → Settings: the business calendar and Iranian holidays, the SLA matrix, topics
 * (drag-ordered, never a number field), macros, help snippets and teams. Owners edit the catalog;
 * other operators read it and may keep personal macros (the API enforces both).
 */
export function SupportSettingsView({ canEdit }: { canEdit: boolean }) {
    const t = useTranslations("Support");
    const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(TABS).withDefault("calendar"));
    return (
        <Page>
            <PageHeader
                title={t("settings.title")}
                description={t("settings.subtitle")}
                badges={
                    canEdit ? null : (
                        <span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
                            <Lock className="size-3.5" aria-hidden="true" />
                            {t("settings.readOnly")}
                        </span>
                    )
                }
            />
            <SupportSubnav />
            <TabStrip
                label={t("settings.tabs")}
                value={tab}
                onChange={(key) => void setTab(key === "calendar" ? null : key)}
                items={TABS.map((key) => ({ key, label: t(`settings.tab.${key}`) }))}
            />
            {tab === "calendar" ? (
                <div className="grid items-start gap-4 xl:grid-cols-2">
                    <CalendarSection canEdit={canEdit} t={t} />
                    <HolidaysSection canEdit={canEdit} t={t} />
                </div>
            ) : null}
            {tab === "sla" ? <SlaSection canEdit={canEdit} t={t} /> : null}
            {tab === "categories" ? <CategoriesSection canEdit={canEdit} /> : null}
            {tab === "macros" ? <MacrosSection canShare={canEdit} /> : null}
            {tab === "snippets" ? <SnippetsSection canEdit={canEdit} /> : null}
            {tab === "teams" ? <TeamsSection canEdit={canEdit} /> : null}
        </Page>
    );
}

/** The weekly hours (Tehran time), one window per day; a day without a window is closed. */
function CalendarSection({ canEdit, t }: { canEdit: boolean; t: SupportT }) {
    const calendar = useSupportCalendar();
    if (!calendar.data) return <Skeleton className="h-80 w-full" />;
    return <CalendarForm key={JSON.stringify(calendar.data.weekly)} calendar={calendar.data} canEdit={canEdit} t={t} />;
}

function CalendarForm({ calendar, canEdit, t }: { calendar: SupportCalendar; canEdit: boolean; t: SupportT }) {
    const save = useUpdateSupportCalendar(t("settings.saved"));
    const [weekly, setWeekly] = useState(calendar.weekly);
    const [halfDay, setHalfDay] = useState(calendar.half_day_end);
    const dirty = JSON.stringify(weekly) !== JSON.stringify(calendar.weekly) || halfDay !== calendar.half_day_end;
    const setDay = (day: Day, windows: { start: string; end: string }[]) =>
        setWeekly((current) => ({ ...current, [day]: windows }));
    return (
        <Panel
            title={t("settings.hoursTitle")}
            description={t("settings.hoursHint")}
            action={
                canEdit ? (
                    <Button
                        variant="primary"
                        size="sm"
                        disabled={!dirty || save.isPending}
                        onClick={() => save.mutate({ weekly, half_day_end: halfDay })}
                    >
                        {t("common.save")}
                    </Button>
                ) : null
            }
        >
            <ul className="flex flex-col divide-y divide-border-subtle">
                {DAYS.map((day) => {
                    const slot = weekly[day][0];
                    const open = slot !== undefined;
                    return (
                        <li key={day} className="flex flex-wrap items-center gap-3 py-2">
                            <span className="w-20 font-medium text-sm">{t(`weekday.${day}`)}</span>
                            <label className="flex items-center gap-2 text-muted-foreground text-xs">
                                <Switch
                                    checked={open}
                                    disabled={!canEdit}
                                    onCheckedChange={(next) => setDay(day, next ? [{ start: "09:00", end: "18:00" }] : [])}
                                />
                                {open ? t("settings.open") : t("settings.closed")}
                            </label>
                            {open ? (
                                <span className="flex items-center gap-2" dir="ltr">
                                    <TimePicker
                                        value={slot.start}
                                        disabled={!canEdit}
                                        clearable={false}
                                        label={t("settings.startOf", { day: t(`weekday.${day}`) })}
                                        onChange={(next) => setDay(day, [{ start: next ?? slot.start, end: slot.end }])}
                                        className="w-28"
                                    />
                                    <span className="text-muted-foreground">–</span>
                                    <TimePicker
                                        value={slot.end}
                                        disabled={!canEdit}
                                        clearable={false}
                                        allowEndOfDay
                                        label={t("settings.endOf", { day: t(`weekday.${day}`) })}
                                        onChange={(next) => setDay(day, [{ start: slot.start, end: next ?? slot.end }])}
                                        className="w-28"
                                    />
                                </span>
                            ) : null}
                        </li>
                    );
                })}
            </ul>
            <div className="mt-3 flex flex-wrap items-center gap-3 border-border-subtle border-t pt-3">
                <Label htmlFor="half-day-end" className="text-sm">
                    {t("settings.halfDayEnd")}
                </Label>
                <TimePicker
                    id="half-day-end"
                    value={halfDay}
                    disabled={!canEdit}
                    clearable={false}
                    label={t("settings.halfDayEnd")}
                    onChange={(next) => setHalfDay(next ?? halfDay)}
                    className="w-28"
                />
                <span className="text-muted-foreground text-xs">{t("settings.halfDayHint")}</span>
            </div>
            <p className="mt-2 text-muted-foreground text-xs">{t("settings.timezone", { tz: calendar.timezone })}</p>
        </Panel>
    );
}

/** The holiday table: full or half days, fixed (solar) or lunar (operators fix moon-sighting shifts). */
function HolidaysSection({ canEdit, t }: { canEdit: boolean; t: SupportT }) {
    const locale = useLocale();
    const holidays = useSupportHolidays();
    const crud = useSupportHolidayCrud({ saved: t("settings.holidaySaved"), deleted: t("settings.holidayDeleted") });
    const [date, setDate] = useState("");
    const [title, setTitle] = useState("");
    const [halfDay, setHalfDay] = useState(false);
    const [deleting, setDeleting] = useState<SupportHoliday | null>(null);
    const [today] = useState(() => new Date().toISOString().slice(0, 10));
    const rows = [...(holidays.data ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    const upcoming = rows.filter((row) => row.date >= today);
    return (
        <Panel
            title={t("settings.holidaysTitle")}
            description={t("settings.holidaysHint", { n: formatNumber(upcoming.length, locale) })}
            flush
        >
            {canEdit ? (
                <form
                    className="flex flex-wrap items-end gap-2 border-border-subtle border-b px-4 py-3"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (!date || title.trim() === "") return;
                        crud.create.mutate(
                            { date, title: title.trim(), kind: "custom", half_day: halfDay },
                            {
                                onSuccess: () => {
                                    setDate("");
                                    setTitle("");
                                    setHalfDay(false);
                                },
                            },
                        );
                    }}
                >
                    <div className="flex flex-col gap-1">
                        <Label htmlFor="holiday-date" className="text-xs">
                            {t("settings.holidayDate")}
                        </Label>
                        <DateInput id="holiday-date" value={date} onChange={setDate} ariaLabel={t("settings.holidayDate")} />
                    </div>
                    <div className="flex min-w-40 flex-1 flex-col gap-1">
                        <Label htmlFor="holiday-title" className="text-xs">
                            {t("settings.holidayTitle")}
                        </Label>
                        <Input
                            id="holiday-title"
                            dir="auto"
                            value={title}
                            maxLength={160}
                            onChange={(e) => setTitle(e.target.value)}
                            className="h-8"
                        />
                    </div>
                    <label className="flex h-8 items-center gap-2 text-xs">
                        <Switch checked={halfDay} onCheckedChange={setHalfDay} />
                        {t("settings.halfDay")}
                    </label>
                    <Button
                        type="submit"
                        size="sm"
                        variant="secondary"
                        disabled={!date || title.trim() === "" || crud.create.isPending}
                    >
                        <Plus className="size-4" aria-hidden="true" />
                        {t("settings.addHoliday")}
                    </Button>
                </form>
            ) : null}
            <div className="max-h-[28rem] overflow-auto">
                <Table className="console-table">
                    <TableBody>
                        {upcoming.map((row) => (
                            <TableRow key={row.id}>
                                <TableCell className="w-36 tabular-nums">{formatCalendarDate(row.date, locale)}</TableCell>
                                <TableCell className="max-w-0">
                                    <bdi dir="auto" className="block truncate" title={row.title}>
                                        {row.title}
                                    </bdi>
                                </TableCell>
                                <TableCell className="w-28 text-muted-foreground text-xs">
                                    {t(`holidayKind.${row.kind}`)}
                                    {row.half_day ? ` · ${t("settings.halfDay")}` : ""}
                                </TableCell>
                                <TableCell className="w-10">
                                    {canEdit ? (
                                        <IconButton
                                            variant="ghost"
                                            size="xs"
                                            aria-label={t("settings.deleteHoliday", { title: row.title })}
                                            onClick={() => setDeleting(row)}
                                        >
                                            <Trash2 className="size-3.5" aria-hidden="true" />
                                        </IconButton>
                                    ) : null}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("settings.deleteHoliday", { title: row.title })}
                        confirmLabel={t("common.delete")}
                        cancelLabel={t("common.cancel")}
                        tone="danger"
                        onConfirm={() => crud.remove.mutateAsync(row.id).then(() => setDeleting(null))}
                    />
                )}
            </OverlayTarget>
        </Panel>
    );
}

/**
 * The SLA matrix: per plan tier and priority, the first-response, next-response and resolution
 * targets in minutes and the clock (business hours or 24/7). A cell saves on blur or Enter, only
 * when it changed.
 */
function SlaSection({ canEdit, t }: { canEdit: boolean; t: SupportT }) {
    const policies = useSupportSlaPolicies();
    const crud = useSupportSlaPolicyCrud({ saved: t("settings.saved") });
    if (!policies.data) return <Skeleton className="h-80 w-full" />;
    const tiers = [...new Set(policies.data.map((p) => p.plan_tier))];
    const order = (p: SupportSlaPolicy) => SUPPORT_PRIORITIES.indexOf(p.priority);
    return (
        <div className="flex flex-col gap-4">
            {tiers.map((tier) => (
                <Panel key={tier} title={t("settings.slaTier", { tier })} description={t("settings.slaHint")} flush>
                    <Table className="console-table">
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-32">{t("field.priority")}</TableHead>
                                <TableHead>{t("settings.firstResponse")}</TableHead>
                                <TableHead>{t("settings.nextResponse")}</TableHead>
                                <TableHead>{t("settings.resolution")}</TableHead>
                                <TableHead className="w-44">{t("settings.clock")}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {policies.data
                                .filter((p) => p.plan_tier === tier)
                                .sort((a, b) => order(a) - order(b))
                                .map((policy) => (
                                    <TableRow key={policy.id}>
                                        <TableCell className="font-medium">{t(`priority.${policy.priority}`)}</TableCell>
                                        {(["first_response_min", "next_response_min", "resolution_min"] as const).map((field) => (
                                            <TableCell key={field}>
                                                <MinutesCell
                                                    value={policy[field]}
                                                    disabled={!canEdit}
                                                    label={t(`settings.${field}`)}
                                                    onCommit={(next) =>
                                                        crud.update.mutate({ id: policy.id, input: { [field]: next } })
                                                    }
                                                    t={t}
                                                />
                                            </TableCell>
                                        ))}
                                        <TableCell>
                                            {canEdit ? (
                                                <ConsoleSelect
                                                    value={policy.clock}
                                                    onValueChange={(clock) =>
                                                        clock !== policy.clock &&
                                                        crud.update.mutate({
                                                            id: policy.id,
                                                            input: { clock: clock as "business" | "calendar" },
                                                        })
                                                    }
                                                    ariaLabel={t("settings.clock")}
                                                    className="h-7 w-40"
                                                    options={[
                                                        { value: "business", label: t("settings.clockBusiness") },
                                                        { value: "calendar", label: t("settings.clockCalendar") },
                                                    ]}
                                                />
                                            ) : (
                                                t(
                                                    policy.clock === "business"
                                                        ? "settings.clockBusiness"
                                                        : "settings.clockCalendar",
                                                )
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                        </TableBody>
                    </Table>
                </Panel>
            ))}
        </div>
    );
}

function MinutesCell({
    value,
    disabled,
    label,
    onCommit,
    t,
}: {
    value: number;
    disabled: boolean;
    label: string;
    onCommit: (next: number) => void;
    t: SupportT;
}) {
    const locale = useLocale();
    const [draft, setDraft] = useState(String(value));
    const [synced, setSynced] = useState(value);
    if (synced !== value) {
        setSynced(value);
        setDraft(String(value));
    }
    function commit() {
        const next = Number.parseInt(draft, 10);
        if (!Number.isFinite(next) || next < 1) {
            setDraft(String(value));
            return;
        }
        if (next !== value) onCommit(next);
    }
    return (
        <span className="flex items-center gap-2">
            <Input
                type="number"
                dir="ltr"
                min={1}
                value={draft}
                disabled={disabled}
                aria-label={label}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === "Enter" && commit()}
                className="h-7 w-24 tabular-nums"
            />
            <span className="text-muted-foreground text-xs">{formatDuration(value, t, locale)}</span>
        </span>
    );
}
