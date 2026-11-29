"use client";

import { OverlayTarget } from "@calibra/panel-kit";
import type { Locale } from "@calibra/shared/i18n";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import * as z from "zod";

import { DataTable } from "#/components/DataTable";
import { StatusBadge } from "#/components/StatusBadge";
import { SubTabs } from "#/components/SubTabs";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Pencil, Plus, Timer, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type AdminShippingMethod,
    FREE_SHIPPING_CODE,
    useCreateShippingMethod,
    useDeleteShippingMethod,
    useShippingMethods,
    useUpdateShippingMethod,
} from "#/lib/queries/shipping";

import { CodeChip } from "../table-cells";

import { DeliverySlotsDialog } from "./delivery-slots-dialog";

const CODE_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

/**
 * Shipping-methods screen — the tenant's carrier catalog from `GET /admin/shipping-methods`, with
 * create / rename / delete. Prices and availability are set per zone on the zones tab; a method
 * still offered in a zone can't be deleted, so its delete action is `aria-disabled` (still focusable,
 * so the reason shows as its tooltip); the API's 409 still surfaces as a toast if the count is stale.
 */
export function ShippingMethodsView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Shipping.methods");
    const commonT = useTranslations("Common");
    const cols = t.raw("table") as Record<string, string>;
    const { data, isPending, isError, refetch } = useShippingMethods();
    const remove = useDeleteShippingMethod();
    const [editing, setEditing] = useState<AdminShippingMethod | "new" | null>(null);
    const [deleting, setDeleting] = useState<AdminShippingMethod | null>(null);
    const [scheduling, setScheduling] = useState<AdminShippingMethod | null>(null);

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
        <>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <SubTabs
                    namespace="Shipping.tabs"
                    tabs={[
                        { href: "/shipping/zones", labelKey: "zones" },
                        { href: "/shipping/methods", labelKey: "methods" },
                    ]}
                />
                <Button size="sm" className="gap-1.5" onClick={() => setEditing("new")}>
                    <Plus className="size-4" aria-hidden="true" />
                    {t("add")}
                </Button>
            </div>

            {isPending ? (
                <div className="flex flex-col gap-3">
                    {["a", "b", "c"].map((row) => (
                        <Skeleton key={row} className="h-12 w-full rounded-md" />
                    ))}
                </div>
            ) : isError || data === undefined ? (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-12 text-center">
                    <p className="text-muted-foreground text-sm">{commonT("errorLoading")}</p>
                    <Button variant="outline" size="sm" onClick={() => refetch()}>
                        {commonT("retry")}
                    </Button>
                </div>
            ) : (
                <DataTable<AdminShippingMethod>
                    columns={[
                        {
                            id: "title",
                            header: cols.title,
                            card: "title",
                            cell: (row) => (
                                <div className="flex items-center gap-2">
                                    <span className="font-medium">{row.title_default}</span>
                                    {row.code === FREE_SHIPPING_CODE ? (
                                        <StatusBadge tone="info">{t("freeBadge")}</StatusBadge>
                                    ) : null}
                                </div>
                            ),
                        },
                        {
                            id: "code",
                            header: cols.code,
                            cell: (row) => <CodeChip>{row.code}</CodeChip>,
                        },
                        {
                            id: "description",
                            header: cols.description,
                            cell: (row) => (
                                <span className="text-muted-foreground text-sm">{row.description_default ?? "—"}</span>
                            ),
                        },
                        {
                            id: "zones",
                            header: cols.zoneCount,
                            cell: (row) => formatNumber(row.zone_count ?? 0, locale),
                            className: "text-end",
                        },
                        {
                            id: "actions",
                            header: <span className="sr-only">{commonT("actions")}</span>,
                            cell: (row) => (
                                <div className="flex justify-end gap-1">
                                    <IconButton
                                        variant="ghost"
                                        size="sm"
                                        aria-label={t("deliveryTimes", { name: row.title_default })}
                                        title={t("deliveryTimes", { name: row.title_default })}
                                        onClick={() => setScheduling(row)}
                                    >
                                        <Timer aria-hidden="true" />
                                    </IconButton>
                                    <IconButton
                                        variant="ghost"
                                        size="sm"
                                        aria-label={commonT("edit")}
                                        onClick={() => setEditing(row)}
                                    >
                                        <Pencil aria-hidden="true" />
                                    </IconButton>
                                    {(row.zone_count ?? 0) > 0 ? (
                                        <IconButton
                                            variant="ghost"
                                            size="sm"
                                            aria-label={t("deleteBlocked")}
                                            aria-disabled="true"
                                            className="cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground"
                                        >
                                            <Trash2 aria-hidden="true" />
                                        </IconButton>
                                    ) : (
                                        <IconButton
                                            variant="ghost"
                                            size="sm"
                                            tone="danger"
                                            aria-label={commonT("delete")}
                                            onClick={() => setDeleting(row)}
                                        >
                                            <Trash2 aria-hidden="true" />
                                        </IconButton>
                                    )}
                                </div>
                            ),
                            className: "w-32 text-end",
                            pinned: "end",
                            card: "actions",
                        },
                    ]}
                    stackOnMobile
                    rows={data}
                    getRowKey={(row) => row.id}
                    emptyState={t("empty")}
                />
            )}

            <OverlayTarget target={editing}>
                {(target, { open }) => (
                    <ShippingMethodDialog
                        open={open}
                        method={target === "new" ? null : target}
                        onClose={() => setEditing(null)}
                    />
                )}
            </OverlayTarget>

            <OverlayTarget target={scheduling} identity={(row) => row.id}>
                {(row, { open }) => <DeliverySlotsDialog open={open} method={row} onClose={() => setScheduling(null)} />}
            </OverlayTarget>

            <OverlayTarget target={deleting}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("deleteTitle", { name: row.title_default })}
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

/** Create / edit dialog. `code` is editable only on create — the checkout prices by it. */
function ShippingMethodDialog({
    open,
    method,
    onClose,
}: {
    open: boolean;
    method: AdminShippingMethod | null;
    onClose: () => void;
}) {
    const t = useTranslations("Shipping.methods");
    const cols = t.raw("table") as Record<string, string>;
    const commonT = useTranslations("Common");
    const create = useCreateShippingMethod();
    const update = useUpdateShippingMethod();
    const pending = create.isPending || update.isPending;

    const schema = z.object({
        code: z.string().trim().toLowerCase().min(1, t("codeRequired")).max(64).regex(CODE_RE, t("codeInvalid")),
        title: z.string().trim().min(1, t("titleRequired")).max(200),
        description: z.string().trim().max(500),
    });
    type FormValues = z.infer<typeof schema>;

    const { register, handleSubmit, setError, formState } = useForm<FormValues>({
        resolver: zodResolver(schema),
        defaultValues: {
            code: method?.code ?? "",
            title: method?.title_default ?? "",
            description: method?.description_default ?? "",
        },
    });

    const onSubmit = handleSubmit((values) => {
        const handlers = {
            onSuccess: () => {
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                onClose();
            },
            onError: (error: unknown) => {
                if (proxyErrorStatus(error) === 409) {
                    setError("code", { message: t("codeTaken") });
                    return;
                }
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });
            },
        };
        const description = values.description.length > 0 ? values.description : null;
        if (method === null) {
            create.mutate({ code: values.code, title_default: values.title, description_default: description }, handlers);
        } else {
            update.mutate({ id: method.id, body: { title_default: values.title, description_default: description } }, handlers);
        }
    });

    return (
        <Dialog
            open={open}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={method === null ? t("addTitle") : t("editTitle")}
            footer={
                <>
                    <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                        {commonT("cancel")}
                    </Button>
                    <Button type="submit" form="shipping-method-form" isLoading={pending}>
                        {commonT("save")}
                    </Button>
                </>
            }
        >
            <form id="shipping-method-form" onSubmit={onSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="shipping-method-title">{cols.title}</Label>
                    <Input
                        id="shipping-method-title"
                        aria-invalid={formState.errors.title !== undefined}
                        {...register("title")}
                    />
                    {formState.errors.title ? <p className="text-destructive text-xs">{formState.errors.title.message}</p> : null}
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="shipping-method-code">{cols.code}</Label>
                    <Input
                        id="shipping-method-code"
                        dir="ltr"
                        disabled={method !== null}
                        aria-invalid={formState.errors.code !== undefined}
                        {...register("code")}
                    />
                    {formState.errors.code ? (
                        <p className="text-destructive text-xs">{formState.errors.code.message}</p>
                    ) : (
                        <p className="text-muted-foreground text-xs">{method === null ? t("codeHelp") : t("codeLocked")}</p>
                    )}
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="shipping-method-description">{cols.description}</Label>
                    <Textarea id="shipping-method-description" rows={3} {...register("description")} />
                </div>
            </form>
        </Dialog>
    );
}
