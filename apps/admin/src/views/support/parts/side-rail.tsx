"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { AlertTriangle, Lightbulb, MessageSquare } from "#/icons";
import { formatOrderNumber } from "#/lib/format";
import type { SupportSuggest, SupportTicketSummary } from "#/lib/queries/support";
import { cn } from "#/lib/utils";

import { LightBody } from "../light-body";

/**
 * The start flow's live suggestions (`docs/support.md` §2 step 10), as the new-ticket page's
 * «شاید کمک کند» card: the duplicate guard, then known issues and matching help snippets, as rows.
 * It answers while the member types and never blocks sending: every row has a way to carry on.
 * In the aside on a wide screen, under the description below `xl`. Empty, it says what it will do.
 */
export function SideRail({
    suggest,
    loading,
    typed,
    onSolved,
    onAddToTicket,
    addingTo,
}: {
    suggest: SupportSuggest | undefined;
    loading: boolean;
    /** The member has written enough for suggestions to mean something. */
    typed: boolean;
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
        <RecordCard
            title={t("title")}
            action={loading ? <Spinner size="xs" /> : undefined}
            bodyClassName="gap-3"
            className={cn(loading && empty && "[&_[data-slot=rail-empty]]:opacity-60")}
        >
            <div aria-label={t("label")} aria-busy={loading} className="flex flex-col gap-3">
                {duplicates.map((ticket) => (
                    <section
                        key={`t${ticket.id}`}
                        className="flex flex-col gap-2 rounded-md border border-warning-border bg-warning-subtle p-3"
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
                            <Button
                                size="xs"
                                variant="outline"
                                onClick={() => onAddToTicket(ticket)}
                                disabled={addingTo !== null}
                            >
                                {addingTo === ticket.id ? <Spinner size="xs" /> : null}
                                {t("addToIt")}
                            </Button>
                            <Button size="xs" variant="ghost" onClick={() => dismiss(`t${ticket.id}`)}>
                                {t("newAnyway")}
                            </Button>
                        </div>
                    </section>
                ))}
                {incidents.length + snippets.length > 0 ? (
                    <div className="flex flex-col divide-y divide-border-subtle [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
                        {incidents.map((incident) => (
                            <section key={`i${incident.id}`} className="flex flex-col gap-1.5">
                                <p className="flex items-start gap-2 font-medium text-ui">
                                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                                    {incident.title}
                                </p>
                                <p className="ps-6 text-meta text-muted-foreground">
                                    {incident.latest_update?.body ?? incident.body}
                                </p>
                                <HelpedRow
                                    onYes={() => onSolved({ incidentId: incident.id })}
                                    onNo={() => dismiss(`i${incident.id}`)}
                                />
                            </section>
                        ))}
                        {snippets.map((snippet) => (
                            <section key={`s${snippet.id}`} className="flex flex-col gap-1.5">
                                <p className="flex items-start gap-2 font-medium text-ui">
                                    <Lightbulb className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    {snippet.title}
                                </p>
                                <LightBody source={snippet.body} className="ps-6 text-meta text-foreground leading-6" />
                                <HelpedRow
                                    onYes={() => onSolved({ snippetId: snippet.id })}
                                    onNo={() => dismiss(`s${snippet.id}`)}
                                />
                            </section>
                        ))}
                    </div>
                ) : null}
                {empty ? (
                    <div data-slot="rail-empty" className="flex items-start gap-3 transition-opacity">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-inset text-muted-foreground">
                            <Lightbulb className="size-4" aria-hidden="true" />
                        </span>
                        <p className="pt-2 text-meta text-muted-foreground">{typed ? t("nothingMatched") : t("idle")}</p>
                    </div>
                ) : null}
            </div>
        </RecordCard>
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
