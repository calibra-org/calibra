"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";

import { CustomerDisplayName } from "#/components/CustomerDisplayName";
import { Field, FieldGrid } from "#/components/record/field";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import type { RecordHeaderProps } from "#/components/record/record-header";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import type { ComboboxOption } from "#/components/ui/combobox";
import { MultiCombobox } from "#/components/ui/combobox/multi-combobox";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { KeyRound, Pencil, ReceiptText, Trash2, UserCheck, UserPlus, Users, UserX } from "#/icons";
import { customerRecordIdentity, formatPhone } from "#/lib/customer-display";
import { formatMonthYear } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { apiGet, proxyErrorStatus } from "#/lib/queries/api-client";
import {
    useConvertCustomerToAccount,
    useDeleteCustomer,
    useImpersonateCustomer,
    useMergeCustomers,
    useSendPasswordReset,
    useUpdateCustomer,
    useUpdateCustomerStatus,
} from "#/lib/queries/customers";
import { routes } from "#/lib/routes";
import { useCan, useRefusal } from "#/lib/shop/shop-context";
import type { AdminCustomer } from "#/lib/types";
import { useReportMenuItem } from "#/views/support/report-problem";

/** One status, one tone (spec §6.7): active is success here exactly as on payments and deals. */
const STATUS_TONE: Record<string, StatusTone> = { active: "success", suspended: "danger" };

/** Acquisition channels the API writes; anything else is a free-text campaign shown as typed. */
const KNOWN_CHANNELS = new Set(["checkout", "web", "otp", "admin", "import", "sales_invoice", "sample"]);

/** The acquisition channel as words («پرداخت سفارش»), never the raw code; a free-text campaign stays as typed. */
export function useChannelLabel(): (channel: string | null) => string | null {
    const t = useTranslations("Customers.detail.channels");
    return useCallback(
        (channel) => {
            if (channel === null || channel.trim() === "") return null;
            return KNOWN_CHANNELS.has(channel) ? t(channel as never) : channel;
        },
        [t],
    );
}

/**
 * The record header's identity (§4.B): the display name, one status pill (or the neutral «مهمان»
 * chip for a guest) and a meta line of facts: phone, email, member since, how they found the shop.
 */
export function useCustomerHeader(
    customer: AdminCustomer,
    locale: Locale,
): Pick<RecordHeaderProps, "title" | "badges" | "subtitle"> {
    const t = useTranslations("Customers.detail");
    const statusT = useTranslations("Customers.statusBadge");
    const channelLabel = useChannelLabel();
    const channel = channelLabel(customer.acquisitionChannel);
    const parts: ReactNode[] = [
        customer.phone ? (
            <bdi key="phone" dir="ltr" className="tabular-nums">
                {formatPhone(customer.phone, locale)}
            </bdi>
        ) : null,
        customer.email ? (
            <bdi key="email" dir="ltr">
                {customer.email}
            </bdi>
        ) : null,
        <span key="since">{t("memberSince", { date: formatMonthYear(customer.createdAt, locale) })}</span>,
        channel === null ? null : <span key="channel">{t("meta.channel", { channel })}</span>,
    ].filter((part) => part !== null);

    return {
        title: <CustomerDisplayName identity={customerRecordIdentity(customer)} />,
        badges: customer.hasAccount ? (
            <StatusBadge tone={STATUS_TONE[customer.status] ?? "neutral"}>{statusT(customer.status as never)}</StatusBadge>
        ) : (
            <StatusBadge tone="neutral" dot={false}>
                {t("guest")}
            </StatusBadge>
        ),
        subtitle: (
            <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                {parts.map((part, index) => (
                    // oxlint-disable-next-line react/no-array-index-key -- the meta parts are positional and never reorder
                    <span key={index} className="inline-flex items-center gap-x-1.5">
                        {index > 0 && <span aria-hidden="true">·</span>}
                        {part}
                    </span>
                ))}
            </span>
        ),
    };
}

/**
 * Resolves the storefront origin for impersonation. The spin provisions admin + api but often no
 * web service, so `NEXT_PUBLIC_WEB_BASE_URL` may be unset; then the admin port + 1 (the spin's web
 * port) is used. Returns `null` when nothing sensible resolves.
 */
function resolveStorefrontOrigin(): string | null {
    const envUrl = process.env.NEXT_PUBLIC_WEB_BASE_URL;
    if (typeof envUrl === "string" && envUrl.length > 1 && envUrl !== "/") return envUrl.replace(/\/+$/, "");
    if (typeof window === "undefined") return null;
    try {
        const here = new URL(window.location.origin);
        const adminPort = Number(here.port);
        if (Number.isFinite(adminPort) && adminPort > 0) here.port = String(adminPort + 1);
        return here.origin;
    } catch {
        return null;
    }
}

type ActionDialog = "edit" | "convert" | "merge" | "suspend" | "forceSuspend" | "delete";

export interface CustomerActionSlots {
    overflow: ReactNode;
    /** The header's outline action («ویرایش مشخصات»). */
    outline: ReactNode;
    /** The dialogs those actions open; render them inside the page. */
    dialogs: ReactNode;
}

/**
 * Every account action of the customer page (§4.B), replacing the old side «عملیات» card: the header
 * outline «ویرایش مشخصات», and in the overflow the password reset, signing in as the customer,
 * converting a guest, merging a duplicate, suspending (with a reason) and deleting. Each destructive
 * one confirms first.
 */
export function CustomerActions({
    customer,
    children,
}: {
    customer: AdminCustomer;
    children: (slots: CustomerActionSlots) => ReactNode;
}) {
    const t = useTranslations("Customers.detail");
    const listT = useTranslations("Customers");
    const router = useRouter();
    const [dialog, setDialog] = useState<ActionDialog | null>(null);
    const [suspendReason, setSuspendReason] = useState("");
    const status = useUpdateCustomerStatus(customer.id);
    const reset = useSendPasswordReset(customer.id);
    const impersonate = useImpersonateCustomer(customer.id);
    /** "Sign in as the customer" needs `customers.impersonate` (admin and up); staff see why it is off. */
    const canInvoice = useCan("sales_invoices.manage");
    const impersonateRefusal = useRefusal("customers.impersonate");
    const rolesT = useTranslations("Roles");
    const remove = useDeleteCustomer();

    const suspendCopy = { success: listT("feedback.suspended"), error: listT("feedback.suspendFailed") };

    /** A 409 means the customer has active orders: ask again before forcing it. */
    const suspend = async () => {
        const reason = suspendReason.trim() || undefined;
        try {
            await runWithToast(() => status.mutateAsync({ status: "suspended", reason }), suspendCopy, {
                passthroughStatuses: [409],
                rethrow: true,
            });
            setDialog(null);
        } catch (error) {
            if (proxyErrorStatus(error) === 409) setDialog("forceSuspend");
            else throw error;
        }
    };

    const activate = () =>
        runWithToast(() => status.mutateAsync({ status: "active" }), {
            success: listT("feedback.activated"),
            error: listT("feedback.activateFailed"),
        });

    const sendReset = () =>
        runWithToast(() => reset.mutateAsync(), { success: listT("feedback.resetSent"), error: listT("feedback.resetFailed") });

    const signInAs = async () => {
        const res = await runWithToast(() => impersonate.mutateAsync(), { error: listT("feedback.impersonateFailed") });
        if (res === undefined) return;
        const storefront = resolveStorefrontOrigin();
        if (storefront === null) {
            try {
                await navigator.clipboard.writeText(res.data.token);
            } catch {
                /** The toast below still tells the operator what happened. */
            }
            toast.add({ title: t("impersonateNoStorefrontTitle"), data: { tone: "warning" }, timeout: 6000 });
            return;
        }
        const params = new URLSearchParams({ [res.data.token_query_param]: res.data.token });
        window.open(`${storefront}/?${params.toString()}`, "_blank", "noopener,noreferrer");
    };

    const reportItem = useReportMenuItem("customer", { ref: { kind: "customer", id: customer.id } });
    const items: RecordMenuItem[] = [];
    if (customer.hasAccount) {
        items.push(
            {
                id: "reset",
                label: t("sendPasswordReset"),
                icon: <KeyRound aria-hidden="true" />,
                onSelect: () => void sendReset(),
            },
            impersonateRefusal === null
                ? {
                      id: "impersonate",
                      label: t("loginAsCustomer"),
                      icon: <UserCheck aria-hidden="true" />,
                      onSelect: () => void signInAs(),
                  }
                : {
                      id: "impersonate",
                      label: (
                          <span className="flex flex-col">
                              <span>{t("loginAsCustomer")}</span>
                              <span className="text-meta text-muted-foreground">
                                  {rolesT("requires", { role: rolesT(impersonateRefusal) })}
                              </span>
                          </span>
                      ),
                      icon: <UserCheck aria-hidden="true" />,
                      disabled: true,
                  },
        );
    } else {
        items.push({
            id: "convert",
            label: t("convertToAccount"),
            icon: <UserPlus aria-hidden="true" />,
            onSelect: () => setDialog("convert"),
        });
    }
    items.push({ id: "merge", label: t("mergeWith"), icon: <Users aria-hidden="true" />, onSelect: () => setDialog("merge") });
    if (customer.hasAccount) {
        items.push(
            customer.status === "active"
                ? {
                      id: "suspend",
                      label: t("suspend"),
                      icon: <UserX aria-hidden="true" />,
                      tone: "danger",
                      separatorBefore: true,
                      onSelect: () => {
                          setSuspendReason("");
                          setDialog("suspend");
                      },
                  }
                : {
                      id: "activate",
                      label: t("activate"),
                      icon: <UserCheck aria-hidden="true" />,
                      separatorBefore: true,
                      onSelect: () => void activate(),
                  },
        );
    }
    if (canInvoice) {
        items.push({
            id: "new-sales-invoice",
            label: t("newSalesInvoice"),
            icon: <ReceiptText aria-hidden="true" />,
            onSelect: () => router.push(routes.salesInvoices.create.generate(undefined, { customer: customer.id }) as never),
        });
    }
    items.push(reportItem);
    items.push({
        id: "delete",
        label: t("delete"),
        icon: <Trash2 aria-hidden="true" />,
        tone: "danger",
        separatorBefore: true,
        onSelect: () => setDialog("delete"),
    });

    const editItem: RecordMenuItem = {
        id: "edit",
        label: t("editProfile"),
        icon: <Pencil aria-hidden="true" />,
        onSelect: () => setDialog("edit"),
    };

    const close = (next: boolean) => {
        if (!next) setDialog(null);
    };

    return children({
        overflow: <RecordOverflowMenu items={items} folded={[editItem]} />,
        outline: (
            <Button type="button" variant="outline" size="sm" onClick={() => setDialog("edit")}>
                {t("editProfile")}
            </Button>
        ),
        dialogs: (
            <>
                <OverlayTarget target={dialog === "edit" ? customer : null} identity={(row) => row.id}>
                    {(row, { open }) => <EditProfileDialog open={open} customer={row} onOpenChange={close} />}
                </OverlayTarget>
                <OverlayTarget target={dialog === "convert" ? customer : null} identity={(row) => row.id}>
                    {(row, { open }) => <ConvertDialog open={open} customer={row} onOpenChange={close} />}
                </OverlayTarget>
                <OverlayTarget target={dialog === "merge" ? customer : null} identity={(row) => row.id}>
                    {(row, { open }) => <MergeDialog open={open} customer={row} onOpenChange={close} />}
                </OverlayTarget>
                <ConfirmDialog
                    open={dialog === "suspend"}
                    onOpenChange={close}
                    title={t("suspendTitle")}
                    description={
                        <span className="flex flex-col gap-3">
                            <span>{t("suspendBody")}</span>
                            <span className="flex flex-col gap-1.5">
                                <label htmlFor="customer-suspend-reason" className="font-medium text-foreground text-ui">
                                    {t("suspendReason")}
                                </label>
                                <Textarea
                                    id="customer-suspend-reason"
                                    rows={2}
                                    maxLength={500}
                                    value={suspendReason}
                                    onChange={(event) => setSuspendReason(event.target.value)}
                                />
                            </span>
                        </span>
                    }
                    confirmLabel={t("suspend")}
                    cancelLabel={t("cancel")}
                    tone="danger"
                    isConfirming={status.isPending}
                    onConfirm={suspend}
                />
                <ConfirmDialog
                    open={dialog === "forceSuspend"}
                    onOpenChange={close}
                    title={listT("rowActions.suspendActiveOrdersConfirm")}
                    confirmLabel={listT("feedback.suspendAnyway")}
                    cancelLabel={t("cancel")}
                    tone="warning"
                    onConfirm={async () => {
                        await runWithToast(
                            () =>
                                status.mutateAsync({
                                    status: "suspended",
                                    reason: suspendReason.trim() || undefined,
                                    force: true,
                                }),
                            suspendCopy,
                            { rethrow: true },
                        );
                        setDialog(null);
                    }}
                />
                <ConfirmDialog
                    open={dialog === "delete"}
                    onOpenChange={close}
                    title={t("deleteTitle")}
                    description={t("deleteBody")}
                    confirmLabel={t("delete")}
                    cancelLabel={t("cancel")}
                    tone="danger"
                    isConfirming={remove.isPending}
                    onConfirm={async () => {
                        await runWithToast(
                            () => remove.mutateAsync(customer.id),
                            { success: t("deleted"), error: t("deleteFailed") },
                            { rethrow: true },
                        );
                        router.push(routes.customers.list.generate());
                    }}
                />
            </>
        ),
    });
}

/** «ویرایش مشخصات» (`md`): name and phone, one discrete save. Replaces the hover-only pencil. */
function EditProfileDialog({
    open,
    customer,
    onOpenChange,
}: {
    open: boolean;
    customer: AdminCustomer;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Customers.detail");
    const update = useUpdateCustomer(customer.id);
    const [firstName, setFirstName] = useState(customer.firstName);
    const [lastName, setLastName] = useState(customer.lastName);
    const [phone, setPhone] = useState(customer.phone);
    const formId = `customer-${customer.id}-profile`;

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        try {
            await runWithToast(
                () =>
                    update.mutateAsync({
                        first_name: firstName.trim(),
                        last_name: lastName.trim(),
                        phone: phone.trim().length > 0 ? phone.trim() : null,
                    }),
                { success: t("profileSaved"), error: t("profileSaveFailed") },
                { rethrow: true },
            );
            onOpenChange(false);
        } catch {
            /** The toast explains; the dialog keeps the typed values. */
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            size="md"
            title={t("editProfile")}
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button type="submit" form={formId} variant="primary" isLoading={update.isPending}>
                        {t("save")}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
                <FieldGrid>
                    <Field label={t("summary.firstName")} htmlFor={`${formId}-first`}>
                        <Input id={`${formId}-first`} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                    </Field>
                    <Field label={t("summary.lastName")} htmlFor={`${formId}-last`}>
                        <Input id={`${formId}-last`} value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    </Field>
                    <Field label={t("summary.phone")} htmlFor={`${formId}-phone`}>
                        <Input
                            id={`${formId}-phone`}
                            type="tel"
                            dir="ltr"
                            className="text-start"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                        />
                    </Field>
                </FieldGrid>
                {customer.email ? <p className="text-meta text-muted-foreground">{t("emailFromAccount")}</p> : null}
            </form>
        </Dialog>
    );
}

/**
 * «تبدیل به حساب کاربری» for a guest: an email and an optional password. An empty password emails the
 * customer a set-password link instead. Choosing the password is admin and up
 * (`customers.impersonate`, §4.2): staff see the field off with the reason and always send the link.
 * Keeps the values on failure.
 */
function ConvertDialog({
    open,
    customer,
    onOpenChange,
}: {
    open: boolean;
    customer: AdminCustomer;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Customers.detail");
    const reasons = useTranslations("Common.reasons");
    const listT = useTranslations("Customers");
    const rolesT = useTranslations("Roles");
    const convert = useConvertCustomerToAccount(customer.id);
    const passwordRefusal = useRefusal("customers.impersonate");
    const [email, setEmail] = useState(customer.email);
    const [password, setPassword] = useState("");
    const formId = `customer-${customer.id}-convert`;
    const chosenPassword = passwordRefusal === null && password.length > 0 ? password : undefined;

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        try {
            await runWithToast(
                () =>
                    convert.mutateAsync(
                        chosenPassword === undefined
                            ? { email: email.trim(), send_password_reset_email: true }
                            : { email: email.trim(), password: chosenPassword },
                    ),
                { success: listT("feedback.converted"), error: listT("feedback.convertFailed") },
                { rethrow: true },
            );
            onOpenChange(false);
        } catch {
            /** The dialog stays open with the typed values. */
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            size="md"
            title={t("convertToAccount")}
            description={t("convertDialog.hint")}
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="submit"
                        form={formId}
                        variant="primary"
                        isLoading={convert.isPending}
                        disabledReason={email.trim() === "" ? reasons("emailRequired") : undefined}
                    >
                        {t("convertToAccount")}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
                <Field label={t("convertDialog.email")} htmlFor={`${formId}-email`} required>
                    <Input
                        id={`${formId}-email`}
                        type="email"
                        dir="ltr"
                        className="text-start"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                    />
                </Field>
                <Field
                    label={t("convertDialog.password")}
                    htmlFor={`${formId}-password`}
                    hint={
                        passwordRefusal === null
                            ? t("convertDialog.passwordHint")
                            : t("convertDialog.linkOnly", { requires: rolesT("requires", { role: rolesT(passwordRefusal) }) })
                    }
                >
                    <Input
                        id={`${formId}-password`}
                        type="password"
                        dir="ltr"
                        className="text-start"
                        autoComplete="new-password"
                        value={passwordRefusal === null ? password : ""}
                        disabled={passwordRefusal !== null}
                        aria-describedby={`${formId}-password-hint`}
                        onChange={(e) => setPassword(e.target.value)}
                    />
                </Field>
            </form>
        </Dialog>
    );
}

interface CustomerSearchRow {
    id: number | string;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
    user: { email: string | null } | null;
}

/**
 * «ادغام با…»: pick the duplicate record to fold into this one. This customer stays (its id, account
 * and history); the duplicate's orders, addresses and tags move over and the duplicate is removed.
 */
function MergeDialog({
    open,
    customer,
    onOpenChange,
}: {
    open: boolean;
    customer: AdminCustomer;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Customers.detail");
    const merge = useMergeCustomers();
    const [picked, setPicked] = useState<(number | string)[]>([]);
    const locale = useLocale() as Locale;

    const search = useCallback(
        async (query: string): Promise<ComboboxOption[]> => {
            const payload = await apiGet<{ data: CustomerSearchRow[] }>("customers", {
                locale,
                query: { q: query.trim() || undefined, limit: 20 },
            });
            return (payload.data ?? [])
                .filter((row) => Number(row.id) !== customer.id)
                .map((row) => {
                    const name = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
                    const contact = row.phone ?? row.user?.email ?? "";
                    return { id: Number(row.id), label: name || contact || `#${row.id}`, sublabel: name ? contact : undefined };
                });
        },
        [customer.id, locale],
    );

    const duplicateId = picked.at(-1);

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            size="md"
            title={t("mergeWith")}
            description={t("mergeHint")}
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        tone="danger"
                        disabledReason={duplicateId === undefined ? t("mergeNeedsCustomer") : undefined}
                        isLoading={merge.isPending}
                        onClick={async () => {
                            if (duplicateId === undefined) return;
                            try {
                                await runWithToast(
                                    () => merge.mutateAsync({ primary_id: customer.id, duplicate_ids: [Number(duplicateId)] }),
                                    { success: t("merged"), error: t("mergeFailed") },
                                    { rethrow: true },
                                );
                                onOpenChange(false);
                            } catch {
                                /** The toast explains; keep the pick. */
                            }
                        }}
                    >
                        {t("mergeConfirm")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-1.5">
                <span id={`customer-${customer.id}-merge`} className="font-medium text-foreground text-ui">
                    {t("mergeDuplicate")}
                </span>
                <MultiCombobox
                    selectedIds={picked}
                    onSelectionChange={(next) => setPicked(next.slice(-1))}
                    onSearch={search}
                    labels={{
                        placeholder: t("mergeSearch"),
                        search: t("mergeSearch"),
                        empty: t("mergeEmpty"),
                        remove: t("delete"),
                        clearAll: t("cancel"),
                    }}
                />
            </div>
        </Dialog>
    );
}
