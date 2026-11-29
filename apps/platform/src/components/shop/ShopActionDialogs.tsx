"use client";

import { OverlayTarget } from "@calibra/panel-kit";
import { useTranslations } from "next-intl";
import { type ReactNode, type RefObject, useRef, useState } from "react";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Radio, RadioGroup } from "#/components/ui/radio-group";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { fieldErrors, serverMessage } from "#/lib/errors";
import {
    type LifecycleRequest,
    openImpersonationTab,
    type ReasonCode,
    useImpersonateTenant,
    useLifecycleTransition,
} from "#/lib/queries";
import { cn } from "#/lib/utils";

/** The minimal shop shape every entry point (list row, detail header, palette) can supply. */
export interface ShopTarget {
    id: number;
    name: string;
    slug: string;
    status: string;
    maintenance_mode?: boolean;
    maintenance_message?: string | null;
    maintenance_until?: string | null;
}

export type ShopAction = "suspend" | "restore" | "archive" | "unarchive" | "maintenance" | "impersonate";

export interface ShopActionRequest {
    action: ShopAction;
    shop: ShopTarget;
    /** Prefilled reason (e.g. "payment received — CAL-001001" when restoring after a payment). */
    defaultReason?: string;
}

const REASON_CODES: ReasonCode[] = ["non_payment", "client_request", "abuse", "migration", "technical", "other"];

/** The status-changing action an operator can take from the shop's current status. */
export function lifecycleActionFor(status: string): "suspend" | "restore" | "unarchive" {
    if (status === "suspended") return "restore";
    if (status === "archived") return "unarchive";
    return "suspend";
}

/**
 * One mount point for every reason-gated shop action: suspend / restore / archive / unarchive,
 * maintenance, and impersonation. Callers hold a {@link ShopActionRequest} in state and clear it on
 * close. The dialog mounts through `OverlayTarget`, so it plays its exit animation with the closing
 * request's content still on screen; every new opening (or another shop/action swapped in while open)
 * remounts it so the form starts blank.
 */
export function ShopActionDialogs({ request, onClose }: { request: ShopActionRequest | null; onClose: () => void }) {
    return (
        <OverlayTarget target={request} identity={(shown) => `${shown.action}:${shown.shop.id}`}>
            {(shown, { open }) => <ShopActionDialog request={shown} open={open} onClose={onClose} />}
        </OverlayTarget>
    );
}

function ShopActionDialog({ request, open, onClose }: { request: ShopActionRequest; open: boolean; onClose: () => void }) {
    if (request.action === "impersonate") return <ImpersonateDialog open={open} shop={request.shop} onClose={onClose} />;
    if (request.action === "maintenance") return <MaintenanceDialog open={open} shop={request.shop} onClose={onClose} />;
    return (
        <LifecycleDialog
            open={open}
            action={request.action}
            shop={request.shop}
            defaultReason={request.defaultReason}
            onClose={onClose}
        />
    );
}

function DialogShell({
    open,
    title,
    description,
    children,
    footer,
    onClose,
    locked,
    initialFocus,
}: {
    open: boolean;
    title: ReactNode;
    description?: ReactNode;
    children: ReactNode;
    footer: ReactNode;
    onClose: () => void;
    locked: boolean;
    /** Field to focus on open — otherwise the first radio takes focus and its ring reads as pre-selected. */
    initialFocus?: RefObject<HTMLElement | null>;
}) {
    return (
        <AlertDialog
            open={open}
            onOpenChange={(next, details) => {
                if (!next && locked) {
                    details.cancel();
                    return;
                }
                if (!next) onClose();
            }}
        >
            <AlertDialogContent initialFocus={initialFocus}>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
                </AlertDialogHeader>
                <div className="flex flex-col gap-4">{children}</div>
                <AlertDialogFooter>{footer}</AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

function LifecycleDialog({
    open,
    action,
    shop,
    defaultReason,
    onClose,
}: {
    open: boolean;
    action: "suspend" | "restore" | "archive" | "unarchive";
    shop: ShopTarget;
    defaultReason?: string;
    onClose: () => void;
}) {
    const t = useTranslations("Lifecycle");
    const tc = useTranslations("Common");
    const transition = useLifecycleTransition();
    const [reasonCode, setReasonCode] = useState<ReasonCode | null>(null);
    const [reason, setReason] = useState(defaultReason ?? "");
    const reasonRef = useRef<HTMLTextAreaElement>(null);
    const [slug, setSlug] = useState("");
    const [voidInvoices, setVoidInvoices] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    const needsCode = action === "suspend" || action === "archive";
    const valid =
        reason.trim().length >= 3 && (!needsCode || reasonCode !== null) && (action !== "archive" || slug.trim() === shop.slug);
    const destructive = action === "suspend" || action === "archive";

    function submit() {
        setFormError(null);
        let request: LifecycleRequest;
        if (action === "suspend") request = { action, reason_code: reasonCode as ReasonCode, reason: reason.trim() };
        else if (action === "archive")
            request = {
                action,
                reason_code: reasonCode as ReasonCode,
                reason: reason.trim(),
                confirm_slug: slug.trim(),
                void_open_invoices: voidInvoices,
            };
        else request = { action, reason: reason.trim() };
        transition.mutate(
            { id: shop.id, request },
            {
                onSuccess: () => {
                    toast.add({ title: t(`done_${action}`, { name: shop.name }), data: { tone: "success" } });
                    onClose();
                },
                onError: (err) => {
                    const fields = fieldErrors(err);
                    setErrors(fields);
                    setFormError(Object.keys(fields).length ? null : (serverMessage(err) ?? tc("error")));
                },
            },
        );
    }

    return (
        <DialogShell
            open={open}
            title={t(`title_${action}`, { name: shop.name })}
            description={t(`body_${action}`)}
            onClose={onClose}
            locked={transition.isPending}
            initialFocus={reasonRef}
            footer={
                <>
                    <Button variant="outline" disabled={transition.isPending} onClick={onClose}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        tone={destructive ? "danger" : undefined}
                        disabled={!valid}
                        isLoading={transition.isPending}
                        onClick={submit}
                    >
                        {t(`confirm_${action}`)}
                    </Button>
                </>
            }
        >
            {needsCode ? (
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 font-medium text-sm">{t("reasonCode")}</legend>
                    <RadioGroup
                        value={reasonCode ?? ""}
                        onValueChange={(v) => setReasonCode(v as ReasonCode)}
                        className="grid grid-cols-2 gap-2"
                    >
                        {REASON_CODES.map((code) => (
                            <label key={code} className="flex items-center gap-2 text-sm">
                                <Radio value={code} />
                                {t(`code_${code}`)}
                            </label>
                        ))}
                    </RadioGroup>
                </fieldset>
            ) : null}
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="lifecycle-reason">{t("reason")}</Label>
                <Textarea
                    ref={reasonRef}
                    id="lifecycle-reason"
                    rows={3}
                    maxLength={500}
                    value={reason}
                    aria-invalid={Boolean(errors.reason)}
                    onChange={(e) => setReason(e.target.value)}
                />
                {errors.reason ? <span className="text-danger text-xs">{errors.reason}</span> : null}
            </div>
            {action === "archive" ? (
                <>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="lifecycle-slug">{t("typeSlug", { slug: shop.slug })}</Label>
                        <Input
                            id="lifecycle-slug"
                            dir="ltr"
                            className="font-mono"
                            value={slug}
                            autoComplete="off"
                            aria-invalid={Boolean(errors.confirm_slug)}
                            onChange={(e) => setSlug(e.target.value)}
                        />
                        {errors.confirm_slug ? <span className="text-danger text-xs">{errors.confirm_slug}</span> : null}
                    </div>
                    <label className="flex items-center gap-2 text-muted-foreground text-sm">
                        <Checkbox checked={voidInvoices} onCheckedChange={(v) => setVoidInvoices(v === true)} />
                        {t("voidOpenInvoices")}
                    </label>
                </>
            ) : null}
            {formError ? (
                <p role="alert" className="text-danger text-sm">
                    {formError}
                </p>
            ) : null}
        </DialogShell>
    );
}

/** `datetime-local` value (local wall time) ↔ ISO. */
function toLocalInput(iso: string | null | undefined): string {
    if (!iso) return "";
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function MaintenanceDialog({ open, shop, onClose }: { open: boolean; shop: ShopTarget; onClose: () => void }) {
    const t = useTranslations("Lifecycle");
    const tc = useTranslations("Common");
    const transition = useLifecycleTransition();
    const [enabled, setEnabled] = useState(!(shop.maintenance_mode ?? false));
    const [message, setMessage] = useState(shop.maintenance_message ?? "");
    const [until, setUntil] = useState(toLocalInput(shop.maintenance_until));
    const [formError, setFormError] = useState<string | null>(null);

    function submit() {
        setFormError(null);
        transition.mutate(
            {
                id: shop.id,
                request: {
                    action: "maintenance",
                    enabled,
                    message: enabled ? message.trim() || null : null,
                    until: enabled && until ? new Date(until).toISOString() : null,
                },
            },
            {
                onSuccess: () => {
                    toast.add({ title: enabled ? t("maintenanceOnDone") : t("maintenanceOffDone"), data: { tone: "success" } });
                    onClose();
                },
                onError: (err) => setFormError(serverMessage(err) ?? tc("error")),
            },
        );
    }

    return (
        <DialogShell
            open={open}
            title={t("maintenanceTitle", { name: shop.name })}
            description={t("maintenanceBody")}
            onClose={onClose}
            locked={transition.isPending}
            footer={
                <>
                    <Button variant="outline" disabled={transition.isPending} onClick={onClose}>
                        {tc("cancel")}
                    </Button>
                    <Button tone={enabled ? "warning" : undefined} isLoading={transition.isPending} onClick={submit}>
                        {enabled ? t("maintenanceOn") : t("maintenanceOff")}
                    </Button>
                </>
            }
        >
            <label className="flex items-center gap-2 text-sm">
                <Switch checked={enabled} onCheckedChange={setEnabled} />
                {t("maintenanceSwitch")}
            </label>
            <div className={cn("flex flex-col gap-4", !enabled && "pointer-events-none opacity-50")}>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="maintenance-message">{t("maintenanceMessage")}</Label>
                    <Textarea
                        id="maintenance-message"
                        rows={2}
                        maxLength={500}
                        value={message}
                        disabled={!enabled}
                        onChange={(e) => setMessage(e.target.value)}
                    />
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="maintenance-until">{t("maintenanceUntil")}</Label>
                    <Input
                        id="maintenance-until"
                        type="datetime-local"
                        dir="ltr"
                        value={until}
                        disabled={!enabled}
                        onChange={(e) => setUntil(e.target.value)}
                    />
                    <span className="text-muted-foreground text-xs">{t("maintenanceUntilHint")}</span>
                </div>
            </div>
            {formError ? (
                <p role="alert" className="text-danger text-sm">
                    {formError}
                </p>
            ) : null}
        </DialogShell>
    );
}

const QUICK_REASONS = ["support", "debug", "setup"] as const;

function ImpersonateDialog({ open, shop, onClose }: { open: boolean; shop: ShopTarget; onClose: () => void }) {
    const t = useTranslations("Impersonate");
    const tc = useTranslations("Common");
    const impersonate = useImpersonateTenant();
    const [reason, setReason] = useState("");
    const valid = reason.trim().length >= 3;

    function submit() {
        impersonate.mutate(
            { id: shop.id, reason: reason.trim() },
            {
                onSuccess: (grant) => {
                    openImpersonationTab(grant);
                    onClose();
                },
            },
        );
    }

    return (
        <DialogShell
            open={open}
            title={t("title", { name: shop.name })}
            description={t("body")}
            onClose={onClose}
            locked={impersonate.isPending}
            footer={
                <>
                    <Button variant="outline" disabled={impersonate.isPending} onClick={onClose}>
                        {tc("cancel")}
                    </Button>
                    <Button disabled={!valid} isLoading={impersonate.isPending} onClick={submit}>
                        {t("confirm")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-wrap gap-1.5">
                {QUICK_REASONS.map((key) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setReason(t(`quick_${key}`))}
                        className="rounded-full border border-border px-2.5 py-1 text-xs transition-colors hover:bg-accent"
                    >
                        {t(`quick_${key}`)}
                    </button>
                ))}
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="impersonate-reason">{t("reason")}</Label>
                <Textarea
                    id="impersonate-reason"
                    rows={2}
                    maxLength={300}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && valid) {
                            e.preventDefault();
                            submit();
                        }
                    }}
                />
            </div>
        </DialogShell>
    );
}
