import { tabIconUrl } from "./icon";
import { resolveTab, type TabJob, type TabMark } from "./state";
import { composeTitle } from "./title";

/** Who is speaking: one mounted hook. */
export type TabSource = symbol;

/** The one writer of the tab's title and icon. */
export interface TabController {
    /** The page's own part of the title; the last source to speak wins. */
    setPage: (source: TabSource, page: string | null) => void;
    /** Which view of a list is open («در حال پردازش»), after the page's name. */
    setView: (source: TabSource, view: string | null) => void;
    /** The whole title, with nothing around it: what a printed page's PDF is called. */
    setFileName: (source: TabSource, name: string | null) => void;
    setProblem: (source: TabSource, problem: string | null) => void;
    setJob: (source: TabSource, job: TabJob | null) => void;
    setUnsaved: (source: TabSource, unsaved: boolean) => void;
    setNews: (count: number, format: (count: number) => string) => void;
    /** Stop watching and put the page's own title and icon back. */
    dispose: () => void;
}

const ORIGINAL_ICON = "data-tab-icon";

function last<T>(values: Map<TabSource, T>): T | null {
    let found: T | null = null;
    for (const value of values.values()) found = value;
    return found;
}

function put<T>(values: Map<TabSource, T>, source: TabSource, value: T | null): void {
    if (value === null) values.delete(source);
    else values.set(source, value);
}

/**
 * Lays the live state over the title and icon Next rendered. Next rewrites its `<title>` on every
 * navigation, filter change and refresh, so an observer on `<head>` takes whatever Next wrote as the
 * new base and lays the state over it again; a mutation runs before the next paint, so the plain
 * title is never seen. It only ever changes the title's text and the icon links' `href`, never the
 * elements themselves, which React still owns and removes.
 */
export function createTabController(doc: Document = document): TabController {
    const pages = new Map<TabSource, string>();
    const views = new Map<TabSource, string>();
    const fileNames = new Map<TabSource, string>();
    const problems = new Map<TabSource, string>();
    const jobs = new Map<TabSource, TabJob>();
    const unsaved = new Map<TabSource, true>();
    let news = 0;
    let formatNews: (count: number) => string = String;

    let base = doc.title;
    /** What our own last write reads back as; anything else in the document came from Next. */
    let written: string | null = null;
    let queued = false;
    let disposed = false;

    function applyTitle(title: string): void {
        if (title === "" || title === doc.title) {
            written = doc.title;
            return;
        }
        doc.title = title;
        written = doc.title;
    }

    function applyIcon(mark: TabMark | null): void {
        for (const link of doc.head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')) {
            const original = link.getAttribute(ORIGINAL_ICON) ?? link.getAttribute("href");
            if (original === null) continue;
            const href = mark === null ? original : tabIconUrl(mark);
            if (link.getAttribute("href") === href) continue;
            link.setAttribute(ORIGINAL_ICON, original);
            link.setAttribute("href", href);
        }
    }

    function render(): void {
        if (disposed) return;
        const current = doc.title;
        /**
         * Between two pages React removes the old `<title>` a moment before it adds the new one.
         * Writing then would create an element nobody owns, so wait: the new one wakes the observer.
         */
        if (current === "") {
            written = null;
            return;
        }
        if (current !== written) base = current;
        const fileName = last(fileNames);
        if (fileName !== null) {
            applyTitle(fileName);
            return;
        }
        const face = resolveTab({
            problem: last(problems),
            job: last(jobs),
            news,
            unsaved: unsaved.size > 0,
        });
        applyTitle(
            composeTitle(base, {
                page: last(pages),
                view: last(views),
                lead: face.lead,
                count: face.news > 0 ? formatNews(face.news) : null,
            }),
        );
        applyIcon(face.mark);
    }

    /** Several hooks speak in one commit; the tab changes once. */
    function schedule(): void {
        if (queued || disposed) return;
        queued = true;
        queueMicrotask(() => {
            queued = false;
            render();
        });
    }

    const observer = new MutationObserver(() => {
        if (doc.title !== written || doc.head.querySelector(`link[rel~="icon"]:not([${ORIGINAL_ICON}])`) !== null) schedule();
    });
    observer.observe(doc.head, { childList: true, subtree: true, characterData: true });

    return {
        setPage: (source, page) => {
            put(pages, source, page);
            schedule();
        },
        setView: (source, view) => {
            put(views, source, view);
            schedule();
        },
        setFileName: (source, name) => {
            put(fileNames, source, name);
            schedule();
        },
        setProblem: (source, problem) => {
            put(problems, source, problem);
            schedule();
        },
        setJob: (source, job) => {
            put(jobs, source, job);
            schedule();
        },
        setUnsaved: (source, value) => {
            put(unsaved, source, value ? true : null);
            schedule();
        },
        setNews: (count, format) => {
            news = count;
            formatNews = format;
            schedule();
        },
        dispose: () => {
            observer.disconnect();
            applyTitle(base);
            applyIcon(null);
            disposed = true;
        },
    };
}
