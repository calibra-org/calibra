"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { AlertTriangle, Lightbulb, MessageSquare } from "#/icons";
import { formatOrderNumber } from "#/lib/format";
import type { SupportMeta, SupportSuggest, SupportTicketSummary } from "#/lib/queries/support";
import { cn } from "#/lib/utils";

import { LightBody } from "../light-body";

import { HoursCard } from "./hours-card";

/**
 * The start flow's live side rail (`docs/support.md` §2 step 10): the duplicate guard, matching
 * help snippets and known issues, then the published hours. It answers while the member types and
 * never blocks sending: every card has a way to carry on. Inline-end column on desktop, under the
 * description on a phone.
 */
export function SideRail({
    suggest,
    loading,
    typed,
    hours,
    onSolved,
    onAddToTicket,
    addingTo,
}: {
    suggest: SupportSuggest | undefined;
    loading: boolean;
    /** The member has written enough for suggestions to mean something. */
    typed: boolean;
    hours: SupportMeta["hours"] | undefined;
    onSolved: (input: { snippetId?: number; incidentId?: number }) => void;
    onAddToTicket: (ticket: SupportTicketSummary) => void;
    addingTo: number | null;
}) {
    const t = useTranslations("Support.new.rail");
    const locale = useLocale() as Locale;
    const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
    const dismiss = (key: string) => setDismissed((current) => new Set([...current, key]));
    const duplicates = (suggest?.duplicates ?? []).filter((ticket) => !dismissed.has(`t${ticket.id}`));
    const snippets = (suggest?.snippets ?? []).filter((snippet) => !dismissed.has(`s${snippet.id}`));
    const incidents = (suggest?.incidents ?? []).filter((incident) => !dismissed.has(`i${incident.id}`));
    const empty = duplicates.length === 0 && snippets.length === 0 && incidents.length === 0;

    return (
        <aside aria-label={t("label")} className="flex flex-col gap-3" aria-busy={loading}>
            <div className="flex items-center justify-between gap-2">
                <h3 className="font-medium text-muted-foreground text-meta">{t("title")}</h3>
                {loading ? <Spinner size="xs" /> : null}
            </div>
            {duplicates.map((ticket) => (
                <section
                    key={`t${ticket.id}`}
                    className="flex flex-col gap-2 rounded-lg border border-warning-border bg-warning-subtle p-3"
                >
                    <p className="flex items-start gap-2 text-ui">
                        <MessageSquare className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                            {t("duplicate", { number: formatOrderNumber(ticket.number, locale) })}
                            <span className="mt-0.5 block truncate text-meta text-muted-foreground" title={ticket.subject}>
                                {ticket.subject}
                            </span>
                        </span>
                    </p>
                    <div className="flex flex-wrap gap-2 ps-6">
                        <Button size="xs" variant="outline" onClick={() => onAddToTicket(ticket)} disabled={addingTo !== null}>
                            {addingTo === ticket.id ? <Spinner size="xs" /> : null}
                            {t("addToIt")}
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => dismiss(`t${ticket.id}`)}>
                            {t("newAnyway")}
                        </Button>
                    </div>
                </section>
            ))}
            {incidents.map((incident) => (
                <section key={`i${incident.id}`} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                    <p className="flex items-start gap-2 font-medium text-ui">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                        {incident.title}
                    </p>
                    <p className="ps-6 text-meta text-muted-foreground">{incident.latest_update?.body ?? incident.body}</p>
                    <HelpedRow onYes={() => onSolved({ incidentId: incident.id })} onNo={() => dismiss(`i${incident.id}`)} />
                </section>
            ))}
            {snippets.map((snippet) => (
                <section key={`s${snippet.id}`} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                    <p className="flex items-start gap-2 font-medium text-ui">
                        <Lightbulb className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        {snippet.title}
                    </p>
                    <LightBody source={snippet.body} className="ps-6 text-meta text-foreground leading-6" />
                    <HelpedRow onYes={() => onSolved({ snippetId: snippet.id })} onNo={() => dismiss(`s${snippet.id}`)} />
                </section>
            ))}
            {empty ? (
                <p className={cn("rounded-lg bg-inset p-3 text-meta text-muted-foreground", loading && "opacity-60")}>
                    {typed ? t("nothingMatched") : t("idle")}
                </p>
            ) : null}
            {hours ? <HoursCard hours={hours} /> : null}
        </aside>
    );
}

function HelpedRow({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
    const t = useTranslations("Support.new.rail");
    return (
        <div className="flex flex-wrap gap-2 ps-6">
            <Button size="xs" variant="outline" onClick={onYes}>
                {t("solved")}
            </Button>
            <Button size="xs" variant="ghost" onClick={onNo}>
                {t("notSolved")}
            </Button>
        </div>
    );
}
