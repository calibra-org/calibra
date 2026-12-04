/**
 * The copy every personal section's controls need ("Why am I seeing these?", "Not interested", the
 * off switch), translated on the server. Kept apart from the Why sheet so that sheet stays reachable
 * only through its lazy import: other modules importing a type from it put it in the eager graph and
 * Turbopack's dev lazy compilation then served its chunk as a 404, taking the section down.
 */
export interface RecsControlsCopy {
    why: string;
    whyBody: string;
    /** The deals line ("prices are the same for everyone"), on the deals surfaces only. */
    whyDeals?: string;
    close: string;
    switchLabel: string;
    switchHint: string;
    notInterested: string;
    hidden: string;
}
