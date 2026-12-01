"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { DataTable } from "#/components/DataTable";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { Pencil, Plus, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminCollection,
    useCollections,
    useDeleteCollection,
    useReorderCollections,
    useSaveCollection,
} from "#/lib/queries/marketing";
import { useSettingsGroup, useUpdateSettingsGroup } from "#/lib/queries/settings-groups";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";

const NO_COLLECTIONS: AdminCollection[] = [];

/**
 * Marketing → Collections: saved product sets (hand-picked or rule-based) with a public page at
 * `/collections/<slug>` any banner or link can point at. Rows drag to set the order (also the order
 * of the home rails); the public / home switches and the "keep automatic picks" fallback write
 * through settle-then-persist.
 */
export function CollectionsView() {
    const t = useTranslations("Marketing.collections");
    const commonT = useTranslations("Common");
    const locale = useLocale() as Locale;
    const collections = useCollections();
    const reorder = useReorderCollections();
    const remove = useDeleteCollection();
    const order = useSortableOrder({
        items: collections.data ?? NO_COLLECTIONS,
        getId: (row: AdminCollection) => row.id,
        persist: reorder.mutateAsync,
    });
    const [deleting, setDeleting] = useState<AdminCollection | null>(null);

    const confirmDelete = () => {
        if (deleting === null) return;
        remove.mutate(deleting.id, {
            onSuccess: () => toast.add({ title: t("deleted"), timeout: 2500, data: { tone: "success" } }),
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("deleteError"), timeout: 4000, data: { tone: "error" } }),
            onSettled: () => setDeleting(null),
        });
    };

    return (
        <FillPage className="gap-5">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                actions={
                    <Button variant="primary" size="sm" className="gap-1.5" asChild>
                        <Link href={"/marketing/collections/new" as never}>
                            <Plus aria-hidden="true" className="size-4" />
                            {t("add")}
                        </Link>
                    </Button>
                }
            />
            <FallbackSwitch />
            <DataTable
                isRefetching={collections.isPlaceholderData}
                stackOnMobile
                rows={order.ordered}
                getRowKey={(row) => row.id}
                sortable={{
                    id: "collections",
                    getLabel: (row) => row.title,
                    onReorder: (ids) => order.reorder(ids as number[]),
                    disabled: order.isSaving,
                }}
                emptyState={collections.isPending ? t("loading") : t("empty")}
                columns={[
                    {
                        id: "title",
                        header: t("columns.title"),
                        card: "title",
                        cell: (row) => (
                            <div className="flex min-w-0 flex-col">
                                <Link
                                    href={`/marketing/collections/${row.id}` as never}
                                    className="truncate font-medium hover:underline"
                                >
                                    {row.title}
                                </Link>
                                <span className="truncate font-mono text-muted-foreground text-xs" dir="ltr">
                                    /collections/{row.slug}
                                </span>
                            </div>
                        ),
                    },
                    {
                        id: "type",
                        header: t("columns.type"),
                        cell: (row) => (
                            <StatusBadge tone={row.type === "rule" ? "info" : "neutral"}>{t(`types.${row.type}`)}</StatusBadge>
                        ),
                    },
                    {
                        id: "count",
                        header: t("columns.count"),
                        className: "text-end",
                        cell: (row) => <span className="tabular-nums">{formatNumber(row.product_count, locale)}</span>,
                    },
                    {
                        id: "public",
                        header: t("columns.public"),
                        cell: (row) => <FlagSwitch collection={row} flag="is_public" label={t("columns.public")} />,
                    },
                    {
                        id: "home",
                        header: t("columns.home"),
                        cell: (row) => <FlagSwitch collection={row} flag="show_on_home" label={t("columns.home")} />,
                    },
                    {
                        id: "actions",
                        header: <span className="sr-only">{commonT("actions")}</span>,
                        className: "w-24 text-end",
                        pinned: "end",
                        card: "actions",
                        cell: (row) => (
                            <div className="flex justify-end gap-1">
                                <IconButton variant="ghost" size="sm" aria-label={commonT("edit")} asChild>
                                    <Link href={`/marketing/collections/${row.id}` as never}>
                                        <Pencil aria-hidden="true" />
                                    </Link>
                                </IconButton>
                                <IconButton
                                    variant="ghost"
                                    size="sm"
                                    tone="danger"
                                    aria-label={commonT("delete")}
                                    onClick={() => setDeleting(row)}
                                >
                                    <Trash2 aria-hidden="true" />
                                </IconButton>
                            </div>
                        ),
                    },
                ]}
            />
            <OverlayTarget target={deleting}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("deleteTitle", { name: row.title })}
                        description={t("deleteBody")}
                        confirmLabel={commonT("delete")}
                        cancelLabel={commonT("cancel")}
                        tone="danger"
                        isConfirming={remove.isPending}
                        onConfirm={confirmDelete}
                    />
                )}
            </OverlayTarget>
        </FillPage>
    );
}

/** A row's public / home switch (settle-then-persist; the API no-ops an unchanged value). */
function FlagSwitch({
    collection,
    flag,
    label,
}: {
    collection: AdminCollection;
    flag: "is_public" | "show_on_home";
    label: string;
}) {
    const t = useTranslations("Marketing.collections");
    const save = useSaveCollection();
    const { pending, setPending } = useSettleMutation({
        committedValue: collection[flag],
        mutate: (next: boolean) =>
            save.mutateAsync({ id: collection.id, body: { [flag]: next } }).catch((error: unknown) => {
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });
                throw error;
            }),
    });
    return <Switch checked={pending} onCheckedChange={(next) => setPending(next)} aria-label={`${label}: ${collection.title}`} />;
}

/** "With no home collection live, keep the automatic picks rail" — the collections fallback. */
function FallbackSwitch() {
    const t = useTranslations("Marketing.collections");
    const group = useSettingsGroup("merchandising");
    const update = useUpdateSettingsGroup("merchandising");
    const { pending, setPending } = useSettleMutation({
        committedValue: group.data?.values.collections_fallback !== false,
        mutate: (next: boolean) => update.mutateAsync({ collections_fallback: next }),
    });
    return (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium text-sm">{t("fallbackTitle")}</span>
                <span className="text-muted-foreground text-xs">{t("fallbackBody")}</span>
            </div>
            <Switch
                checked={pending}
                disabled={group.isPending}
                onCheckedChange={(next) => setPending(next)}
                aria-label={t("fallbackTitle")}
            />
        </div>
    );
}
