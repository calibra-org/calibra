"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { ConsoleSelect } from "#/components/ConsoleSelect";
import { PageHeader } from "#/components/PageHeader";
import { Page, Panel } from "#/components/Panel";
import { StatusPill } from "#/components/StatusPill";
import { localizedName, SupportSubnav } from "#/components/support/SupportParts";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Dialog } from "#/components/ui/dialog";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { Textarea } from "#/components/ui/textarea";
import { CheckCircle2, Megaphone, Pencil, Plus, Trash2 } from "#/icons";
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import {
    INCIDENT_STATUSES,
    usePostIncidentUpdate,
    useSupportCategories,
    useSupportIncidentCrud,
    useSupportIncidents,
} from "#/lib/queries/support";
import { incidentStatusTone } from "#/lib/support";
import type { SupportIncident } from "#/lib/types";

type SupportT = ReturnType<typeof useTranslations<"Support">>;

/**
 * Console → Support → Incidents (`docs/support.md` §3 "Incidents"): a platform problem the shops
 * see as a banner in their dashboard and in the new-ticket sheet. Each card shows its status, the
 * topics it touches, how many tickets and shops are linked, and its update history. «انتشار
 * به‌روزرسانی» posts one templated public message on every linked ticket and texts each shop once;
 * posting `resolved` also solves the linked tickets.
 */
export function SupportIncidentsView() {
    const t = useTranslations("Support");
    const incidents = useSupportIncidents();
    const crud = useSupportIncidentCrud({ saved: t("incidents.saved"), deleted: t("incidents.deleted") });
    const [editing, setEditing] = useState<SupportIncident | "new" | null>(null);
    const [posting, setPosting] = useState<SupportIncident | null>(null);
    const [deleting, setDeleting] = useState<SupportIncident | null>(null);
    const rows = incidents.data ?? [];
    const active = rows.filter((row) => row.status !== "resolved");
    const resolved = rows.filter((row) => row.status === "resolved");

    return (
        <Page>
            <PageHeader
                title={t("incidents.title")}
                description={t("incidents.subtitle")}
                actions={
                    <Button variant="primary" onClick={() => setEditing("new")}>
                        <Plus className="size-4" aria-hidden="true" />
                        {t("incidents.new")}
                    </Button>
                }
            />
            <SupportSubnav />

            {incidents.isPending ? (
                <Skeleton className="h-40 w-full" />
            ) : rows.length === 0 ? (
                <EmptyState icon={CheckCircle2} title={t("incidents.empty")} description={t("incidents.emptyBody")} />
            ) : (
                <div className="flex flex-col gap-4">
                    {active.map((incident) => (
                        <IncidentCard
                            key={incident.id}
                            incident={incident}
                            onPost={() => setPosting(incident)}
                            onEdit={() => setEditing(incident)}
                            onDelete={() => setDeleting(incident)}
                            t={t}
                        />
                    ))}
                    {resolved.length > 0 ? (
                        <h2 className="mt-2 font-semibold text-muted-foreground text-sm">{t("incidents.resolvedTitle")}</h2>
                    ) : null}
                    {resolved.map((incident) => (
                        <IncidentCard
                            key={incident.id}
                            incident={incident}
                            onPost={() => setPosting(incident)}
                            onEdit={() => setEditing(incident)}
                            onDelete={() => setDeleting(incident)}
                            t={t}
                        />
                    ))}
                </div>
            )}

            <OverlayTarget target={editing} identity={(row) => (row === "new" ? "new" : row.id)}>
                {(row, { open }) => (
                    <IncidentDialog
                        open={open}
                        incident={row === "new" ? null : row}
                        onClose={() => setEditing(null)}
                        onSave={(input) =>
                            row === "new"
                                ? crud.create.mutateAsync(input).then(() => setEditing(null))
                                : crud.update.mutateAsync({ id: row.id, input }).then(() => setEditing(null))
                        }
                        t={t}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={posting} identity={(row) => row.id}>
                {(row, { open }) => <PostUpdateDialog open={open} incident={row} onClose={() => setPosting(null)} t={t} />}
            </OverlayTarget>
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("incidents.deleteTitle", { title: row.title })}
                        description={t("incidents.deleteBody")}
                        confirmLabel={t("common.delete")}
                        cancelLabel={t("common.cancel")}
                        tone="danger"
                        onConfirm={() => crud.remove.mutateAsync(row.id).then(() => setDeleting(null))}
                    />
                )}
            </OverlayTarget>
        </Page>
    );
}

function IncidentCard({
    incident,
    onPost,
    onEdit,
    onDelete,
    t,
}: {
    incident: SupportIncident;
    onPost: () => void;
    onEdit: () => void;
    onDelete: () => void;
    t: SupportT;
}) {
    const locale = useLocale();
    const categories = useSupportCategories();
    const names = new Map((categories.data ?? []).map((c) => [c.key, localizedName(c.name, locale, c.key)]));
    return (
        <Panel
            title={
                <span className="flex flex-wrap items-center gap-2">
                    <bdi dir="auto">{incident.title}</bdi>
                    <StatusPill tone={incidentStatusTone(incident.status)}>{t(`incidentStatus.${incident.status}`)}</StatusPill>
                </span>
            }
            description={t("incidents.meta", {
                started: formatRelativeTime(incident.started_at, locale),
                tickets: formatNumber(incident.tickets, locale),
                open: formatNumber(incident.open_tickets, locale),
                shops: formatNumber(incident.shops, locale),
            })}
            action={
                <>
                    <Button variant="secondary" size="sm" onClick={onPost}>
                        <Megaphone className="size-4" aria-hidden="true" />
                        {t("incidents.post")}
                    </Button>
                    <IconButton variant="ghost" size="sm" aria-label={t("common.edit")} title={t("common.edit")} onClick={onEdit}>
                        <Pencil className="size-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                        variant="ghost"
                        size="sm"
                        aria-label={t("common.delete")}
                        title={t("common.delete")}
                        onClick={onDelete}
                    >
                        <Trash2 className="size-4" aria-hidden="true" />
                    </IconButton>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                {incident.affected_categories.length > 0 ? (
                    <p className="flex flex-wrap gap-1 text-xs">
                        {incident.affected_categories.map((key) => (
                            <span key={key} className="rounded-sm bg-secondary px-1.5 py-0.5">
                                {names.get(key) ?? key}
                            </span>
                        ))}
                    </p>
                ) : null}
                {incident.body ? (
                    <p dir="auto" className="whitespace-pre-wrap text-sm">
                        {incident.body}
                    </p>
                ) : null}
                {incident.updates.length > 0 ? (
                    <ol className="flex flex-col gap-2 border-border-subtle border-s-2 ps-3">
                        {incident.updates.map((update) => (
                            <li key={update.id} className="flex flex-col gap-0.5 text-sm">
                                <span className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
                                    <StatusPill tone={incidentStatusTone(update.status)}>
                                        {t(`incidentStatus.${update.status}`)}
                                    </StatusPill>
                                    <span title={formatDateTime(update.created_at, locale)}>
                                        {formatRelativeTime(update.created_at, locale)}
                                    </span>
                                    {update.posted_by ? <bdi dir="auto">{update.posted_by}</bdi> : null}
                                </span>
                                <span dir="auto" className="whitespace-pre-wrap">
                                    {update.body}
                                </span>
                            </li>
                        ))}
                    </ol>
                ) : null}
            </div>
        </Panel>
    );
}

function IncidentDialog({
    open,
    incident,
    onClose,
    onSave,
    t,
}: {
    open: boolean;
    incident: SupportIncident | null;
    onClose: () => void;
    onSave: (input: { title: string; body: string; status: string; affected_categories: string[] }) => Promise<unknown>;
    t: SupportT;
}) {
    const locale = useLocale();
    const categories = useSupportCategories();
    const [title, setTitle] = useState(incident?.title ?? "");
    const [body, setBody] = useState(incident?.body ?? "");
    const [status, setStatus] = useState<string>(incident?.status ?? "investigating");
    const [affected, setAffected] = useState<string[]>(incident?.affected_categories ?? []);
    const [saving, setSaving] = useState(false);
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && onClose()}
            title={incident ? t("incidents.editTitle") : t("incidents.newTitle")}
            description={incident ? undefined : t("incidents.newBody")}
            size="lg"
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        {t("common.cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        disabled={title.trim() === "" || saving}
                        onClick={() => {
                            setSaving(true);
                            onSave({ title: title.trim(), body: body.trim(), status, affected_categories: affected }).finally(
                                () => setSaving(false),
                            );
                        }}
                    >
                        {t("common.save")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="incident-title">{t("incidents.fieldTitle")}</Label>
                    <Input
                        id="incident-title"
                        dir="auto"
                        value={title}
                        maxLength={160}
                        onChange={(e) => setTitle(e.target.value)}
                    />
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="incident-body">{t("incidents.fieldBody")}</Label>
                    <Textarea
                        id="incident-body"
                        dir="auto"
                        rows={4}
                        value={body}
                        maxLength={4000}
                        onChange={(e) => setBody(e.target.value)}
                    />
                </div>
                {incident ? null : (
                    <div className="flex flex-col gap-1.5">
                        <Label>{t("incidents.fieldStatus")}</Label>
                        <ConsoleSelect
                            value={status}
                            onValueChange={setStatus}
                            ariaLabel={t("incidents.fieldStatus")}
                            options={INCIDENT_STATUSES.filter((s) => s !== "resolved").map((s) => ({
                                value: s,
                                label: t(`incidentStatus.${s}`),
                            }))}
                        />
                    </div>
                )}
                <fieldset className="flex flex-col gap-1.5">
                    <legend className="mb-1 font-medium text-sm">{t("incidents.fieldTopics")}</legend>
                    <div className="grid grid-cols-2 gap-2">
                        {(categories.data ?? []).map((category) => (
                            <label key={category.key} className="flex items-center gap-2 text-sm">
                                <Checkbox
                                    checked={affected.includes(category.key)}
                                    onCheckedChange={(v) =>
                                        setAffected((current) =>
                                            v === true
                                                ? [...current, category.key]
                                                : current.filter((key) => key !== category.key),
                                        )
                                    }
                                />
                                {localizedName(category.name, locale, category.key)}
                            </label>
                        ))}
                    </div>
                </fieldset>
            </div>
        </Dialog>
    );
}

function PostUpdateDialog({
    open,
    incident,
    onClose,
    t,
}: {
    open: boolean;
    incident: SupportIncident;
    onClose: () => void;
    t: SupportT;
}) {
    const locale = useLocale();
    const post = usePostIncidentUpdate(t("incidents.posted"));
    const [status, setStatus] = useState<string>(incident.status);
    const [body, setBody] = useState("");
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && onClose()}
            title={t("incidents.postTitle", { title: incident.title })}
            description={t("incidents.postBody", {
                tickets: formatNumber(incident.open_tickets, locale),
                shops: formatNumber(incident.shops, locale),
            })}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        {t("common.cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        disabled={body.trim() === "" || post.isPending}
                        onClick={() => post.mutate({ id: incident.id, status, body: body.trim() }, { onSuccess: onClose })}
                    >
                        <Megaphone className="size-4" aria-hidden="true" />
                        {t("incidents.broadcast")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                    <Label>{t("incidents.fieldStatus")}</Label>
                    <ConsoleSelect
                        value={status}
                        onValueChange={setStatus}
                        ariaLabel={t("incidents.fieldStatus")}
                        options={INCIDENT_STATUSES.map((s) => ({ value: s, label: t(`incidentStatus.${s}`) }))}
                    />
                    {status === "resolved" ? <p className="text-warning text-xs">{t("incidents.resolveHint")}</p> : null}
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="incident-update">{t("incidents.fieldUpdate")}</Label>
                    <Textarea
                        id="incident-update"
                        dir="auto"
                        rows={4}
                        value={body}
                        maxLength={4000}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder={t("incidents.updatePlaceholder")}
                    />
                </div>
            </div>
        </Dialog>
    );
}
