"use client";

import type { Command, SectionInstance, ZoneDefinition } from "@calibra/composer";
import { manifestFor } from "@calibra/composer/registry";
import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, LogOut, Monitor, Redo2, Smartphone, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CanvasImageDrop } from "./fields/slides";
import { EDITOR_SENTINEL } from "./protocol";
import { fieldControl, registeredPanels } from "./registries";
import { createEditorApi } from "./state/api";
import { EditorProvider, useEditor, useEditorStore } from "./state/context";
import { FrameBridge } from "./state/frame-bridge";
import { createEditorStore, type DraftPayload, type EditorStore } from "./state/store";
import { Button, cn, IconButton, Spinner } from "./ui";

export { EDITOR_SENTINEL };

/**
 * The Composer editor shell (lazy: loaded only by `/__editor` through `mounts/shell-mount.tsx`, so
 * shoppers never download it). Foundation's skeleton: top bar (page, save status, undo / redo,
 * device, Publish, Exit), the outline (zones in render order, locked ones with a lock; select, move
 * up / down, hide), the read-only banner with take-over, and the canvas: the real page in a
 * same-origin iframe (`?_cmp=frame`). The editor-UX builder restyles it and adds the on-canvas
 * chrome, drag and drop, the gallery and the settings panels on the same store.
 */
export interface ShellProps {
    page: string;
    locale: string;
    shopName: string;
}

function newTabId(): string {
    return globalThis.crypto.randomUUID();
}

export default function EditorShell(props: ShellProps) {
    const [store, setStore] = useState<EditorStore | null>(null);
    const [failed, setFailed] = useState(false);
    const t = useTranslations("composer.shell");

    useEffect(() => {
        let active = true;
        let created: EditorStore | null = null;
        const api = createEditorApi(newTabId(), props.locale);
        void (async () => {
            const res = await api.request<DraftPayload>("GET", "design");
            const manifest = res.ok ? manifestFor(res.data.template) : null;
            if (!active) return;
            if (!res.ok || !manifest) {
                setFailed(true);
                return;
            }
            created = createEditorStore({ manifest, draft: res.data, page: props.page, api, frame: new FrameBridge() });
            setStore(created);
            await created.acquireLock();
        })();
        const onHide = () => created?.dispose();
        window.addEventListener("pagehide", onHide);
        return () => {
            active = false;
            window.removeEventListener("pagehide", onHide);
            created?.dispose();
        };
    }, [props.locale, props.page]);

    if (failed) {
        return (
            <div data-editor={EDITOR_SENTINEL} className="grid min-h-dvh place-items-center p-4 text-body text-muted-foreground">
                {t("stale")}
            </div>
        );
    }
    if (!store) {
        return (
            <div
                data-editor={EDITOR_SENTINEL}
                className="grid min-h-dvh place-items-center gap-3 p-4 text-body text-muted-foreground"
            >
                <Spinner className="size-6" />
                <span>{t("loading")}</span>
            </div>
        );
    }
    return (
        <EditorProvider store={store}>
            <Layout {...props} />
        </EditorProvider>
    );
}

/** `composer.*` message keys from the package, with a readable fallback when one is missing. */
function useLabel() {
    const t = useTranslations();
    return useCallback(
        (key: string, params?: Record<string, string | number>) =>
            t.has(key) ? t(key, params) : (key.split(".").slice(-2, -1)[0] ?? key),
        [t],
    );
}

function Layout({ shopName, locale }: ShellProps) {
    const t = useTranslations("composer.shell");
    const store = useEditorStore();
    const page = useEditor((s) => s.page);
    const device = useEditor((s) => s.device);
    const [samples, setSamples] = useState<{ product: { slug: string } | null; category: { slug: string } | null } | null>(null);
    const frameRef = useRef<HTMLIFrameElement | null>(null);

    useEffect(() => {
        void store.api.request<typeof samples>("GET", "samples").then((res) => {
            if (res.ok) setSamples(res.data);
        });
    }, [store]);

    useEffect(() => {
        const offSelect = store.frame.on("select", (message) => store.select(message.id));
        const offHover = store.frame.on("hover", (message) => store.hover(message.id));
        return () => {
            offSelect();
            offHover();
        };
    }, [store]);

    const src = useMemo(() => {
        const prefix = locale === "en" ? "/en" : "";
        if (page === "product" && samples?.product)
            return `${prefix}/product/${encodeURIComponent(samples.product.slug)}?_cmp=frame`;
        if (page === "listing" && samples?.category)
            return `${prefix}/category/${encodeURIComponent(samples.category.slug)}?_cmp=frame`;
        return `${prefix}/?_cmp=frame`;
    }, [page, samples, locale]);

    return (
        <div data-editor={EDITOR_SENTINEL} className="flex h-dvh flex-col bg-background text-foreground">
            <TopBar shopName={shopName} />
            <LockBanner />
            <div className="flex min-h-0 flex-1">
                <Outline />
                <main className="flex min-w-0 flex-1 justify-center overflow-hidden bg-muted p-3">
                    <iframe
                        ref={(node) => {
                            frameRef.current = node;
                            store.frame.attach(node);
                        }}
                        key={src}
                        src={src}
                        title={t("canvas")}
                        data-testid="composer-canvas"
                        className={cn(
                            "h-full rounded-card border border-border bg-surface shadow-card-hover",
                            device === "mobile" ? "w-[390px]" : "w-full",
                        )}
                    />
                </main>
                <SelectedSettings />
            </div>
            <CanvasImageDrop />
        </div>
    );
}

/**
 * Skeleton settings dock: the selected section's fields that have a registered control (the
 * slides editor today). The editor-UX builder's settings popover / sheet replaces it.
 */
function SelectedSettings() {
    const label = useLabel();
    const store = useEditorStore();
    const selection = useEditor((s) => s.selection);
    const page = useEditor((s) => s.page);
    const doc = useEditor((s) => s.doc);
    const manifest = useEditor((s) => s.manifest);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const section = selection
        ? Object.values(doc.pages[page]?.zones ?? {})
              .flat()
              .find((entry) => entry.id === selection)
        : undefined;
    const definition = section ? manifest.sections[section.type] : undefined;
    const fields = definition?.settings.filter((field) => !field.hidden && fieldControl(field.kind)) ?? [];
    if (!section || !definition || fields.length === 0) return null;
    return (
        <aside
            aria-label={label(definition.label)}
            data-testid="composer-settings"
            className="flex shrink-0 flex-col gap-4 overflow-y-auto bg-surface p-3 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-overlay max-lg:max-h-[55dvh] max-lg:border-t max-lg:border-border max-lg:shadow-float lg:w-96 lg:border-s lg:border-border"
        >
            <h2 className="text-title-sm font-bold">{label(definition.label)}</h2>
            {fields.map((field) => {
                const Control = fieldControl(field.kind)!;
                return (
                    <Control
                        key={field.key}
                        field={field}
                        value={section.settings[field.key]}
                        sectionId={section.id}
                        disabled={!writable}
                        onChange={(value) =>
                            store.dispatch({ op: "setting", page, id: section.id, key: field.key, value }, label(field.label))
                        }
                    />
                );
            })}
        </aside>
    );
}

/** The save pill's message: what the merchant should know right now. */
function statusKey(saveState: string, hasUnpublished: boolean): string {
    if (saveState === "saving" || saveState === "dirty") return "saving";
    if (saveState === "error") return "saveFailed";
    if (hasUnpublished) return "unsaved";
    return "noChanges";
}

function SaveStatus() {
    const t = useTranslations("composer.shell");
    const saveState = useEditor((s) => s.saveState);
    const hasUnpublished = useEditor((s) => s.hasUnpublished);
    const text = t(statusKey(saveState, hasUnpublished));
    return (
        <span
            role="status"
            aria-live="polite"
            data-testid="composer-save-status"
            data-state={saveState}
            className="text-body-sm text-muted-foreground"
        >
            {text}
        </span>
    );
}

function TopBar({ shopName }: { shopName: string }) {
    const t = useTranslations("composer.shell");
    const label = useLabel();
    const store = useEditorStore();
    const manifest = useEditor((s) => s.manifest);
    const page = useEditor((s) => s.page);
    const device = useEditor((s) => s.device);
    const canUndo = useEditor((s) => s.history.past.length > 0 && s.lock.held);
    const canRedo = useEditor((s) => s.history.future.length > 0 && s.lock.held);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const publishing = useEditor((s) => s.publishing);
    const canPublish = useEditor((s) => s.hasUnpublished || s.saveState !== "saved");
    const panels = registeredPanels();

    const exit = async () => {
        store.dispose();
        await store.api.request("DELETE", "session");
        window.location.assign("/");
    };

    return (
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-3">
            <span className="truncate text-title-sm font-bold">{shopName}</span>
            <label className="flex items-center gap-2 text-body-sm">
                <span className="text-muted-foreground">{t("page")}</span>
                <select
                    value={page}
                    onChange={(event) => store.setPage(event.target.value)}
                    className="h-9 rounded-control border border-border bg-field px-2 text-body-sm"
                >
                    {Object.values(manifest.pages).map((definition) => (
                        <option key={definition.key} value={definition.key}>
                            {label(definition.label)}
                        </option>
                    ))}
                </select>
            </label>
            <SaveStatus />
            <div className="ms-auto flex items-center gap-1">
                <IconButton label={t("undo")} size="sm" disabled={!canUndo} onClick={() => store.undo()}>
                    <Undo2 className="size-4 rtl:-scale-x-100" />
                </IconButton>
                <IconButton label={t("redo")} size="sm" disabled={!canRedo} onClick={() => store.redo()}>
                    <Redo2 className="size-4 rtl:-scale-x-100" />
                </IconButton>
                <IconButton
                    label={device === "mobile" ? t("desktop") : t("mobile")}
                    size="sm"
                    onClick={() => store.setDevice(device === "mobile" ? "desktop" : "mobile")}
                >
                    {device === "mobile" ? <Monitor className="size-4" /> : <Smartphone className="size-4" />}
                </IconButton>
                {panels.map((panel) => (
                    <IconButton key={panel.key} label={label(panel.label)} size="sm">
                        <panel.icon className="size-4" />
                    </IconButton>
                ))}
                <Button
                    size="sm"
                    loading={publishing}
                    disabled={!writable || !canPublish}
                    onClick={() => void store.publish()}
                    data-testid="composer-publish"
                >
                    {publishing ? t("publishing") : t("publish")}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    iconStart={<LogOut className="size-4 rtl:-scale-x-100" />}
                    onClick={() => void exit()}
                >
                    {t("exit")}
                </Button>
            </div>
        </header>
    );
}

function LockBanner() {
    const t = useTranslations("composer.shell");
    const store = useEditorStore();
    const lock = useEditor((s) => s.lock);
    const notice = useEditor((s) => s.notice);
    const holder = lock.holder?.name ?? "";
    let text: string | null = null;
    if (lock.lost) text = t("lockLost", { name: holder });
    else if (!lock.held && lock.holder) text = t("readOnly", { name: holder });
    else if (notice?.kind === "stale") text = t("stale");
    else if (notice?.kind === "published")
        text = `${t("published")} · ${t("versionLabel", { number: notice.params?.number ?? 0 })}`;
    if (!text) return null;
    const readOnly = !lock.held;
    return (
        <div
            role="status"
            className="flex items-center gap-3 border-b border-border bg-accent-soft px-3 py-2 text-body-sm text-accent-ink"
        >
            <span>{text}</span>
            {readOnly ? (
                <Button size="sm" variant="secondary" onClick={() => void store.takeOver()}>
                    {t("takeOver")}
                </Button>
            ) : (
                <button type="button" className="ms-auto text-caption underline" onClick={() => store.clearNotice()}>
                    ×
                </button>
            )}
        </div>
    );
}

function Outline() {
    const t = useTranslations("composer.shell");
    const label = useLabel();
    const manifest = useEditor((s) => s.manifest);
    const page = useEditor((s) => s.page);
    const doc = useEditor((s) => s.doc);
    const definition = manifest.pages[page];
    if (!definition) return null;
    return (
        <aside
            aria-label={t("outline")}
            className="flex w-72 shrink-0 flex-col overflow-y-auto border-e border-border bg-surface"
        >
            <h2 className="px-3 pt-3 pb-1 text-caption font-bold text-muted-foreground">{t("outline")}</h2>
            {definition.zones.map((zone) => (
                <ZoneRows
                    key={zone.key}
                    zone={zone}
                    sections={doc.pages[page]?.zones[zone.key] ?? []}
                    title={label(zone.label)}
                />
            ))}
        </aside>
    );
}

function ZoneRows({ zone, sections, title }: { zone: ZoneDefinition; sections: SectionInstance[]; title: string }) {
    const t = useTranslations("composer.shell");
    if (zone.locked) {
        return (
            <div className="mx-2 my-1 flex items-center gap-2 rounded-control bg-muted px-2 py-2 text-body-sm text-muted-foreground">
                <Lock aria-hidden="true" className="size-4" />
                <span>{title}</span>
                <span className="sr-only">{t("locked")}</span>
            </div>
        );
    }
    return (
        <section className="px-2 py-1">
            <h3 className="px-1 py-1 text-caption text-muted-foreground">{title}</h3>
            <ol className="flex flex-col gap-0.5" data-testid={`composer-outline-${zone.key}`}>
                {sections.map((section, index) => (
                    <SectionRow key={section.id} section={section} zone={zone.key} index={index} />
                ))}
            </ol>
        </section>
    );
}

function SectionRow({ section, zone, index }: { section: SectionInstance; zone: string; index: number }) {
    const t = useTranslations("composer.shell");
    const label = useLabel();
    const store = useEditorStore();
    const page = useEditor((s) => s.page);
    const selected = useEditor((s) => s.selection === section.id);
    const hovered = useEditor((s) => s.hover === section.id);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const manifest = useEditor((s) => s.manifest);
    const name = label(manifest.sections[section.type]?.label ?? section.type);
    const hidden = section.hidden?.mobile && section.hidden?.desktop;

    const run = (command: Command, text: string) => {
        const reason = store.dispatch(command, text);
        if (!reason) store.select(section.id);
    };
    const up: Command = { op: "move", page, id: section.id, zone, index: index - 1 };
    const down: Command = { op: "move", page, id: section.id, zone, index: index + 1 };
    const canUp = writable && index > 0 && store.can(up).ok;
    const canDown = writable && store.can(down).ok;

    return (
        <li
            data-testid="composer-outline-row"
            data-section-id={section.id}
            className={cn(
                "flex items-center gap-1 rounded-control px-1 py-0.5",
                selected ? "bg-accent-soft text-accent-ink" : hovered ? "bg-muted" : "",
            )}
            onMouseEnter={() => store.hover(section.id)}
            onMouseLeave={() => store.hover(null)}
        >
            <button
                type="button"
                className={cn(
                    "min-w-0 flex-1 truncate py-1.5 text-start text-body-sm",
                    hidden && "text-muted-foreground line-through",
                )}
                aria-current={selected || undefined}
                onClick={() => store.select(section.id)}
            >
                {name}
            </button>
            <IconButton
                label={t("moveUp")}
                size="sm"
                disabled={!canUp}
                onClick={() => run(up, t("moveUp"))}
                data-testid="composer-move-up"
            >
                <ChevronUp className="size-4" />
            </IconButton>
            <IconButton
                label={t("moveDown")}
                size="sm"
                disabled={!canDown}
                onClick={() => run(down, t("moveDown"))}
                data-testid="composer-move-down"
            >
                <ChevronDown className="size-4" />
            </IconButton>
            <IconButton
                label={hidden ? t("show") : t("hide")}
                size="sm"
                disabled={!writable}
                onClick={() =>
                    run({ op: "hide", page, id: section.id, device: "both", hidden: !hidden }, hidden ? t("show") : t("hide"))
                }
            >
                {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </IconButton>
        </li>
    );
}
