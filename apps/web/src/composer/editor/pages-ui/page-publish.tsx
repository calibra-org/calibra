"use client";

import { type DesignDocument, type Issue, publishIssues } from "@calibra/composer";
import { calendarForLocale, formatDateTime, SHOP_TIME_ZONE, todayIn } from "@calibra/shared/date-time";
import { CalendarClock, CircleAlert, EyeOff, FileText, Rocket } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { useAnnounce } from "../a11y/announcer";
import { useSectionName } from "../a11y/labels";
import { DateTimeField } from "../fields/date-time/date-time-field";
import { useEditorUi } from "../panels/editor-ui";
import { summarizeChanges } from "../publish-ui/changes";
import { useEditor, useEditorStore } from "../state/context";
import { pageDocument, splitView } from "../state/page-target";
import { Button, Checkbox, cn, useToast } from "../ui";

import { groupIssues, type IssueGroup, publishLocales } from "./publish-model";
import { pageLabel } from "./switcher-model";

/**
 * Publishing a merchant's content page (docs/pages.md §7.4). The dialog lists what ships: this page,
 * plus "Site-wide changes (theme, footer)" as an UNCHECKED box with how many changes are pending
 * when the design has unpublished changes (ticked, both publish in one transaction): publishing an
 * About page never ships half-finished footer or theme work by default. A hidden page says so and offers "Publish and show" first,
 * "Publish, keep hidden" second. What still blocks publishing (an empty page, a `⟦…⟧` placeholder
 * in a language the page has a title in) is listed as jump links to the section; the server checks
 * the same rules, grouped per section and language. "Publish later" stores a schedule for the page
 * alone (the site-wide box is not offered then), keeping "show" for a hidden page. With nothing new
 * to publish the button is disabled.
 */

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
    const [withDesign, setWithDesign] = useState(false);
    const [designChanges, setDesignChanges] = useState<number | null>(null);
    const [note, setNote] = useState("");
    const [later, setLater] = useState(false);
    const [when, setWhen] = useState<string | null>(null);
    const [serverIssues, setServerIssues] = useState<Issue[] | null>(null);
    const [failed, setFailed] = useState<string | null>(null);

    const composition = useMemo(() => splitView(doc).page, [doc]);
    const localIssues = useMemo(() => {
        if (!target || !composition) return [];
        return publishIssues(pageDocument(target.template, composition), manifest, publishLocales(target.meta.title));
    }, [target, composition, manifest]);
    useEffect(() => {
        if (!designPending) return;
        let active = true;
        void (async () => {
            const list = await store.api.request<{ id: number }[]>("GET", "versions?limit=1");
            let before: DesignDocument | null = null;
            const latest = list.ok ? list.data[0] : undefined;
            if (latest) {
                const res = await store.api.request<{ document: DesignDocument }>("GET", `versions/${latest.id}`);
                if (res.ok) before = res.data.document;
            }
            const after = splitView(store.getState().doc).design;
            if (active) setDesignChanges(summarizeChanges(before, after, manifest).total);
        })();
        return () => {
            active = false;
        };
    }, [designPending, store, manifest]);
    if (!target || !composition) return null;

    const issues = serverIssues ?? localIssues;
    const hidden = target.meta.display_status === "hidden";
    const neverPublished = target.publishedVersionId === null;
    const title = pageLabel(target.meta, locale);

    const run = async (show: boolean | undefined) => {
        setFailed(null);
        const publishAt = later ? when : null;
        if (later && !publishAt) {
            setFailed(t("whenRequired"));
            return;
        }
        const outcome = await store.publishPage({
            note: note.trim() || undefined,
            show,
            withDesign: designPending && withDesign && !later,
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

    const jump = (id: string | null) => {
        onDone();
        if (!id) return;
        store.select(id);
        ui.openSettings({ kind: "section", id });
    };

    const groupText = (group: IssueGroup) => {
        const section = group.sectionId
            ? composition.zones.main?.find((candidate) => candidate.id === group.sectionId)
            : undefined;
        const where = section ? nameOf(section) : "";
        if (group.code === "page_empty") return t("issues.page_empty");
        if (group.code === "placeholder_left") {
            return t("issues.placeholder_left", { section: where, count: group.count, locale: group.locale });
        }
        return t("issues.other", { section: where });
    };
    const groups = groupIssues(issues, composition.zones);

    /** Nothing new: the page body equals its live version, it shows, and the design part is not chosen. */
    const nothingNew = !target.hasUnpublished && !hidden && !(designPending && withDesign) && !later;
    const blocked = (issues.length > 0 && !later) || nothingNew;
    const scheduledAt = target.meta.scheduled_publish_at;
    let primaryLabel = hidden ? t("publishAndShow") : t("publish");
    if (later) primaryLabel = hidden ? t("scheduleAndShow") : t("schedule");

    return (
        <div className="flex flex-col gap-4 p-4" data-testid="composer-page-publish">
            <section className="flex flex-col gap-2">
                <h3 className="text-body-sm font-bold text-muted-foreground">{t("ships")}</h3>
                <ul className="flex flex-col gap-1.5 text-body-sm">
                    <li className="flex items-center gap-2">
                        <FileText aria-hidden="true" className="size-4 text-accent-ink" />
                        <span className="min-w-0 flex-1 truncate font-medium">{t("thisPage", { title })}</span>
                    </li>
                    {designPending && !later ? (
                        <li className="flex flex-col gap-1">
                            <Checkbox checked={withDesign} onCheckedChange={setWithDesign} label={t("withDesign")} />
                            <span className="ps-7 text-caption text-muted-foreground">
                                {designChanges === null ? t("withDesignPending") : t("withDesignCount", { count: designChanges })}
                            </span>
                        </li>
                    ) : null}
                    {designPending && later ? <li className="text-caption text-muted-foreground">{t("laterPageOnly")}</li> : null}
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
                            date: formatDateTime(scheduledAt, locale, {
                                timeZone: SHOP_TIME_ZONE,
                                calendar: calendarForLocale(locale),
                            }),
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
                        {groups.map((group, index) => (
                            <li key={`${group.code}-${group.sectionId ?? ""}-${group.locale}-${index}`}>
                                <button
                                    type="button"
                                    onClick={() => jump(group.sectionId)}
                                    className="flex w-full items-start gap-2 rounded-control px-2 py-1.5 text-start text-body-sm hover:bg-muted"
                                >
                                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger-ink" />
                                    <span>{groupText(group)}</span>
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
                    <DateTimeField
                        id="composer-page-publish-at"
                        label={t("when")}
                        value={when}
                        bounds={{ min: todayIn(SHOP_TIME_ZONE) }}
                        onChange={setWhen}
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
                {hidden ? (
                    <Button variant="outline" loading={publishing} disabled={blocked} onClick={() => void run(false)}>
                        {later ? t("scheduleKeepHidden") : t("keepHidden")}
                    </Button>
                ) : null}
                <Button
                    loading={publishing}
                    disabled={blocked}
                    iconStart={<Rocket aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
                    onClick={() => void run(hidden ? true : undefined)}
                    data-testid="composer-page-publish-confirm"
                >
                    {primaryLabel}
                </Button>
            </div>
        </div>
    );
}
