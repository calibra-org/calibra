"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Copy, Eye, EyeOff, Mail, TriangleAlert } from "#/icons";
import { copyText } from "#/lib/clipboard";
import { useSendOwnerInvite } from "#/lib/queries";
import type { OwnerCredentials } from "#/lib/types";

interface OwnerHandoffCardProps {
    tenantId: number;
    shopName: string;
    shopUrl?: string;
    credentials: OwnerCredentials;
    /** Invite status from provisioning; `undefined` hides the invite row (e.g. after a reset). */
    inviteSent?: boolean;
    /** Owner email the invite went to (for the "sent to …" line). */
    inviteEmail?: string | null;
}

/**
 * One-time owner hand-off (C8): admin URL, login, and the temporary password (masked, revealable,
 * copyable) plus a ready-to-paste Persian message for WhatsApp / Telegram. The password is held only
 * in this component's props — it is never refetchable, so the card warns that it shows once.
 */
export function OwnerHandoffCard({ tenantId, shopName, shopUrl, credentials, inviteSent, inviteEmail }: OwnerHandoffCardProps) {
    const t = useTranslations("Handoff");
    const [revealed, setRevealed] = useState(false);
    const [sent, setSent] = useState(inviteSent ?? false);
    const invite = useSendOwnerInvite(tenantId);
    const copied = t("copied");
    const failed = t("copyFailed");

    const message = t("message", {
        shop: shopName,
        shopUrl: shopUrl ?? "",
        adminUrl: credentials.admin_url,
        login: credentials.login,
        password: credentials.temporary_password,
    });

    return (
        <div className="mission-panel flex flex-col gap-3 p-4 text-start">
            <Row
                label={t("adminUrl")}
                value={credentials.admin_url}
                onCopy={() => copyText(credentials.admin_url, copied, failed)}
            />
            <Row label={t("login")} value={credentials.login} onCopy={() => copyText(credentials.login, copied, failed)} />
            <div className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs">{t("password")}</span>
                <div className="flex items-center gap-1">
                    <code dir="ltr" className="flex-1 truncate rounded bg-muted px-2 py-1.5 font-mono text-sm tabular-nums">
                        {revealed ? credentials.temporary_password : "•".repeat(20)}
                    </code>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={revealed ? t("hide") : t("reveal")}
                        onClick={() => setRevealed((v) => !v)}
                    >
                        {revealed ? (
                            <EyeOff className="size-4" aria-hidden="true" />
                        ) : (
                            <Eye className="size-4" aria-hidden="true" />
                        )}
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("copy")}
                        onClick={() => copyText(credentials.temporary_password, copied, failed)}
                    >
                        <Copy className="size-4" aria-hidden="true" />
                    </Button>
                </div>
                <p className="flex items-center gap-1.5 text-danger text-xs">
                    <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                    {t("onceWarning")}
                </p>
            </div>

            {inviteSent !== undefined ? (
                <div className="flex items-center justify-between gap-3 border-border border-t pt-3 text-sm">
                    {sent ? (
                        <span className="text-muted-foreground">
                            {t("inviteSent", { email: inviteEmail ?? credentials.login })}
                        </span>
                    ) : (
                        <>
                            <span className="text-muted-foreground">{t("inviteNotSent")}</span>
                            {inviteEmail ? (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    isLoading={invite.isPending}
                                    onClick={() => invite.mutate(undefined, { onSuccess: (r) => setSent(r.sent) })}
                                >
                                    <Mail className="size-4" aria-hidden="true" />
                                    {t("sendInvite")}
                                </Button>
                            ) : null}
                        </>
                    )}
                </div>
            ) : null}

            <Button variant="secondary" onClick={() => copyText(message, copied, failed)}>
                <Copy className="size-4" aria-hidden="true" />
                {t("copyMessage")}
            </Button>
        </div>
    );
}

function Row({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
    const t = useTranslations("Handoff");
    return (
        <div className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">{label}</span>
            <div className="flex items-center gap-1">
                <code dir="ltr" className="flex-1 truncate rounded bg-muted px-2 py-1.5 font-mono text-sm">
                    {value}
                </code>
                <Button variant="ghost" size="icon" aria-label={t("copy")} onClick={onCopy}>
                    <Copy className="size-4" aria-hidden="true" />
                </Button>
            </div>
        </div>
    );
}
