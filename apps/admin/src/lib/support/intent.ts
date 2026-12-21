/**
 * What the member came to say on «تیکت جدید» (`docs/support.md` §2 "Start flow"): a problem, a
 * question, or feedback (an idea, a feature request, praise or a complaint). The choice only shapes
 * the page's words and which topic the ticket files into; it never sets a priority. Priority is
 * Raayti's call (owner, 2026-12-21): the topic's default, or urgent when the member says the shop is
 * down, which only the problem intent offers.
 */

export const SUPPORT_INTENTS = ["problem", "question", "feedback"] as const;
export type SupportIntent = (typeof SUPPORT_INTENTS)[number];

export type SupportPriority = "low" | "normal" | "high" | "urgent";

/** The topic feedback files into unless the text reads as a feature request. */
export const FEEDBACK_TOPIC = "feedback";
export const FEATURE_TOPIC = "feature_request";

export function isSupportIntent(value: unknown): value is SupportIntent {
    return typeof value === "string" && (SUPPORT_INTENTS as readonly string[]).includes(value);
}

/** The intent a page opens on: a feature-request entry opens on feedback, anything else on a problem. */
export function initialIntent(saved: unknown, entryTopic: string | null | undefined): SupportIntent {
    if (entryTopic === FEATURE_TOPIC || entryTopic === FEEDBACK_TOPIC) return "feedback";
    if (entryTopic) return "problem";
    return isSupportIntent(saved) ? saved : "problem";
}

/**
 * The topic the ticket is sent with. Feedback is a feature request when the text says so, else the
 * feedback topic (or nothing when an operator removed it, and the API files it under «سایر»). A
 * problem or a question takes the member's pick, else the guess, else nothing (the API guesses again).
 */
export function intentTopic(input: {
    intent: SupportIntent;
    chosen: string | null;
    inferred: string | null;
    topicKeys: readonly string[];
}): string | null {
    const { intent, chosen, inferred, topicKeys } = input;
    if (intent === "feedback") {
        if (inferred === FEATURE_TOPIC && topicKeys.includes(FEATURE_TOPIC)) return FEATURE_TOPIC;
        if (topicKeys.includes(FEEDBACK_TOPIC)) return FEEDBACK_TOPIC;
        return topicKeys.includes(FEATURE_TOPIC) ? FEATURE_TOPIC : null;
    }
    return chosen ?? inferred;
}

/** Whether the page asks for a topic at all: feedback files itself. */
export function intentShowsTopic(intent: SupportIntent): boolean {
    return intent !== "feedback";
}

/** The priority the ticket will start at, as the API derives it: the emergency, else the topic's default. */
export function expectedPriority(input: { emergency: boolean; topicPriority: string | null | undefined }): SupportPriority {
    if (input.emergency) return "urgent";
    const priority = input.topicPriority;
    return priority === "low" || priority === "normal" || priority === "high" || priority === "urgent" ? priority : "normal";
}

/** The meta's reply targets are keyed by impact; each priority reads its own card. */
export const PRIORITY_IMPACT = {
    urgent: "shop_down",
    high: "feature_broken",
    normal: "workaround",
    low: "question",
} as const satisfies Record<SupportPriority, string>;
