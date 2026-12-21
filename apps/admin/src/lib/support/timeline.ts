/**
 * The shape of a support thread before it is drawn (`views/support/thread/thread-timeline.tsx`):
 * messages and events in time order, cut into days, with consecutive messages from one author folded
 * under one header and a divider before the first message the reader has not seen. Pure, so the
 * rules are tested without React.
 */

/** Who wrote a message, as far as grouping cares. */
export interface TimelineAuthor {
    kind: "member" | "operator" | "system";
    /** A stable key per person: the member id, the agent's name, or `system`. */
    key: string;
}

export interface TimelineMessage<M> {
    kind: "message";
    id: number;
    at: number;
    author: TimelineAuthor;
    /** The reader wrote it (never counted as unread). */
    mine: boolean;
    value: M;
}

export interface TimelineEvent<E> {
    kind: "event";
    id: number;
    at: number;
    value: E;
}

export type TimelineEntry<M, E> = TimelineMessage<M> | TimelineEvent<E>;

export type TimelineItem<M, E> =
    | { kind: "day"; key: string; at: number }
    | { kind: "unread"; key: string }
    | { kind: "event"; key: string; entry: TimelineEvent<E> }
    | { kind: "group"; key: string; author: TimelineAuthor; messages: Array<TimelineMessage<M>> };

/** Messages from one author this close together share a header. */
export const GROUP_WINDOW_MS = 10 * 60_000;

/** The local calendar day of a timestamp, as a sortable key. */
export function dayKey(at: number): string {
    const date = new Date(at);
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/**
 * Cuts the entries into items. `lastRead` is the reader's read position when the thread opened (a
 * message id; `null` = never read, `undefined` = no divider at all): the divider goes before the
 * first later message someone else wrote, and only when something was read before it.
 */
export function buildTimeline<M, E>(
    entries: ReadonlyArray<TimelineEntry<M, E>>,
    lastRead: number | null | undefined,
): Array<TimelineItem<M, E>> {
    const sorted = [...entries].sort((a, b) => a.at - b.at || a.id - b.id);
    const items: Array<TimelineItem<M, E>> = [];
    let day: string | null = null;
    let unreadPlaced = lastRead === undefined || lastRead === null;
    let open: Extract<TimelineItem<M, E>, { kind: "group" }> | null = null;

    for (const entry of sorted) {
        const thisDay = dayKey(entry.at);
        if (thisDay !== day) {
            day = thisDay;
            items.push({ kind: "day", key: `d${thisDay}`, at: entry.at });
            open = null;
        }
        if (entry.kind === "event") {
            items.push({ kind: "event", key: `e${entry.id}`, entry });
            open = null;
            continue;
        }
        if (!unreadPlaced && !entry.mine && entry.id > (lastRead as number)) {
            items.push({ kind: "unread", key: "unread" });
            unreadPlaced = true;
            open = null;
        }
        const last = open?.messages.at(-1);
        if (
            open !== null &&
            last !== undefined &&
            open.author.kind === entry.author.kind &&
            open.author.key === entry.author.key &&
            entry.at - last.at <= GROUP_WINDOW_MS
        ) {
            open.messages.push(entry);
            continue;
        }
        open = { kind: "group", key: `g${entry.id}`, author: entry.author, messages: [entry] };
        items.push(open);
    }
    return items;
}
