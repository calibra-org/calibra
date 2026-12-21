import { toEnglishDigits } from "@raayti/shared/digits";

import type { PillTone } from "#/components/StatusPill";
import type { SupportEvent, SupportMessage, SupportSla, SupportStatus } from "#/lib/types";

/**
 * Pure helpers for the console's Support screens (`docs/support.md` §3): tones, SLA countdowns,
 * the merged timeline, `@mention` parsing, macro search and snooze times. No React, no fetches, so
 * every rule here is unit-tested in `support.test.ts`.
 */

/** Status pill tone: «منتظر پاسخ شما» (awaiting the shop) reads as a warning, new work as info. */
export function supportStatusTone(status: string): PillTone {
    switch (status) {
        case "new":
        case "open":
            return "info";
        case "awaiting_customer":
            return "warning";
        case "solved":
            return "success";
        default:
            return "neutral";
    }
}

/** Priority tone: urgent is danger, high a warning, the rest quiet. */
export function supportPriorityTone(priority: string): PillTone {
    if (priority === "urgent") return "danger";
    if (priority === "high") return "warning";
    return "neutral";
}

/** Incident status tone: resolved is success, investigating danger, the middle states a warning. */
export function incidentStatusTone(status: string): PillTone {
    if (status === "resolved") return "success";
    if (status === "investigating") return "danger";
    return "warning";
}

/** Feature request status tone. */
export function featureStatusTone(status: string): PillTone {
    if (status === "shipped") return "success";
    if (status === "declined") return "neutral";
    if (status === "in_progress") return "info";
    if (status === "planned") return "info";
    return "warning";
}

export interface SlaCountdown {
    /** `none` (no target), `paused` (waiting on the shop), else a live target. */
    state: SupportSla["state"];
    tone: PillTone;
    /** Whole minutes to the due time; negative once overdue. `null` without a due time. */
    minutes: number | null;
    overdue: boolean;
}

/**
 * The SLA chip's reading at `now`: minutes left (or overdue) on the active target, its tone (always
 * paired with text in the UI) and whether it is overdue. A breached state is overdue even when the
 * clock has not ticked past the stored due time yet.
 */
export function slaCountdown(sla: SupportSla, now: Date = new Date()): SlaCountdown {
    if (sla.state === "none" || sla.due_at === null) return { state: sla.state, tone: "neutral", minutes: null, overdue: false };
    if (sla.state === "paused") return { state: "paused", tone: "neutral", minutes: null, overdue: false };
    const minutes = Math.round((Date.parse(sla.due_at) - now.getTime()) / 60_000);
    const overdue = sla.state === "breached" || minutes < 0;
    let tone: PillTone = "neutral";
    if (overdue) tone = "danger";
    else if (sla.state === "due_soon") tone = "warning";
    return { state: sla.state, tone, minutes, overdue };
}

/** A minute count as days / hours / minutes (absolute value), for compact duration copy. */
export function splitMinutes(total: number): { days: number; hours: number; minutes: number } {
    const abs = Math.abs(Math.round(total));
    return { days: Math.floor(abs / 1440), hours: Math.floor((abs % 1440) / 60), minutes: abs % 60 };
}

export type TimelineItem =
    | { kind: "message"; at: number; id: string; message: SupportMessage }
    | { kind: "event"; at: number; id: string; event: SupportEvent };

/**
 * Messages, internal notes and events interleaved oldest first. Ties keep messages before events so
 * a reply's status change reads after the reply.
 */
export function buildTimeline(messages: readonly SupportMessage[], events: readonly SupportEvent[]): TimelineItem[] {
    const items: TimelineItem[] = [
        ...messages.map((message) => ({
            kind: "message" as const,
            at: message.created_at ? Date.parse(message.created_at) : 0,
            id: `m${message.id}`,
            message,
        })),
        ...events
            .filter((event) => event.kind !== "created")
            .map((event) => ({
                kind: "event" as const,
                at: event.created_at ? Date.parse(event.created_at) : 0,
                id: `e${event.id}`,
                event,
            })),
    ];
    return items.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === "message" ? -1 : 1));
}

/**
 * The `@token` being typed at `caret`, or `null`. A mention starts after whitespace or the start of
 * the text and runs to the caret without whitespace.
 */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
    const before = text.slice(0, caret);
    const match = /(^|\s)@([^\s@]{0,32})$/u.exec(before);
    if (!match) return null;
    return { start: caret - match[2].length - 1, query: match[2] };
}

/** Replaces the `@token` at `start` with `@name ` and answers the new text and caret. */
export function insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
    const handle = mentionHandle(name);
    const next = `${text.slice(0, start)}@${handle} ${text.slice(caret)}`;
    return { text: next, caret: start + handle.length + 2 };
}

/** An operator's mention handle: their name with spaces joined by underscores (one token). */
export function mentionHandle(name: string): string {
    return name.trim().replace(/\s+/gu, "_");
}

/** The ids of picked operators whose `@handle` is still in the body (a deleted mention notifies no one). */
export function activeMentions(body: string, picked: readonly { id: number; name: string }[]): number[] {
    const ids = new Set<number>();
    for (const op of picked) {
        const handle = mentionHandle(op.name);
        const pattern = new RegExp(`(^|\\s)@${handle.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?=$|[\\s.,،!?؟:])`, "u");
        if (pattern.test(body)) ids.add(op.id);
    }
    return [...ids];
}

/** Folds text for a Persian-aware search: case, ی/ي, ک/ك, ZWNJ and Persian digits compare alike. */
export function foldSearch(text: string): string {
    return toEnglishDigits(text)
        .toLocaleLowerCase()
        .replace(/ي/gu, "ی")
        .replace(/ك/gu, "ک")
        .replace(/[\u200c\u200f\u200e]/gu, " ")
        .replace(/\s+/gu, " ")
        .trim();
}

/** Persian-aware match of a search box against a few fields. */
export function foldedMatch(query: string, ...fields: (string | null | undefined)[]): boolean {
    const q = foldSearch(query);
    if (q === "") return true;
    return fields.some((field) => field !== null && field !== undefined && foldSearch(field).includes(q));
}

/** Tehran is UTC+03:30 all year (no DST since 2022). */
const TEHRAN_OFFSET_MIN = 210;

export type SnoozeOption = "1h" | "4h" | "tomorrow" | "saturday";

/**
 * When a snooze ends, as ISO: in one or four hours, tomorrow 09:00 Tehran, or the next Saturday
 * 09:00 Tehran (the first working day of the week).
 */
export function snoozeUntil(option: SnoozeOption, now: Date = new Date()): string {
    if (option === "1h") return new Date(now.getTime() + 3_600_000).toISOString();
    if (option === "4h") return new Date(now.getTime() + 4 * 3_600_000).toISOString();
    const local = new Date(now.getTime() + TEHRAN_OFFSET_MIN * 60_000);
    let days = 1;
    if (option === "saturday") {
        const weekday = local.getUTCDay();
        days = (6 - weekday + 7) % 7 || 7;
    }
    const target = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, 9, 0);
    return new Date(target - TEHRAN_OFFSET_MIN * 60_000).toISOString();
}

/** Statuses that count as open work (not solved, not closed). */
export function isOpenStatus(status: SupportStatus | string): boolean {
    return status !== "solved" && status !== "closed";
}

/** A comma / Persian-comma separated list typed into one field, trimmed and de-duplicated. */
export function splitList(value: string): string[] {
    return [
        ...new Set(
            value
                .split(/[,،\n]/u)
                .map((part) => part.trim())
                .filter(Boolean),
        ),
    ];
}

/** Keyboard shortcuts on the ticket page, matched on `event.code` so the Persian layout works too. */
export const TICKET_KEYS = {
    KeyR: "reply",
    KeyN: "note",
    KeyA: "assign",
    KeyE: "solve",
    KeyS: "snooze",
    KeyL: "tags",
    KeyP: "priority",
} as const;
export type TicketKeyAction = (typeof TICKET_KEYS)[keyof typeof TICKET_KEYS];

/** The ticket-page action a key press asks for, or `null`. */
export function ticketKeyAction(code: string): TicketKeyAction | null {
    return (TICKET_KEYS as Record<string, TicketKeyAction>)[code] ?? null;
}
