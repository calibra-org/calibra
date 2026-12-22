"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { BillingDialogs, type BillingDialogState } from "#/components/billing/BillingDialogs";
import { InvoiceStatePill, invoicePrintUrl, Ltr } from "#/components/billing/invoice-ui";
import { reminderToast } from "#/components/billing/InvoicesTable";
import { PaymentsTable } from "#/components/billing/PaymentsTable";
import { Money } from "#/components/Money";
import { PageHeader } from "#/components/PageHeader";
import { InlineEmpty } from "#/components/Panel";
import { Reveal } from "#/components/Reveal";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { UserText } from "#/components/UserText";
import {
    ArrowStart,
    CircleSlash,
    FileText,
    Mail,
    MoreHorizontal,
    Pencil,
    Printer,
    RotateCcw,
    Trash2,
    TriangleAlert,
    Wallet,
} from "#/icons";
import { serverMessage } from "#/lib/errors";
import { formatCalendarDate, formatDateTime, formatMoneyExact, formatNumber, localizeDigits } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { useInvoice, useInvoiceAction, useSaveInvoice, useSendReminder } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { Invoice } from "#/lib/types";

/**
 * Invoice detail (§6.6): header with state and the actions `can` allows, the line table and totals,
 * payments, the reminders log, and the internal note (editable while draft).
 */
export function InvoiceDetailView({ id }: { id: string }) {
    const t = useTranslations("Invoices");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const router = useRouter();
    const invoice = useInvoice(id);
    const action = useInvoiceAction();
    const remind = useSendReminder();
    const [dialog, setDialog] = useState<BillingDialogState>(null);
    const [confirm, setConfirm] = useState<"issue" | "delete" | "reopen" | null>(null);

    const tTab = useTranslations("Tab.live");
    const loaded = invoice.data;
    useTabTitle(
        loaded === undefined || !loaded.number
            ? null
            : titleParts(
                  tTab("invoice", { number: titleValue(loaded.number, locale as Locale) }),
                  t(`state_${loaded.derived_state}` as "state_open"),
              ),
    );

    if (invoice.isPending) return <Skeleton className="h-96 w-full rounded-lg" />;
    if (invoice.isError || !invoice.data) {
        return (
            <EmptyState
                icon={TriangleAlert}
                title={tc("errorTitle")}
                description={tc("error")}
                action={
                    <Button variant="outline" onClick={() => invoice.refetch()}>
                        {tc("retry")}
                    </Button>
                }
            />
        );
    }
    const inv = invoice.data;
    const run = (request: Parameters<typeof action.mutateAsync>[0]["request"], success: string) =>
        action.mutateAsync({ id: inv.id, tenantId: inv.tenant.id, request }).then(
            () => {
                toast.add({ title: success, data: { tone: "success" } });
                if (request.action === "delete") router.push(routes.billing.overview.generate());
            },
            (err: unknown) => {
                toast.add({ title: serverMessage(err) ?? tc("error"), data: { tone: "error" } });
                throw err;
            },
        );

    return (
        <Reveal className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
                <Button
                    variant="ghost"
                    size="xs"
                    className="-ms-2 w-fit text-muted-foreground"
                    onClick={() => router.push(routes.billing.overview.generate())}
                >
                    <ArrowStart className="size-3.5" aria-hidden="true" />
                    {t("back")}
                </Button>
                <PageHeader
                    title={
                        inv.number ? (
                            <Ltr bare>{inv.number}</Ltr>
                        ) : (
                            t("draftTitle", { id: localizeDigits(String(inv.id), locale) })
                        )
                    }
                    badges={<InvoiceStatePill state={inv.derived_state} />}
                    description={
                        <span className="flex flex-wrap items-center gap-x-2">
                            <Link
                                href={routes.tenants.detail.generate({ id: inv.tenant.id }, { tab: "billing" })}
                                className="hover:underline"
                            >
                                {inv.tenant.name}
                            </Link>
                            <span aria-hidden="true">·</span>
                            {t(`kind_${inv.kind}`)}
                            {inv.days_overdue > 0 ? (
                                <span className="text-warning">
                                    · {t("daysOverdue", { n: formatNumber(inv.days_overdue, locale) })}
                                </span>
                            ) : null}
                        </span>
                    }
                    actions={
                        <>
                            {inv.can.record_payment ? (
                                <Button variant="primary" onClick={() => setDialog({ kind: "pay", invoiceId: inv.id })}>
                                    <Wallet className="size-4" aria-hidden="true" />
                                    {t("recordPayment")}
                                </Button>
                            ) : null}
                            {inv.can.send_reminder ? (
                                <Button
                                    variant="outline"
                                    isLoading={remind.isPending}
                                    onClick={() =>
                                        remind.mutate(
                                            { id: inv.id, tenantId: inv.tenant.id },
                                            {
                                                onSuccess: (res) =>
                                                    toast.add({
                                                        title: reminderToast(res.reminders[0]?.status, t),
                                                        data: { tone: "success" },
                                                    }),
                                            },
                                        )
                                    }
                                >
                                    <Mail className="size-4" aria-hidden="true" />
                                    {t("sendReminder")}
                                </Button>
                            ) : null}
                            {inv.can.edit ? (
                                <Button variant="outline" onClick={() => setDialog({ kind: "edit", invoice: inv })}>
                                    <Pencil className="size-4" aria-hidden="true" />
                                    {t("edit")}
                                </Button>
                            ) : null}
                            {inv.can.issue ? (
                                // oxlint-disable-next-line raayti/single-primary-action -- "Issue" shows only on a draft, "Record payment" only once it is issued; never both
                                <Button variant="primary" onClick={() => setConfirm("issue")}>
                                    <FileText className="size-4" aria-hidden="true" />
                                    {t("issue")}
                                </Button>
                            ) : null}
                            {inv.status !== "draft" ? (
                                <Button
                                    variant="outline"
                                    onClick={() => window.open(invoicePrintUrl(locale, inv.id), "_blank", "noopener")}
                                >
                                    <Printer className="size-4" aria-hidden="true" />
                                    {t("print")}
                                </Button>
                            ) : null}
                            {inv.can.reopen || inv.can.mark_uncollectible || inv.can.void || inv.can.delete ? (
                                <DropdownMenu>
                                    <DropdownMenuTrigger
                                        render={
                                            <Button variant="outline" size="icon" aria-label={t("moreActions")}>
                                                <MoreHorizontal className="size-4" aria-hidden="true" />
                                            </Button>
                                        }
                                    />
                                    <DropdownMenuContent align="end">
                                        {inv.can.reopen ? (
                                            <DropdownMenuItem onClick={() => setConfirm("reopen")}>
                                                <RotateCcw className="size-4" aria-hidden="true" />
                                                {t("reopen")}
                                            </DropdownMenuItem>
                                        ) : null}
                                        {inv.can.mark_uncollectible ? (
                                            <DropdownMenuItem
                                                onClick={() =>
                                                    setDialog({
                                                        kind: "uncollectible",
                                                        invoiceId: inv.id,
                                                        tenantId: inv.tenant.id,
                                                        number: inv.number,
                                                    })
                                                }
                                            >
                                                <TriangleAlert className="size-4" aria-hidden="true" />
                                                {t("markUncollectible")}
                                            </DropdownMenuItem>
                                        ) : null}
                                        {(inv.can.reopen || inv.can.mark_uncollectible) && (inv.can.void || inv.can.delete) ? (
                                            <DropdownMenuSeparator />
                                        ) : null}
                                        {inv.can.void ? (
                                            <DropdownMenuItem
                                                variant="danger"
                                                onClick={() =>
                                                    setDialog({
                                                        kind: "void",
                                                        invoiceId: inv.id,
                                                        tenantId: inv.tenant.id,
                                                        number: inv.number,
                                                    })
                                                }
                                            >
                                                <CircleSlash className="size-4" aria-hidden="true" />
                                                {t("void")}
                                            </DropdownMenuItem>
                                        ) : null}
                                        {inv.can.delete ? (
                                            <DropdownMenuItem variant="danger" onClick={() => setConfirm("delete")}>
                                                <Trash2 className="size-4" aria-hidden="true" />
                                                {t("delete")}
                                            </DropdownMenuItem>
                                        ) : null}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            ) : null}
                        </>
                    }
                />
            </div>

            {/** Below `xl` the summary (total / paid / balance due) leads; from `xl` it heads the side column. */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3 xl:grid-rows-[auto_1fr]">
                <div className="min-w-0 xl:col-start-3 xl:row-start-1">
                    <Card title={t("summary")}>
                        <dl className="grid grid-cols-2 gap-y-2 text-sm">
                            <Row label={t("colIssued")}>{formatDateTime(inv.issued_at, locale)}</Row>
                            <Row label={t("dueAt")}>{formatCalendarDate(inv.due_at, locale)}</Row>
                            {inv.period_start ? (
                                <Row label={t("colPeriod")}>
                                    {formatCalendarDate(inv.period_start, locale)} – {formatCalendarDate(inv.period_end, locale)}
                                </Row>
                            ) : null}
                            <Row label={t("total")}>
                                <Money value={inv.total} />
                            </Row>
                            <Row label={t("paid")}>
                                <Money value={inv.amount_paid} />
                            </Row>
                            <Row label={t("colDue")}>
                                <Money value={inv.amount_due} className="font-semibold" />
                            </Row>
                            {inv.void_reason ? <Row label={t("reason")}>{inv.void_reason}</Row> : null}
                        </dl>
                    </Card>
                </div>
                <div className="flex min-w-0 flex-col gap-5 xl:col-span-2 xl:col-start-1 xl:row-span-2 xl:row-start-1">
                    <Card title={t("lines")}>
                        <LinesTable inv={inv} />
                    </Card>
                    <Card title={t("payments")}>
                        {inv.payments.length === 0 ? (
                            <InlineEmpty icon={Wallet}>{t("noPayments")}</InlineEmpty>
                        ) : (
                            <PaymentsTable rows={inv.payments} loading={false} showShop={false} onDialog={setDialog} />
                        )}
                    </Card>
                    <Card title={t("reminders")}>
                        {inv.reminders.length === 0 ? (
                            <InlineEmpty icon={Mail}>{t("noReminders")}</InlineEmpty>
                        ) : (
                            <ul className="flex flex-col gap-1.5 text-sm">
                                {inv.reminders.map((r) => (
                                    <li key={r.id} className="flex flex-wrap items-center gap-2">
                                        <span className="w-28 text-muted-foreground text-xs">
                                            {formatDateTime(r.sent_at, locale)}
                                        </span>
                                        <span>
                                            {r.offset_days === null
                                                ? t("reminderManual")
                                                : t("reminderOffset", { n: formatNumber(r.offset_days, locale) })}
                                        </span>
                                        {r.recipient ? (
                                            <Ltr bare className="text-muted-foreground text-xs">
                                                {r.recipient}
                                            </Ltr>
                                        ) : null}
                                        <span className={r.status === "queued" ? "text-success text-xs" : "text-warning text-xs"}>
                                            {t(`reminder_${r.status}`)}
                                            {r.skip_reason ? ` · ${t(`skip_${r.skip_reason}` as "skip_no_recipient")}` : ""}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>
                </div>
                <div className="grid min-w-0 content-start items-start gap-5 md:grid-cols-2 xl:col-start-3 xl:row-start-2 xl:grid-cols-1">
                    <Card title={t("billingContact")}>
                        <p className="text-sm">{inv.billing_contact.name ?? inv.tenant.name}</p>
                        {inv.billing_contact.email ? (
                            <Ltr bare className="text-muted-foreground text-xs">
                                {inv.billing_contact.email}
                            </Ltr>
                        ) : (
                            <p className="text-warning text-xs">{t("noEmail")}</p>
                        )}
                    </Card>
                    {inv.notes ? (
                        <Card title={t("notes")}>
                            <p className="whitespace-pre-wrap text-sm">
                                <UserText>{inv.notes}</UserText>
                            </p>
                        </Card>
                    ) : null}
                    <InternalNoteCard key={`${inv.id}-${inv.internal_note ?? ""}`} inv={inv} />
                </div>
            </div>

            <OverlayTarget target={confirm}>
                {(action, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setConfirm(null)}
                        title={t(`confirm_${action}_title`)}
                        description={t(`confirm_${action}_body`)}
                        confirmLabel={t(action)}
                        cancelLabel={tc("cancel")}
                        tone={action === "delete" ? "danger" : "default"}
                        onConfirm={() => {
                            if (action === "issue") return run({ action: "issue" }, t("issuedToast"));
                            if (action === "delete") return run({ action: "delete" }, t("deleted"));
                            return run({ action: "reopen" }, t("reopened"));
                        }}
                    />
                )}
            </OverlayTarget>
            <BillingDialogs state={dialog} onClose={() => setDialog(null)} />
        </Reveal>
    );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-end tabular-nums">{children}</dd>
        </>
    );
}

export function LinesTable({ inv }: { inv: Invoice }) {
    const t = useTranslations("Invoices");
    const locale = useLocale();
    return (
        <>
            <Table className="console-table">
                <TableHeader>
                    <TableRow>
                        <TableHead>{t("lineDescription")}</TableHead>
                        <TableHead className="text-end">{t("quantity")}</TableHead>
                        <TableHead className="text-end">{t("unitAmount")}</TableHead>
                        <TableHead className="text-end">{t("lineTotal")}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {inv.lines.map((line) => (
                        <TableRow key={line.id}>
                            <TableCell>
                                <UserText>{line.description}</UserText>
                            </TableCell>
                            <TableCell className="text-end tabular-nums">{formatNumber(line.quantity, locale)}</TableCell>
                            <TableCell className="text-end tabular-nums">{formatMoneyExact(line.unit_amount, locale)}</TableCell>
                            <TableCell className="text-end tabular-nums">
                                <Money value={line.line_total} />
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            <dl className="ms-auto mt-3 grid max-w-[16rem] grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-4 text-sm tabular-nums [&_dd]:whitespace-nowrap">
                <dt className="text-muted-foreground">{t("subtotal")}</dt>
                <dd className="text-end">{formatMoneyExact(inv.subtotal, locale)}</dd>
                {inv.discount_total > 0 ? (
                    <>
                        <dt className="text-muted-foreground">{t("discount")}</dt>
                        <dd className="text-end">
                            <Money value={inv.discount_total} negative />
                        </dd>
                    </>
                ) : null}
                {inv.tax_total > 0 ? (
                    <>
                        <dt className="text-muted-foreground">{t("tax")}</dt>
                        <dd className="text-end">{formatMoneyExact(inv.tax_total, locale)}</dd>
                    </>
                ) : null}
                <dt className="font-medium">{t("total")}</dt>
                <dd className="text-end font-medium">{formatMoneyExact(inv.total, locale)}</dd>
            </dl>
        </>
    );
}

function InternalNoteCard({ inv }: { inv: Invoice }) {
    const t = useTranslations("Invoices");
    const tc = useTranslations("Common");
    const save = useSaveInvoice();
    const [note, setNote] = useState(inv.internal_note ?? "");
    const editable = inv.can.edit;
    if (!editable && !inv.internal_note) return null;
    return (
        <Card title={t("internalNote")}>
            {editable ? (
                <div className="flex flex-col gap-2">
                    <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} aria-label={t("internalNote")} />
                    <Button
                        size="sm"
                        className="self-end"
                        disabled={note === (inv.internal_note ?? "")}
                        isLoading={save.isPending}
                        onClick={() =>
                            save.mutate(
                                { id: inv.id, patch: { internal_note: note.trim() || null } },
                                {
                                    onError: (err) =>
                                        toast.add({ title: serverMessage(err) ?? tc("error"), data: { tone: "error" } }),
                                },
                            )
                        }
                    >
                        {tc("save")}
                    </Button>
                </div>
            ) : (
                <p className="whitespace-pre-wrap text-sm">{inv.internal_note}</p>
            )}
        </Card>
    );
}
