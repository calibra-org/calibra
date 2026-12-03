"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import * as z from "zod";

import { DataTable } from "#/components/DataTable";
import { EmptyState } from "#/components/empty-state";
import { PageHeader, type PageHeaderProps } from "#/components/PageHeader";
import { SubTabs } from "#/components/SubTabs";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { DataGridCellCount, DataGridCellEntity } from "#/components/ui/data-grid/cells";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { Pencil, Plus, Trash2 } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { type AdminTaxClass, useCreateTaxClass, useDeleteTaxClass, useTaxClasses, useUpdateTaxClass } from "#/lib/queries/tax";
import { routes } from "#/lib/routes";
import { defaultSortFor } from "#/lib/table-view";

import { TAX_TABS } from "./tax-tabs";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Latin-only slug suggestion from a name; empty for Persian names, which the operator slugs by hand. */
function suggestSlug(name: string): string {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 64);
}

/**
 * Tax-classes screen — the live list from `GET /admin/tax-classes` with create / rename / delete.
 * Each row links to the rates tab pre-filtered to that class. Deleting a class that still owns rates
 * is refused server-side (409) and the API's translated reason surfaces as a toast.
 */
export function TaxClassesView({ header }: { header: Pick<PageHeaderProps, "title" | "subtitle"> }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Tax.classes");
    const commonT = useTranslations("Common");
    const cols = t.raw("table") as Record<string, string>;
    const { data, isPending, isError, refetch } = useTaxClasses();
    const remove = useDeleteTaxClass();

    const [editing, setEditing] = useState<AdminTaxClass | "new" | null>(null);
    const [deleting, setDeleting] = useState<AdminTaxClass | null>(null);

    const confirmDelete = () => {
        if (deleting === null) return;
        remove.mutate(deleting.id, {
            onSuccess: () => {
                toast.add({ title: t("deleted"), timeout: 2500, data: { tone: "success" } });
                setDeleting(null);
            },
            onError: (error) => {
                toast.add({ title: proxyErrorMessage(error) ?? t("deleteError"), timeout: 4000, data: { tone: "error" } });
                setDeleting(null);
            },
        });
    };

    return (
        <>
            <PageHeader
                title={header.title}
                subtitle={header.subtitle}
                primaryAction={
                    <Button variant="primary" size="sm" onClick={() => setEditing("new")}>
                        <Plus aria-hidden="true" />
                        {t("add")}
                    </Button>
                }
            />
            <SubTabs namespace="Tax.tabs" tabs={TAX_TABS} />

            {isPending ? (
                <div className="flex flex-col gap-3">
                    {["a", "b", "c"].map((row) => (
                        <Skeleton key={row} className="h-12 w-full rounded-md" />
                    ))}
                </div>
            ) : isError || data === undefined ? (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card py-10 text-center">
                    <p className="text-muted-foreground text-ui">{commonT("errorLoading")}</p>
                    <Button variant="outline" size="sm" onClick={() => refetch()}>
                        {commonT("retry")}
                    </Button>
                </div>
            ) : (
                <DataTable<AdminTaxClass>
                    sort={{ column: "name", direction: defaultSortFor("admin/tax_classes").dir }}
                    columns={[
                        {
                            id: "name",
                            header: cols.name,
                            card: "title",
                            cell: (row) => <DataGridCellEntity name={row.name} />,
                        },
                        {
                            id: "slug",
                            header: cols.slug,
                            /** A slug is muted LTR UI text, not a code chip (CELLS.md kind 2). */
                            cell: (row) => (
                                <bdi dir="ltr" className="block truncate text-muted-foreground" title={row.slug}>
                                    {row.slug}
                                </bdi>
                            ),
                        },
                        {
                            id: "rates",
                            header: cols.rateCount,
                            cell: (row) => (
                                <Link
                                    href={
                                        routes.tax.rates.generate(undefined, {
                                            filter: [{ field: "tax_class_id", op: "eq", value: row.id }],
                                        }) as never
                                    }
                                    className="underline-offset-4 hover:underline"
                                >
                                    <DataGridCellCount value={row.rate_count ?? 0} locale={locale} emphasis={false} />
                                </Link>
                            ),
                        },
                        {
                            id: "actions",
                            revealOnHover: true,
                            header: <span className="sr-only">{commonT("actions")}</span>,
                            cell: (row) => (
                                <div className="flex justify-end gap-0.5">
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        aria-label={commonT("edit")}
                                        onClick={() => setEditing(row)}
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
                            className: "w-24 text-end",
                            pinned: "end",
                            card: "actions",
                        },
                    ]}
                    stackOnMobile
                    rows={data}
                    getRowKey={(row) => row.id}
                    onRowOpen={(row) => setEditing(row)}
                    emptyState={
                        <EmptyState
                            illustration="receipt"
                            title={t("empty")}
                            description={t("emptyDescription")}
                            action={{ label: t("add"), onClick: () => setEditing("new") }}
                        />
                    }
                />
            )}

            <OverlayTarget target={editing}>
                {(target, { open }) => (
                    <TaxClassDialog open={open} taxClass={target === "new" ? null : target} onClose={() => setEditing(null)} />
                )}
            </OverlayTarget>

            <OverlayTarget target={deleting}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("deleteTitle", { name: row.name })}
                        description={t("deleteBody")}
                        confirmLabel={commonT("delete")}
                        cancelLabel={commonT("cancel")}
                        tone="danger"
                        isConfirming={remove.isPending}
                        onConfirm={confirmDelete}
                    />
                )}
            </OverlayTarget>
        </>
    );
}

/** Create / edit dialog. Stays mounted through its exit animation; keyed per open so the form re-seeds from the row being edited. */
function TaxClassDialog({ open, taxClass, onClose }: { open: boolean; taxClass: AdminTaxClass | null; onClose: () => void }) {
    const t = useTranslations("Tax.classes");
    const commonT = useTranslations("Common");
    const create = useCreateTaxClass();
    const update = useUpdateTaxClass();
    const pending = create.isPending || update.isPending;

    const schema = z.object({
        name: z.string().trim().min(1, t("nameRequired")).max(120),
        slug: z.string().trim().min(1, t("slugRequired")).max(64).regex(SLUG_RE, t("slugInvalid")),
    });
    type FormValues = z.infer<typeof schema>;

    const form = useForm<FormValues>({
        resolver: zodResolver(schema),
        defaultValues: { name: taxClass?.name ?? "", slug: taxClass?.slug ?? "" },
    });
    const { register, handleSubmit, setValue, setError, formState } = form;

    const onSubmit = handleSubmit((values) => {
        const handlers = {
            onSuccess: () => {
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                onClose();
            },
            onError: (error: unknown) => {
                if (proxyErrorStatus(error) === 409) {
                    setError("slug", { message: t("slugTaken") });
                    return;
                }
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });
            },
        };
        if (taxClass === null) create.mutate(values, handlers);
        else update.mutate({ id: taxClass.id, body: values }, handlers);
    });

    const nameField = register("name");

    return (
        <Dialog
            open={open}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={taxClass === null ? t("addTitle") : t("editTitle")}
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
                        {commonT("cancel")}
                    </Button>
                    <Button variant="primary" type="submit" form="tax-class-form" isLoading={pending}>
                        {commonT("save")}
                    </Button>
                </>
            }
        >
            <form id="tax-class-form" onSubmit={onSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="tax-class-name">{t("table.name")}</Label>
                    <Input
                        id="tax-class-name"
                        aria-invalid={formState.errors.name !== undefined}
                        {...nameField}
                        onChange={(event) => {
                            void nameField.onChange(event);
                            if (taxClass === null && !formState.dirtyFields.slug) {
                                setValue("slug", suggestSlug(event.target.value));
                            }
                        }}
                    />
                    {formState.errors.name ? <p className="text-danger text-meta">{formState.errors.name.message}</p> : null}
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="tax-class-slug">{t("table.slug")}</Label>
                    <Input
                        id="tax-class-slug"
                        dir="ltr"
                        aria-invalid={formState.errors.slug !== undefined}
                        {...register("slug")}
                    />
                    {formState.errors.slug ? (
                        <p className="text-danger text-meta">{formState.errors.slug.message}</p>
                    ) : (
                        <p className="text-muted-foreground text-meta">{t("slugHelp")}</p>
                    )}
                </div>
            </form>
        </Dialog>
    );
}
