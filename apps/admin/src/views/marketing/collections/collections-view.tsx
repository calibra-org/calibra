"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { DataTable } from "#/components/DataTable";
import { EmptyState } from "#/components/empty-state";
import { useEditingLocale } from "#/components/localized";
import { PageHeader } from "#/components/PageHeader";
import { SettingRow } from "#/components/record/setting-row";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import {
    BooleanMark,
    DataGridCellCount,
    DataGridCellEntity,
    DataGridCellImage,
    DataGridCellType,
} from "#/components/ui/data-grid/cells";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { LayoutGrid, Pencil, Plus, Trash2 } from "#/icons";
import { Link, useRouter } from "#/lib/i18n/navigation";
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
import { routes } from "#/lib/routes";

import { collectionTitle } from "./collection-form";
import { COLLECTION_TYPE_INDICATOR } from "./collection-type";

const NO_COLLECTIONS: AdminCollection[] = [];

/** The collection's cover as a table thumbnail: the smallest variant the API resolved. */
function collectionCover(collection: AdminCollection): string | null {
    const image = collection.image;
    if (image === null) return null;
    return image.thumbnail_url ?? image.medium_url ?? image.url;
}

/**
 * Marketing → Collections: saved product sets (hand-picked or rule-based) with a public page at
 * `/collections/<slug>` any banner or link can point at. Rows drag to set the order (also the order
 * of the home rails); the public / home switches and the "keep automatic picks" fallback write
 * through settle-then-persist.
 */
export function CollectionsView() {
    const t = useTranslations("Marketing.collections");
    const { mainLocale } = useEditingLocale();
    const commonT = useTranslations("Common");
    const locale = useLocale() as Locale;
    const router = useRouter();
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
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                primaryAction={
                    <Button
                        variant="primary"
                        size="sm"
                        render={<Link href={routes.marketing.collection.generate({ id: "new" }) as never} />}
                    >
                        <Plus aria-hidden="true" />
                        {t("add")}
                    </Button>
                }
            />
            <FallbackSwitch />
            <DataTable
                isRefetching={collections.isPlaceholderData}
                stackOnMobile
                rows={order.ordered}
                getRowKey={(row) => row.id}
                onRowOpen={(row) => router.push(routes.marketing.collection.generate({ id: row.id }) as never)}
                sortable={{
                    id: "collections",
                    getLabel: (row) => collectionTitle(row, mainLocale),
                    onReorder: (ids) => order.reorder(ids as number[]),
                    disabled: order.isSaving,
                }}
                isLoading={collections.isPending}
                emptyState={
                    <EmptyState
                        size="page"
                        illustration="categories"
                        title={t("empty")}
                        description={t("emptyDescription")}
                        action={{ label: t("add"), href: routes.marketing.collection.generate({ id: "new" }) }}
                    />
                }
                columns={[
                    {
                        id: "title",
                        header: t("columns.title"),
                        card: "title",
                        lines: 2,
                        /** The cover tile (when the collection has one), the title (the row's anchor) over its public address. */
                        cell: (row) => (
                            <DataGridCellEntity
                                media={<DataGridCellImage src={collectionCover(row)} size={8} fit="cover" icon={LayoutGrid} />}
                                name={collectionTitle(row, mainLocale)}
                                href={routes.marketing.collection.generate({ id: row.id })}
                                secondary={<bdi dir="ltr">/collections/{row.slug}</bdi>}
                            />
                        ),
                    },
                    {
                        id: "type",
                        header: t("columns.type"),
                        cell: (row) => (
                            <DataGridCellType indicator={COLLECTION_TYPE_INDICATOR[row.type]} label={t(`types.${row.type}`)} />
                        ),
                    },
                    {
                        id: "count",
                        header: t("columns.count"),
                        className: "text-end",
                        cell: (row) => <DataGridCellCount value={row.product_count} locale={locale} />,
                    },
                    {
                        id: "public",
                        header: t("columns.public"),
                        cell: (row) => <FlagSwitch collection={row} flag="is_public" label={t("columns.public")} />,
                    },
                    {
                        id: "home",
                        header: t("columns.home"),
                        /**
                         * One switch column per row (spec §8.B): the home flag is the rare case worth seeing, so
                         * only "on" shows (a foreground check); off is blank. It is edited in the collection itself.
                         */
                        cell: (row) => <BooleanMark value={row.show_on_home} onlyTrue />,
                    },
                    {
                        id: "actions",
                        header: <span className="sr-only">{commonT("actions")}</span>,
                        className: "w-20 text-end",
                        pinned: "end",
                        card: "actions",
                        revealOnHover: true,
                        cell: (row) => (
                            <div className="flex justify-end gap-0.5">
                                <IconButton
                                    variant="ghost"
                                    size="xs"
                                    aria-label={commonT("edit")}
                                    render={<Link href={routes.marketing.collection.generate({ id: row.id }) as never} />}
                                >
                                    <Pencil aria-hidden="true" />
                                </IconButton>
                                <IconButton
                                    variant="ghost"
                                    size="xs"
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
                        title={t("deleteTitle", { name: collectionTitle(row, mainLocale) })}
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
    const { mainLocale } = useEditingLocale();
    const save = useSaveCollection();
    const { pending, setPending } = useSettleMutation({
        committedValue: collection[flag],
        mutate: (next: boolean) =>
            save.mutateAsync({ id: collection.id, body: { [flag]: next } }).catch((error: unknown) => {
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });
                throw error;
            }),
    });
    return (
        <Switch
            checked={pending}
            onCheckedChange={(next) => setPending(next)}
            aria-label={`${label}: ${collectionTitle(collection, mainLocale)}`}
        />
    );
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
        <div className="rounded-lg border border-border bg-card px-4 py-3">
            <SettingRow
                htmlFor="collections-fallback"
                label={t("fallbackTitle")}
                hint={t("fallbackBody")}
                control={
                    <Switch
                        id="collections-fallback"
                        checked={pending}
                        disabled={group.isPending}
                        onCheckedChange={(next) => setPending(next)}
                        aria-describedby="collections-fallback-hint"
                    />
                }
            />
        </div>
    );
}
