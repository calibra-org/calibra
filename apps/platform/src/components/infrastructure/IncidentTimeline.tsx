"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { SeverityMarker } from "#/components/charts/SeverityMarker";
import { InlineEmpty, Panel } from "#/components/Panel";
import { Skeleton } from "#/components/ui/skeleton";
import { CheckCircle2 } from "#/icons";
import { formatDateTime } from "#/lib/format";
import { useInfraEvents } from "#/lib/queries";
import type { InfraIncident, InfraRange } from "#/lib/types";
import { cn } from "#/lib/utils";

import { checkName, checkValue } from "./checks";
import { formatDuration } from "./format";
import { LevelPill, useInfraLive } from "./primitives";

const RANGE_MS: Record<InfraRange, number> = { "1h": 3_600_000, "24h": 86_400_000, "7d": 7 * 86_400_000 };
const LIST_LIMIT = 8;

/** Critical stretches are hatched as well as red, so the two levels differ without colour. */
const SEGMENT: Record<"warning" | "critical", string> = {
    warning: "bg-warning-solid",
    critical: "bg-danger bg-[repeating-linear-gradient(135deg,transparent_0_3px,hsl(var(--card)/0.45)_3px_5px)]",
};

interface Lane {
    id: string;
    incidents: InfraIncident[];
}

/** Every warning / critical stretch of one incident, clipped to the window, as start/end percentages. */
function segments(incident: InfraIncident, from: number, to: number) {
    const span = to - from;
    const out: Array<{ level: "warning" | "critical"; start: number; end: number }> = [];
    incident.steps.forEach((step, index) => {
        if (step.level !== "warning" && step.level !== "critical") return;
        const begin = Date.parse(step.at);
        const next = incident.steps[index + 1];
        const finish = next ? Date.parse(next.at) : incident.resolved_at ? Date.parse(incident.resolved_at) : to;
        const start = Math.max(0, (begin - from) / span);
        const end = Math.min(1, (finish - from) / span);
        if (end > start) out.push({ level: step.level, start, end: Math.max(end, start + 0.004) });
    });
    return out;
}

/**
 * Infrastructure → Overview → Incidents: one swimlane per health check that left `ok` inside the
 * chart range, its warning / critical stretches laid on the same time axis as the charts (critical
 * hatched), then the latest incidents as sentences — what, when, for how long, how bad. Built from
 * the sampler's level-transition rows, so it survives restarts and needs no alert rules to set up.
 */
export function IncidentTimeline() {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const { paused, range } = useInfraLive();
    const query = useInfraEvents(range, paused);
    const data = query.data;
    const to = data ? Date.parse(data.generated_at) : Date.now();
    const from = to - RANGE_MS[range];

    const lanes = useMemo<Lane[]>(() => {
        const byId = new Map<string, InfraIncident[]>();
        for (const incident of data?.incidents ?? []) byId.set(incident.id, [...(byId.get(incident.id) ?? []), incident]);
        return [...byId.entries()].map(([id, incidents]) => ({ id, incidents }));
    }, [data]);

    const ticks = useMemo(() => {
        const fmt = new Intl.DateTimeFormat(
            locale === "fa" ? "fa-IR" : "en-US",
            range === "7d" ? { weekday: "short" } : { hour: "2-digit", minute: "2-digit", hour12: false },
        );
        return [0, 0.25, 0.5, 0.75, 1].map((p) => ({ p, label: fmt.format(new Date(from + p * (to - from))) }));
    }, [from, to, locale, range]);

    return (
        <Panel
            title={t("incidents.title")}
            description={t("incidents.hint")}
            action={
                data && data.open > 0 ? (
                    <LevelPill
                        level={data.incidents.some((i) => !i.resolved_at && i.peak === "critical") ? "critical" : "warning"}
                    >
                        {t("incidents.open", { count: data.open })}
                    </LevelPill>
                ) : undefined
            }
        >
            {!data ? (
                <Skeleton className="h-24 w-full" />
            ) : lanes.length === 0 ? (
                <InlineEmpty icon={CheckCircle2}>{t("incidents.none")}</InlineEmpty>
            ) : (
                <div className={cn("flex flex-col gap-4 transition-opacity", query.isPlaceholderData && "opacity-60")}>
                    <div className="flex flex-col gap-1.5">
                        {lanes.map((lane) => {
                            const first = lane.incidents[0];
                            return (
                                <div key={lane.id} className="grid grid-cols-[minmax(6rem,9rem)_1fr] items-center gap-3">
                                    <bdi className="truncate text-muted-foreground text-xs">{checkName(first, t)}</bdi>
                                    <div className="relative h-3 rounded-sm bg-inset" dir="ltr" aria-hidden="true">
                                        {lane.incidents.flatMap((incident) =>
                                            segments(incident, from, to).map((s) => (
                                                <span
                                                    key={`${incident.started_at}-${s.start}`}
                                                    className={cn("absolute inset-y-0 rounded-[2px]", SEGMENT[s.level])}
                                                    style={{ left: `${s.start * 100}%`, width: `${(s.end - s.start) * 100}%` }}
                                                />
                                            )),
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                        <div className="grid grid-cols-[minmax(6rem,9rem)_1fr] gap-3" aria-hidden="true">
                            <span />
                            <div className="flex justify-between text-[10px] text-muted-foreground tabular-nums" dir="ltr">
                                {ticks.map((tick) => (
                                    <span key={tick.p}>{tick.label}</span>
                                ))}
                            </div>
                        </div>
                    </div>

                    <ol className="flex flex-col divide-y divide-border-subtle border-border-subtle border-t">
                        {(data.incidents ?? []).slice(0, LIST_LIMIT).map((incident) => {
                            const figure = checkValue(incident.check, incident.peak_value, locale);
                            return (
                                <li
                                    key={`${incident.id}-${incident.started_at}`}
                                    className="flex items-start gap-2.5 py-2 text-sm"
                                >
                                    <SeverityMarker level={incident.peak} className="mt-1 size-3" />
                                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span>
                                            <bdi className="font-medium">{checkName(incident, t)}</bdi>{" "}
                                            <span className="text-muted-foreground">
                                                {t(`incidents.reached_${incident.peak}`)}
                                                {figure ? ` · ${figure}` : ""}
                                            </span>
                                        </span>
                                        <span className="text-muted-foreground text-xs">
                                            {incident.resolved_at
                                                ? t("incidents.resolved", {
                                                      at: formatDateTime(incident.started_at, locale),
                                                      duration: formatDuration(incident.duration_seconds, locale),
                                                  })
                                                : t("incidents.ongoing", {
                                                      at: formatDateTime(incident.started_at, locale),
                                                      duration: formatDuration(incident.duration_seconds, locale),
                                                  })}
                                        </span>
                                    </div>
                                    {incident.resolved_at ? null : (
                                        <LevelPill level={incident.peak}>{t("incidents.ongoingPill")}</LevelPill>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                </div>
            )}
        </Panel>
    );
}
