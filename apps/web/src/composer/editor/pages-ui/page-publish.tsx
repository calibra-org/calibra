"use client";

import { type Issue, publishIssues, type TextLocale } from "@calibra/composer";
import { CalendarClock, CircleAlert, EyeOff, FileText, Rocket } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { useAnnounce } from "../a11y/announcer";
import { useSectionName } from "../a11y/labels";
import { useEditorUi } from "../panels/editor-ui";
import { useEditor, useEditorStore } from "../state/context";
import { pageDocument, splitView } from "../state/page-target";
import { Button, Checkbox, cn, useToast } from "../ui";

import { pageLabel } from "./switcher-model";

/**
 * Publishing a merchant's content page (docs/pages.md §7.4). The dialog lists what ships: this page,
 * plus "Site-wide changes (theme, footer)" as a checked box when the design has unpublished changes
 * (both then publish in one transaction). A hidden page says so and offers "Publish and show" first,
 * "Publish, keep hidden" second. What still blocks publishing (an empty page, a `⟦…⟧` placeholder
 * in a language the page has a title in) is listed as jump links to the section; the server checks
 * the same rules. "Publish later" stores a schedule instead.
 */

/** The locales a page's publish checks: Persian, plus English only when the page has an English title. */
export function publishLocales(title: { en?: string | null }): TextLocale[] {
    return title.en?.trim() ? ["fa", "en"] : ["fa"];
}

/** The section an issue points at (`[…, "zones", zone, index, …]`), from the page body. */
export function issueSectionId(issue: Issue, zones: Record<string, { id: string }[]>): string | null {
    const at = issue.path.indexOf("zones");
    if (at < 0) return null;
    const zone = issue.path[at + 1];
    const index = issue.path[at + 2];
    if (typeof zone !== "string" || typeof index !== "number") return null;
    return zones[zone]?.[index]?.id ?? null;
}

/** A `datetime-local` value as an ISO instant (the browser's own offset), or `null`. */
export function scheduleInstant(value: string): string | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function PagePublishBody({ onDone }: { onDone: () => void }) {
    const t = useTranslations("composer.editor.pages.publish");
    const editor = useTranslations("composer.editor");
    const locale = useLocale();
    const store = useEditorStore();
    const ui = useEditorUi();
    const announce = useAnnounce();
    const toast = useToast();
    const nameOf = useSectionName();
    const doc = useEditor((s) => s.doc);
    const manifest = useEditor((s) => s.manifest);
    const target = useEditor((s) => s.pageTarget);
    const designPending = useEditor((s) => s.designHasUnpublished);
    const publishing = useEditor((s) => s.publishing);
    const [withDesign, setWithDesign] = useState(true);
    const [note, setNote] = useState("");
    const [later, setLater] = useState(false);
    const [when, setWhen] = useState("");
    const [serverIssues, setServerIssues] = useState<Issue[] | null>(null);
    const [failed, setFailed] = useState<string | null>(null);

    const composition = useMemo(() => splitView(doc).page, [doc]);
    const localIssues = useMemo(() => {
        if (!target || !composition) return [];
        return publishIssues(pageDocument(target.template, composition), manifest, publishLocales(target.meta.title));
    }, [target, composition, manifest]);
    if (!target || !composition) return null;

    const issues = serverIssues ?? localIssues;
    const hidden = target.meta.display_status === "hidden";
    const neverPublished = target.publishedVersionId === null;
    const title = pageLabel(target.meta, locale);

    const run = async (show: boolean | undefined) => {
        setFailed(null);
        const publishAt = later ? scheduleInstant(when) : null;
        if (later && !publishAt) {
            setFailed(t("whenRequired"));
            return;
        }
        const outcome = await store.publishPage({
            note: note.trim() || undefined,
            show,
            withDesign: designPending && withDesign,
            publishAt,
        });
        if (!outcome.ok) {
            if (outcome.issues.length > 0 || outcome.code === "E_PAGE_NOT_PUBLISHABLE") setServerIssues(outcome.issues);
            setFailed(outcome.code === "E_PAGE_TITLE_REQUIRED" ? t("titleRequired") : t("failed"));
            return;
        }
        const message = outcome.scheduled ? t("scheduled") : editor("announce.pagePublished", { title });
        announce(message);
        toast({ tone: "success", title: message });
        onDone();
    };

    const jump = (issue: Issue) => {
        const id = issueSectionId(issue, composition.zones);
        onDone();
        if (!id) return;
        store.select(id);
        ui.openSettings({ kind: "section", id });
    };

    const issueText = (issue: Issue) => {
        const id = issueSectionId(issue, composition.zones);
        const section = id ? composition.zones.main?.find((candidate) => candidate.id === id) : undefined;
        const where = section ? nameOf(section) : "";
        if (issue.code === "page_empty") return t("issues.page_empty");
        if (issue.code === "placeholder_left") {
            return t("issues.placeholder_left", { section: where, locale: String(issue.params?.locale ?? "fa") });
        }
        return t("issues.other", { section: where });
    };

    const blocked = issues.length > 0 && !later;
    const scheduledAt = target.meta.scheduled_publish_at;

    return (
        <div className="flex flex-col gap-4 p-4" data-testid="composer-page-publish">
            <section className="flex flex-col gap-2">
                <h3 className="text-body-sm font-bold text-muted-foreground">{t("ships")}</h3>
                <ul className="flex flex-col gap-1.5 text-body-sm">
                    <li className="flex items-center gap-2">
                        <FileText aria-hidden="true" className="size-4 text-accent-ink" />
                        <span className="min-w-0 flex-1 truncate font-medium">{t("thisPage", { title })}</span>
                    </li>
                    {designPending ? (
                        <li>
                            <Checkbox checked={withDesign} onCheckedChange={setWithDesign} label={t("withDesign")} />
                        </li>
                    ) : null}
                </ul>
            </section>
            {hidden ? (
                <output className="flex items-start gap-2 rounded-tile bg-warning-soft px-3 py-2 text-body-sm text-warning-ink">
                    <EyeOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    {t("hidden")}
                </output>
            ) : null}
            {neverPublished ? <p className="text-body-sm text-muted-foreground">{t("firstPublish")}</p> : null}
            {scheduledAt ? (
                <p className="flex flex-wrap items-center gap-2 rounded-tile bg-info-soft px-3 py-2 text-body-sm text-info-ink">
                    <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1">
                        {t("scheduledFor", {
                            date: new Intl.DateTimeFormat(locale === "fa" ? "fa-IR-u-ca-persian" : "en-GB", {
                                dateStyle: "medium",
                                timeStyle: "short",
                            }).format(new Date(scheduledAt)),
                        })}
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => void store.cancelSchedule()}>
                        {t("cancelSchedule")}
                    </Button>
                </p>
            ) : null}
            {issues.length > 0 ? (
                <section className="flex flex-col gap-1.5" aria-labelledby="page-publish-issues">
                    <h3 id="page-publish-issues" className="text-body-sm font-bold text-danger-ink">
                        {t("blocked")}
                    </h3>
                    <ul className="flex flex-col gap-1">
                        {issues.map((issue, index) => (
                            <li key={`${issue.code}-${index}`}>
                                <button
                                    type="button"
                                    onClick={() => jump(issue)}
                                    className="flex w-full items-start gap-2 rounded-control px-2 py-1.5 text-start text-body-sm hover:bg-muted"
                                >
                                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger-ink" />
                                    <span>{issueText(issue)}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}
            <label className="flex flex-col gap-1.5">
                <span className="text-body-sm font-bold">{editor("publish.noteLabel")}</span>
                <input
                    type="text"
                    value={note}
                    maxLength={200}
                    autoComplete="off"
                    enterKeyHint="done"
                    placeholder={editor("publish.notePlaceholder")}
                    data-composer-publish-note=""
                    onChange={(event) => setNote(event.target.value)}
                    className="h-11 rounded-control border border-border bg-field px-3 text-field outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                />
            </label>
            <div className="flex flex-col gap-2">
                <Checkbox checked={later} onCheckedChange={setLater} label={t("later")} />
                {later ? (
                    <input
                        type="datetime-local"
                        value={when}
                        aria-label={t("when")}
                        onChange={(event) => setWhen(event.target.value)}
                        className="h-11 rounded-control border border-border bg-field px-3 text-field outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                    />
                ) : null}
            </div>
            {failed ? (
                <p role="alert" className="text-body-sm text-danger-ink">
                    {failed}
                </p>
            ) : null}
            <div className={cn("flex flex-wrap justify-end gap-2 pt-1")}>
                <Button variant="ghost" onClick={onDone}>
                    {editor("publish.cancel")}
                </Button>
                {hidden && !later ? (
                    <Button variant="outline" loading={publishing} disabled={blocked} onClick={() => void run(false)}>
                        {t("keepHidden")}
                    </Button>
                ) : null}
                <Button
                    loading={publishing}
                    disabled={blocked}
                    iconStart={<Rocket aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
                    onClick={() => void run(hidden ? true : undefined)}
                    data-testid="composer-page-publish-confirm"
                >
                    {later ? t("schedule") : hidden ? t("publishAndShow") : t("publish")}
                </Button>
            </div>
        </div>
    );
}
