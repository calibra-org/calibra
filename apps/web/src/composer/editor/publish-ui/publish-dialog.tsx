"use client";

import { type DesignDocument, findSection, type Issue, type SectionInstance, SITE_SCOPE } from "@calibra/composer";
import { ArrowUpDown, Eye, Palette, PencilLine, Plus, Rocket, SlidersHorizontal, Trash2, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { useAnnounce } from "../a11y/announcer";
import { useLabel, useSectionName } from "../a11y/labels";
import { warningHint } from "../hints-ui/collect";
import { PagePublishBody } from "../pages-ui/page-publish";
import { useEditorUi } from "../panels/editor-ui";
import { useEditor, useEditorStore } from "../state/context";
import { Button, Dialog, Spinner, useToast } from "../ui";

import { type ChangeSummary, summarizeChanges } from "./changes";

/**
 * Publish: a short confirmation that says what will change for shoppers (pages touched; sections
 * added, deleted, moved, edited, re-shown or hidden; the theme), lists what is worth a look first
 * (empty sections, expired banners), and takes an optional note for the version list.
 */
export function PublishDialog() {
    const t = useTranslations("composer.editor.publish");
    const pages = useTranslations("composer.editor.pages.publish");
    const ui = useEditorUi();
    /** A content page publishes its own body (and, if chosen, the design's pending changes). */
    const onPage = useEditor((s) => s.pageTarget !== null);
    const done = () => ui.setPublishOpen(false);
    let body = <div className="h-40" />;
    if (ui.publishOpen) body = onPage ? <PagePublishBody onDone={done} /> : <PublishBody onDone={done} />;
    return (
        <Dialog
            open={ui.publishOpen}
            onOpenChange={ui.setPublishOpen}
            title={onPage ? pages("title") : t("title")}
            size="md"
            initialFocus={() => document.querySelector<HTMLElement>("[data-composer-publish-note]")}
        >
            {body}
        </Dialog>
    );
}

function PublishBody({ onDone }: { onDone: () => void }) {
    const t = useTranslations("composer.editor.publish");
    const editor = useTranslations("composer.editor");
    const store = useEditorStore();
    const announce = useAnnounce();
    const toast = useToast();
    const doc = useEditor((s) => s.doc);
    const manifest = useEditor((s) => s.manifest);
    const warnings = useEditor((s) => s.warnings);
    const publishing = useEditor((s) => s.publishing);
    const published = useEditor((s) => s.publishedVersion);
    const [summary, setSummary] = useState<ChangeSummary | null>(null);
    const [note, setNote] = useState("");
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let active = true;
        void (async () => {
            await store.flush();
            let before: DesignDocument | null = null;
            if (published) {
                const res = await store.api.request<{ document: DesignDocument }>("GET", `versions/${published.id}`);
                if (res.ok) before = res.data.document;
            }
            if (active) setSummary(summarizeChanges(before, store.getState().doc, manifest));
        })();
        return () => {
            active = false;
        };
    }, [store, manifest, published]);

    const confirm = async () => {
        setFailed(false);
        const ok = await store.publish(note.trim() || undefined);
        if (!ok) {
            setFailed(true);
            return;
        }
        const number = store.getState().publishedVersion?.number ?? 0;
        announce(editor("announce.published", { number }));
        toast({ tone: "success", title: editor("announce.published", { number }) });
        onDone();
    };

    return (
        <div className="flex flex-col gap-4 p-4" data-testid="composer-publish-dialog">
            <p className="text-body-sm leading-6 text-muted-foreground">{t("description")}</p>
            <section className="flex flex-col gap-2">
                <h3 className="text-body-sm font-bold text-muted-foreground">{t("summary")}</h3>
                {summary === null ? (
                    <p className="flex items-center gap-2 py-3 text-body-sm text-muted-foreground">
                        <Spinner className="size-4" />
                        {t("loading")}
                    </p>
                ) : (
                    <SummaryList summary={summary} />
                )}
            </section>
            <Warnings warnings={warnings} doc={doc} />
            <label className="flex flex-col gap-1.5">
                <span className="text-body-sm font-bold">{t("noteLabel")}</span>
                <input
                    type="text"
                    value={note}
                    maxLength={200}
                    autoComplete="off"
                    enterKeyHint="send"
                    placeholder={t("notePlaceholder")}
                    data-composer-publish-note=""
                    onChange={(event) => setNote(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing) void confirm();
                    }}
                    className="h-11 rounded-control border border-border bg-field px-3 text-field outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                />
            </label>
            {failed ? (
                <p role="alert" className="text-body-sm text-danger-ink">
                    {t("failed")}
                </p>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
                <Button variant="ghost" onClick={onDone}>
                    {t("cancel")}
                </Button>
                <Button
                    loading={publishing}
                    disabled={summary === null}
                    iconStart={<Rocket aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
                    onClick={() => void confirm()}
                    data-testid="composer-publish-confirm"
                >
                    {t("confirm")}
                </Button>
            </div>
        </div>
    );
}

export function SummaryList({ summary }: { summary: ChangeSummary }) {
    const t = useTranslations("composer.editor.publish");
    const label = useLabel();
    const nameOf = useSectionName();
    const manifest = useEditor((s) => s.manifest);
    if (summary.total === 0) {
        return <p className="rounded-control bg-muted px-3 py-3 text-body-sm text-muted-foreground">{t("nothing")}</p>;
    }
    const names = (sections: SectionInstance[]) => sections.map((section) => nameOf(section)).join("، ");
    const row = (key: string, icon: ReactNode, text: string, detail?: string) => (
        <li key={key} className="flex items-start gap-2 text-body-sm">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
                {icon}
            </span>
            <span className="min-w-0">
                <span className="font-medium">{text}</span>
                {detail ? <span className="block truncate text-muted-foreground">{detail}</span> : null}
            </span>
        </li>
    );
    return (
        <div className="flex flex-col gap-3 rounded-tile border border-divider p-3" data-testid="composer-publish-summary">
            {summary.theme ? (
                <ul className="flex flex-col gap-2">
                    {row("theme", <Palette aria-hidden="true" className="size-3" />, t("theme"))}
                </ul>
            ) : null}
            {summary.pages.map((page) => (
                <div key={page.page} className="flex flex-col gap-2">
                    <h4 className="text-caption font-bold text-muted-foreground">
                        {label(
                            manifest.pages[page.page]?.label ??
                                (page.page === SITE_SCOPE ? manifest.site?.label : undefined) ??
                                page.page,
                        )}
                    </h4>
                    <ul className="flex flex-col gap-2">
                        {page.added.length > 0
                            ? row(
                                  "added",
                                  <Plus aria-hidden="true" className="size-3" />,
                                  t("added", { count: page.added.length }),
                                  names(page.added),
                              )
                            : null}
                        {page.removed.length > 0
                            ? row(
                                  "removed",
                                  <Trash2 aria-hidden="true" className="size-3" />,
                                  t("removed", { count: page.removed.length }),
                                  names(page.removed),
                              )
                            : null}
                        {page.moved.length > 0
                            ? row(
                                  "moved",
                                  <ArrowUpDown aria-hidden="true" className="size-3" />,
                                  t("moved", { count: page.moved.length }),
                                  names(page.moved),
                              )
                            : null}
                        {page.edited.length > 0
                            ? row(
                                  "edited",
                                  <PencilLine aria-hidden="true" className="size-3" />,
                                  t("edited", { count: page.edited.length }),
                                  names(page.edited),
                              )
                            : null}
                        {page.visibility.length > 0
                            ? row(
                                  "visibility",
                                  <Eye aria-hidden="true" className="size-3" />,
                                  t("visibility", { count: page.visibility.length }),
                                  names(page.visibility),
                              )
                            : null}
                        {page.settings
                            ? row("settings", <SlidersHorizontal aria-hidden="true" className="size-3" />, t("settings"))
                            : null}
                    </ul>
                </div>
            ))}
        </div>
    );
}

function Warnings({ warnings, doc }: { warnings: Issue[]; doc: DesignDocument }) {
    const t = useTranslations("composer.editor.publish");
    const label = useLabel();
    const nameOf = useSectionName();
    const current = useEditor((s) => s.page);
    const items = warnings.flatMap((issue, index) => {
        /** A site-wide section (the footer) shows on every page: find it from the page being edited. */
        const page = issue.path[0] === "site" ? current : issue.path[1];
        if (typeof page !== "string") return [];
        const mapped = warningHint(issue, doc, page);
        const located = mapped ? findSection(doc, page, mapped.sectionId) : null;
        if (!mapped || !located) return [];
        return [{ key: `${index}`, name: nameOf(located.section), text: label(mapped.hint.message, mapped.hint.params) }];
    });
    if (items.length === 0) return null;
    return (
        <section className="flex flex-col gap-2 rounded-tile bg-warning-soft p-3 text-warning-ink">
            <h3 className="flex items-center gap-1.5 text-body-sm font-bold">
                <TriangleAlert aria-hidden="true" className="size-4" />
                {t("warnings")}
            </h3>
            <ul className="flex flex-col gap-1 text-body-sm">
                {items.map((item) => (
                    <li key={item.key}>
                        <span className="font-medium">{item.name}</span>: {item.text}
                    </li>
                ))}
            </ul>
        </section>
    );
}
