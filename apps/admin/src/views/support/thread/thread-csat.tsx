"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupRoot } from "@base-ui/react/radio-group";
import { glideIntoView } from "@raayti/panel-kit/glide";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { type ComponentType, type SVGProps, useEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Frown, Meh, Smile } from "#/icons";
import { formatDate } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type SupportFace, type SupportTicket, useRateSupportTicket } from "#/lib/queries/support";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { cn } from "#/lib/utils";

const FACES: { face: SupportFace; icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
    { face: "great", icon: Smile },
    { face: "okay", icon: Meh },
    { face: "unhappy", icon: Frown },
];

/**
 * «چطور بود؟» once a ticket is solved (`docs/support.md` §2 "CSAT"): three faces, then an optional
 * comment, settled before it is sent. The rating can change for a few days (`csat.changeable_until`). An unhappy face may come
 * back with `offer_reopen`: the card then offers to reply, which reopens the ticket.
 *
 * The solved email's faces and the solved SMS link here with `?rate=great|okay|unhappy` (or `?rate=1`):
 * the card scrolls into view, a face from the link is sent at once (one tap from the email), and the
 * parameter is dropped from the address so a reload does not rate again.
 */
export function CsatCard({ ticket, onReplyInstead }: { ticket: SupportTicket; onReplyInstead: () => void }) {
    const t = useTranslations("Support.thread.csat");
    const locale = useLocale() as Locale;
    const rate = useRateSupportTicket(ticket.id);
    const [face, setFace] = useState<SupportFace | null>(ticket.csat.face);
    const [comment, setComment] = useState(ticket.csat.comment ?? "");
    const [offerReopen, setOfferReopen] = useState(false);
    const editable = ticket.can.rate;
    const dirtyComment = comment.trim() !== (ticket.csat.comment ?? "");
    const sectionRef = useRef<HTMLElement>(null);
    const searchParams = useSearchParams();
    const deepLink = useRef<string | null>(searchParams.get("rate"));

    const submit = async (next: SupportFace, nextComment: string | null) => {
        try {
            const result = await rate.mutateAsync({ score: next, comment: nextComment });
            setOfferReopen(result.meta.offer_reopen);
            if (result.meta.changed) toast.add({ title: t("thanks"), timeout: 2500, data: { tone: "success" } });
        } catch (error) {
            setFace(ticket.csat.face);
            toast.add({ title: proxyErrorMessage(error) ?? t("failed"), timeout: 4000, data: { tone: "error" } });
        }
    };
    /** Arrowing across the faces is a thought, not a decision: only the face it rests on is sent. */
    const settle = useSettleMutation<SupportFace | null, void>({
        committedValue: ticket.csat.face,
        delayMs: 800,
        flushOnUnmount: true,
        mutate: (next) => (next === null ? Promise.resolve() : submit(next, comment.trim() || null)),
    });

    useEffect(() => {
        const link = deepLink.current;
        if (link === null) return;
        deepLink.current = null;
        const url = new URL(window.location.href);
        url.searchParams.delete("rate");
        window.history.replaceState(window.history.state, "", url);
        if (sectionRef.current !== null) glideIntoView(sectionRef.current, { block: "center" });
        const linked = FACES.find((item) => item.face === link)?.face ?? null;
        if (linked === null || !editable || linked === ticket.csat.face) return;
        setFace(linked);
        void submit(linked, ticket.csat.comment);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- consumes the deep link once, on the first render that shows the card
    }, []);

    return (
        <section
            ref={sectionRef}
            aria-labelledby="support-csat-title"
            className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="support-csat-title" className="font-semibold text-body">
                    {t("title")}
                </h2>
                {editable && ticket.csat.changeable_until ? (
                    <span className="text-meta text-muted-foreground">
                        {t("changeUntil", { date: formatDate(ticket.csat.changeable_until, locale) })}
                    </span>
                ) : null}
            </div>
            <RadioGroupRoot
                value={face ?? ""}
                disabled={!editable}
                onValueChange={(next) => {
                    if (typeof next !== "string" || next.length === 0) return;
                    setFace(next as SupportFace);
                    settle.setPending(next as SupportFace);
                }}
                aria-label={t("title")}
                className="flex gap-2"
            >
                {FACES.map(({ face: value, icon: Icon }) => (
                    <Radio.Root
                        key={value}
                        value={value}
                        className={cn(
                            "group flex h-16 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-border-strong text-meta text-muted-foreground outline-none transition-colors duration-150 hover:duration-0",
                            "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                            "data-[checked]:border-selected-edge data-[checked]:bg-selected data-[checked]:text-foreground",
                            "data-[disabled]:cursor-default not-data-[disabled]:hover:bg-accent not-data-[disabled]:hover:text-foreground",
                        )}
                    >
                        <Icon className="size-5 group-data-[checked]:text-selected-foreground" aria-hidden="true" />
                        {t(`faces.${value}`)}
                    </Radio.Root>
                ))}
            </RadioGroupRoot>
            {face !== null && editable ? (
                <div className="flex flex-col gap-2">
                    <Textarea
                        rows={2}
                        value={comment}
                        maxLength={2000}
                        placeholder={t("commentPlaceholder")}
                        aria-label={t("comment")}
                        onChange={(event) => setComment(event.target.value)}
                    />
                    {dirtyComment ? (
                        <Button
                            size="sm"
                            variant="secondary"
                            className="self-end"
                            isLoading={rate.isPending}
                            onClick={() => void submit(face, comment.trim() || null)}
                        >
                            {t("saveComment")}
                        </Button>
                    ) : null}
                </div>
            ) : null}
            {!editable && ticket.csat.comment ? <p className="text-meta text-muted-foreground">{ticket.csat.comment}</p> : null}
            {offerReopen ? (
                <div className="flex flex-wrap items-center gap-2 rounded-md bg-inset px-3 py-2 text-ui">
                    <span className="flex-1">{t("offerReopen")}</span>
                    <Button size="xs" variant="outline" onClick={onReplyInstead}>
                        {t("replyToReopen")}
                    </Button>
                </div>
            ) : null}
        </section>
    );
}
