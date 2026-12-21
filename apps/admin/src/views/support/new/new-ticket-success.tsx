"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { Button } from "#/components/ui/button";
import { SheetTitle } from "#/components/ui/sheet";
import { Spinner } from "#/components/ui/spinner";
import { toast } from "#/components/ui/toast";
import { CheckCircle2, Undo2 } from "#/icons";
import { formatNumber, formatOrderNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { type SupportTicket, useCancelSupportTicket } from "#/lib/queries/support";
import { routes } from "#/lib/routes";

import { useMomentText } from "../reply-by";

/**
 * The sent state, in the same sheet (`docs/support.md` §2 step 12): the ticket number, the reply-by
 * promise, three lines on what happens next, «مشاهدهٔ تیکت», and «لغو ارسال» for the few seconds
 * before the team is told (`can.cancel_until`). After «افزودن به آن» it says the message joined
 * the existing ticket instead.
 */
export function NewTicketSuccess({
    ticket,
    added,
    onClose,
}: {
    ticket: SupportTicket;
    added: boolean;
    onClose: () => void;
}): ReactNode {
    const t = useTranslations("Support.new.success");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const moment = useMomentText();
    const cancel = useCancelSupportTicket();
    const [now, setNow] = useState(() => Date.now());
    const undoUntil = added || ticket.can.cancel_until === null ? 0 : Date.parse(ticket.can.cancel_until);
    const secondsLeft = Math.max(0, Math.ceil((undoUntil - now) / 1000));
    useEffect(() => {
        if (undoUntil <= Date.now()) return;
        const timer = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(timer);
    }, [undoUntil]);

    const number = formatOrderNumber(ticket.number, locale);
    /** A page navigation drops the `?sheets=` stack by itself; closing first would race the push with a history step. */
    const open = () => router.push(routes.support.detail.generate({ id: ticket.id }) as never);
    const undo = async () => {
        try {
            await cancel.mutateAsync({ id: ticket.id });
            toast.add({ title: t("undone"), timeout: 3000, data: { tone: "info" } });
            onClose();
        } catch {
            toast.add({ title: t("undoTooLate"), timeout: 4000, data: { tone: "error" } });
        }
    };

    return (
        <div className="flex h-full flex-col">
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto p-6 text-center">
                <span className="grid size-12 place-items-center rounded-full bg-success-subtle">
                    <CheckCircle2 className="size-6 text-success" aria-hidden="true" />
                </span>
                <div className="flex flex-col gap-1.5">
                    <SheetTitle className="font-semibold text-page">
                        {added ? t("addedTitle", { number }) : t("title", { number })}
                    </SheetTitle>
                    <p className="text-body text-muted-foreground">
                        {ticket.expected_reply_at ? t("promise", { when: moment(ticket.expected_reply_at) }) : t("promiseSoon")}
                    </p>
                </div>
                <ol className="flex w-full max-w-md flex-col gap-2 rounded-lg bg-inset p-4 text-start text-ui">
                    {(["read", "notify", "add"] as const).map((key, index) => (
                        <li key={key} className="flex items-start gap-2.5">
                            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-card font-semibold text-micro text-muted-foreground tabular-nums">
                                {formatNumber(index + 1, locale)}
                            </span>
                            <span>{t(`next.${key}`)}</span>
                        </li>
                    ))}
                </ol>
            </div>
            <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-border border-t bg-card px-4 py-3">
                {secondsLeft > 0 ? (
                    <Button variant="ghost" size="sm" onClick={() => void undo()} disabled={cancel.isPending} className="me-auto">
                        {cancel.isPending ? <Spinner size="xs" /> : <Undo2 className="size-4" aria-hidden="true" />}
                        {t("undo", { seconds: formatNumber(secondsLeft, locale) })}
                    </Button>
                ) : null}
                <Button variant="ghost" size="sm" onClick={onClose}>
                    {t("close")}
                </Button>
                <Button variant="primary" size="sm" onClick={open}>
                    {t("view")}
                </Button>
            </footer>
        </div>
    );
}
