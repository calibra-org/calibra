"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { ConsoleSelect } from "#/components/ConsoleSelect";
import { PageHeader } from "#/components/PageHeader";
import { FilterBar, Page } from "#/components/Panel";
import { ToneDot } from "#/components/StatusPill";
import { localizedName, SupportSubnav } from "#/components/support/SupportParts";
import { TabStrip } from "#/components/TabStrip";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Textarea } from "#/components/ui/textarea";
import { Lightbulb, Pencil, Plus, ThumbsUp, Trash2 } from "#/icons";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import { FEATURE_STATUSES, useSupportCategories, useSupportFeatureCrud, useSupportFeatures } from "#/lib/queries/support";
import { useFlushOnUnmount, useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { featureStatusTone, foldedMatch } from "#/lib/support";
import type { SupportFeatureRequest } from "#/lib/types";

type SupportT = ReturnType<typeof useTranslations<"Support">>;
type Tab = "all" | (typeof FEATURE_STATUSES)[number];
const TABS: Tab[] = ["all", ...FEATURE_STATUSES];
const NONE = "__none";

/**
 * Console → Support → Feature requests (`docs/support.md` §3): the tracker «درخواست قابلیت» tickets
 * link to. Each row shows its +1 count (distinct shops), topic, status and age. The status select is
 * settle-then-persist; moving one to «منتشر شد» tells every linked shop once.
 */
export function SupportFeaturesView() {
    const t = useTranslations("Support");
    const locale = useLocale();
    const features = useSupportFeatures();
    const categories = useSupportCategories();
    const crud = useSupportFeatureCrud({ saved: t("features.saved"), deleted: t("features.deleted") });
    const [tab, setTab] = useState<Tab>("all");
    const [q, setQ] = useState("");
    const [editing, setEditing] = useState<SupportFeatureRequest | "new" | null>(null);
    const [deleting, setDeleting] = useState<SupportFeatureRequest | null>(null);
    const all = features.data ?? [];
    const rows = all
        .filter((row) => (tab === "all" || row.status === tab) && foldedMatch(q, row.title, row.body))
        .sort((a, b) => b.votes_count - a.votes_count);
    const counts = Object.fromEntries(
        TABS.map((key) => [key, key === "all" ? all.length : all.filter((row) => row.status === key).length]),
    );
    const names = new Map((categories.data ?? []).map((c) => [c.key, localizedName(c.name, locale, c.key)]));

    return (
        <Page>
            <PageHeader
                title={t("features.title")}
                description={t("features.subtitle")}
                actions={
                    <Button variant="primary" onClick={() => setEditing("new")}>
                        <Plus className="size-4" aria-hidden="true" />
                        {t("features.new")}
                    </Button>
                }
            />
            <SupportSubnav />
            <TabStrip
                label={t("features.tabs")}
                value={tab}
                onChange={setTab}
                items={TABS.map((key) => ({
                    key,
                    label: key === "all" ? t("features.all") : t(`featureStatus.${key}`),
                    count: features.data ? counts[key] : undefined,
                }))}
            />
            <FilterBar>
                <Input
                    type="search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={t("features.search")}
                    aria-label={t("features.search")}
                    className="w-full sm:max-w-xs"
                />
            </FilterBar>

            {features.isPending ? (
                <Skeleton className="h-40 w-full" />
            ) : rows.length === 0 ? (
                <EmptyState icon={Lightbulb} title={t("features.empty")} description={t("features.emptyBody")} />
            ) : (
                <div className="mission-panel overflow-hidden">
                    <Table className="console-table">
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-20">{t("features.colVotes")}</TableHead>
                                <TableHead>{t("features.colTitle")}</TableHead>
                                <TableHead className="w-40">{t("features.colTopic")}</TableHead>
                                <TableHead className="w-44">{t("features.colStatus")}</TableHead>
                                <TableHead className="w-28">{t("features.colAge")}</TableHead>
                                <TableHead className="w-20" />
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.map((row) => (
                                <TableRow key={row.id}>
                                    <TableCell>
                                        <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                                            <ThumbsUp className="size-3.5 text-muted-foreground" aria-hidden="true" />
                                            {formatNumber(row.votes_count, locale)}
                                        </span>
                                    </TableCell>
                                    <TableCell className="max-w-0">
                                        <bdi dir="auto" className="block truncate font-medium" title={row.body || row.title}>
                                            {row.title}
                                        </bdi>
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                        {row.category_key ? (names.get(row.category_key) ?? row.category_key) : "—"}
                                    </TableCell>
                                    <TableCell>
                                        <FeatureStatusSelect
                                            feature={row}
                                            onCommit={(status) => crud.update.mutateAsync({ id: row.id, input: { status } })}
                                            t={t}
                                        />
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                        {formatRelativeTime(row.created_at, locale)}
                                    </TableCell>
                                    <TableCell>
                                        <span className="flex justify-end">
                                            <IconButton
                                                variant="ghost"
                                                size="xs"
                                                aria-label={t("common.edit")}
                                                onClick={() => setEditing(row)}
                                            >
                                                <Pencil className="size-3.5" aria-hidden="true" />
                                            </IconButton>
                                            <IconButton
                                                variant="ghost"
                                                size="xs"
                                                aria-label={t("common.delete")}
                                                onClick={() => setDeleting(row)}
                                            >
                                                <Trash2 className="size-3.5" aria-hidden="true" />
                                            </IconButton>
                                        </span>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}

            <OverlayTarget target={editing} identity={(row) => (row === "new" ? "new" : row.id)}>
                {(row, { open }) => (
                    <FeatureDialog
                        open={open}
                        feature={row === "new" ? null : row}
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
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("features.deleteTitle", { title: row.title })}
                        description={t("features.deleteBody")}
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

function FeatureStatusSelect({
    feature,
    onCommit,
    t,
}: {
    feature: SupportFeatureRequest;
    onCommit: (status: string) => Promise<unknown>;
    t: SupportT;
}) {
    const settle = useSettleMutation({ committedValue: feature.status as string, mutate: onCommit });
    useFlushOnUnmount(settle.isDebouncing, settle.flush);
    const items = FEATURE_STATUSES.map((status) => ({ value: status, label: t(`featureStatus.${status}`) }));
    return (
        <Select value={settle.pending} onValueChange={(next) => settle.setPending(String(next))} items={items}>
            <SelectTrigger
                className="h-7 w-40 gap-1.5"
                loading={settle.isSaving}
                aria-label={t("features.statusFor", { title: feature.title })}
            >
                <ToneDot tone={featureStatusTone(settle.pending)} />
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                        <span className="inline-flex items-center gap-2">
                            <ToneDot tone={featureStatusTone(item.value)} />
                            {item.label}
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function FeatureDialog({
    open,
    feature,
    onClose,
    onSave,
    t,
}: {
    open: boolean;
    feature: SupportFeatureRequest | null;
    onClose: () => void;
    onSave: (input: { title: string; body: string; status: string; category_key: string | null }) => Promise<unknown>;
    t: SupportT;
}) {
    const locale = useLocale();
    const categories = useSupportCategories();
    const [title, setTitle] = useState(feature?.title ?? "");
    const [body, setBody] = useState(feature?.body ?? "");
    const [category, setCategory] = useState(feature?.category_key ?? NONE);
    const [saving, setSaving] = useState(false);
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && onClose()}
            title={feature ? t("features.editTitle") : t("features.newTitle")}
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
                            onSave({
                                title: title.trim(),
                                body: body.trim(),
                                status: feature?.status ?? "open",
                                category_key: category === NONE ? null : category,
                            }).finally(() => setSaving(false));
                        }}
                    >
                        {t("common.save")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="feature-title">{t("features.fieldTitle")}</Label>
                    <Input
                        id="feature-title"
                        dir="auto"
                        value={title}
                        maxLength={160}
                        onChange={(e) => setTitle(e.target.value)}
                    />
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="feature-body">{t("features.fieldBody")}</Label>
                    <Textarea
                        id="feature-body"
                        dir="auto"
                        rows={4}
                        value={body}
                        maxLength={4000}
                        onChange={(e) => setBody(e.target.value)}
                    />
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label>{t("features.colTopic")}</Label>
                    <ConsoleSelect
                        value={category}
                        onValueChange={setCategory}
                        ariaLabel={t("features.colTopic")}
                        options={[
                            { value: NONE, label: "—" },
                            ...(categories.data ?? []).map((c) => ({
                                value: c.key,
                                label: localizedName(c.name, locale, c.key),
                            })),
                        ]}
                    />
                </div>
            </div>
        </Dialog>
    );
}
