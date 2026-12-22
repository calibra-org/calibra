import { UNSAVED_LEAD } from "./title";

/** The one mark the tab's icon carries. */
export type TabMark = "news" | "running" | "done" | "problem";

/** A job this page is running or has just finished; `label` is what the title says about it. */
export interface TabJob {
    state: "running" | "done" | "failed";
    label: string;
}

/** Everything a tab can have to say at one moment. */
export interface TabSignals {
    /** Work at risk: «ذخیره نشد», «آفلاین». It stays until it is solved. */
    problem: string | null;
    job: TabJob | null;
    /** What arrived since the person last looked. */
    news: number;
    unsaved: boolean;
}

/** What the tab shows: one lead in the title, one mark on the icon, and the count beside either. */
export interface TabFace {
    lead: string | null;
    mark: TabMark | null;
    news: number;
}

/**
 * Which signal wins. The title and the icon each take the most urgent one: work at risk, then a job
 * that ended while nobody was looking, then news, then a job still running. Unsaved work never
 * marks the icon (closing the tab already asks, and the icon would change while someone types).
 */
export function resolveTab({ problem, job, news, unsaved }: TabSignals): TabFace {
    if (problem !== null) return { lead: problem, mark: "problem", news };
    if (job !== null && job.state !== "running") {
        return { lead: job.label, mark: job.state === "done" ? "done" : "problem", news };
    }
    if (job !== null) return { lead: job.label, mark: news > 0 ? "news" : "running", news };
    return { lead: unsaved ? UNSAVED_LEAD : null, mark: news > 0 ? "news" : null, news };
}
