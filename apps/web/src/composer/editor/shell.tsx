"use client";

import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { manifestFor } from "@calibra/composer/registry";
import { CircleHelp, ExternalLink, History, Keyboard, ListTree, LogOut, MoreHorizontal, Rocket, Undo } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { Announcer } from "./a11y/announcer";
import { useLabel } from "./a11y/labels";
import { Canvas } from "./canvas/canvas";
import { DeviceToggle } from "./device/device-toggle";
import { registerGenericFields } from "./fields";
import { CanvasImageDrop } from "./fields/slides";
import { Gallery } from "./gallery/gallery";
import { HintsProvider } from "./hints-ui/use-hints";
import { HistoryButtons } from "./history-ui/history-buttons";
import { LockBanner, LockLostDialog, Notices } from "./lock-ui/lock-ui";
import { OutlinePanel, OutlineSheet } from "./outline/outline";
import { EditorUiProvider, useEditorUi } from "./panels/editor-ui";
import { SettingsPanel } from "./panels/settings-panel";
import { ThemeLiveSync } from "./panels/theme";
import { useMediaQuery } from "./panels/use-media-query";
import { EDITOR_SENTINEL } from "./protocol";
import { PublishDialog } from "./publish-ui/publish-dialog";
import { SaveStatus } from "./publish-ui/save-status";
import { registeredPanels } from "./registries";
import { ShortcutsDialog, useShortcuts } from "./shortcuts/shortcuts";
import { createEditorApi } from "./state/api";
import { EditorProvider, useEditor, useEditorStore } from "./state/context";
import { FrameBridge } from "./state/frame-bridge";
import { createEditorStore, type DraftPayload, type EditorStore } from "./state/store";
import { Tour, useFirstRunTour } from "./tour/tour";
import {
    Button,
    cn,
    Dialog,
    FOCUS_RING,
    iconButtonClasses,
    Select,
    Spinner,
    ToastProvider,
    Tooltip,
} from "./ui";
import { VersionsSheet } from "./versions-ui/versions-sheet";

export { EDITOR_SENTINEL };

registerGenericFields();

/**
 * The Composer editor shell (lazy: loaded only by `/__editor` through `mounts/shell-mount.tsx`, so
 * shoppers never download it). Top bar (page, autosave, device, undo / redo, versions, panels,
 * publish), the outline at the inline start, the canvas (the real page in a same-origin iframe with
 * the shell's chrome drawn over it), the settings sheet docked at the inline end, and the overlays
 * (gallery, publish, versions, lock, tour, shortcuts). Everything edits through one store.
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

    const direction = props.locale === "en" ? "ltr" : "rtl";
    let body: ReactNode;
    if (failed) {
        body = (
            <div data-editor={EDITOR_SENTINEL} className="grid min-h-dvh place-items-center p-4 text-body text-muted-foreground">
                {t("stale")}
            </div>
        );
    } else if (!store) {
        body = (
            <div data-editor={EDITOR_SENTINEL} className="grid min-h-dvh place-items-center p-4 text-body text-muted-foreground">
                <span className="flex flex-col items-center gap-3">
                    <Spinner className="size-6" />
                    <span>{t("loading")}</span>
                </span>
            </div>
        );
    } else {
        body = (
            <EditorProvider store={store}>
                <EditorUiProvider>
                    <HintsProvider>
                        <Layout {...props} />
                    </HintsProvider>
                </EditorUiProvider>
            </EditorProvider>
        );
    }
    return (
        <DirectionProvider direction={direction}>
            <ToastProvider>
                <Announcer>{body}</Announcer>
            </ToastProvider>
        </DirectionProvider>
    );
}

interface Samples {
    product: { slug: string } | null;
    category: { slug: string } | null;
}

function Layout({ shopName }: ShellProps) {
    const store = useEditorStore();
    const ui = useEditorUi();
    const page = useEditor((s) => s.page);
    const selection = useEditor((s) => s.selection);
    const [samples, setSamples] = useState<Samples | null>(null);
    const [contentLocale, setContentLocale] = useState<"fa" | "en">("fa");
    const onFrameKeyDown = useShortcuts();
    useFirstRunTour();

    /** A phone-sized editor always previews the phone layout (the device toggle is hidden there). */
    const wide = useMediaQuery("(min-width: 48rem)");
    useEffect(() => {
        if (!wide && store.getState().device !== "mobile") store.setDevice("mobile");
    }, [wide, store]);

    useEffect(() => {
        void store.api.request<Samples>("GET", "samples").then((res) => {
            if (res.ok) setSamples(res.data);
        });
    }, [store]);

    /** The settings sheet follows the selection; deselecting closes it. */
    const { settings, openSettings, closeSettings } = ui;
    useEffect(() => {
        if (settings?.kind !== "section") return;
        if (selection === null) closeSettings();
        else if (selection !== settings.id) openSettings({ kind: "section", id: selection });
    }, [selection, settings, openSettings, closeSettings]);

    const src = useMemo(() => {
        const prefix = contentLocale === "en" ? "/en" : "";
        if (page === "product" && samples?.product)
            return `${prefix}/product/${encodeURIComponent(samples.product.slug)}?_cmp=frame`;
        if (page === "listing" && samples?.category)
            return `${prefix}/category/${encodeURIComponent(samples.category.slug)}?_cmp=frame`;
        return `${prefix}/?_cmp=frame`;
    }, [page, samples, contentLocale]);

    return (
        <div data-editor={EDITOR_SENTINEL} className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
            <ThemeLiveSync />
            <TopBar shopName={shopName} contentLocale={contentLocale} onContentLocale={setContentLocale} />
            <LockBanner />
            <Notices />
            <div className="flex min-h-0 flex-1">
                <OutlinePanel />
                <main className="flex min-w-0 flex-1 flex-col">
                    <Canvas src={src} onFrameKeyDown={onFrameKeyDown} />
                </main>
                <SettingsPanel />
                <RegisteredPanel />
            </div>
            <CanvasImageDrop />
            <OutlineSheet />
            <Gallery />
            <PublishDialog />
            <VersionsSheet />
            <LockLostDialog />
            <ShortcutsDialog />
            <Tour />
        </div>
    );
}

/**
 * The open top-bar panel (theme, …): a column docked at the inline end next to the canvas on a wide
 * editor, so its live preview stays visible; an overlay on narrower screens. The panel draws its own
 * header and close button.
 */
function RegisteredPanel() {
    const ui = useEditorUi();
    const Component = registeredPanels().find((definition) => definition.key === ui.panel)?.Component ?? null;
    if (!Component) return null;
    return (
        <aside className="cmp-dock flex w-[22.5rem] shrink-0 flex-col border-s border-border bg-surface max-lg:fixed max-lg:inset-y-0 max-lg:end-0 max-lg:z-overlay max-lg:w-full max-lg:max-w-sm max-lg:shadow-popover">
            <Component onClose={ui.closePanel} />
        </aside>
    );
}

function TopBar({
    shopName,
    contentLocale,
    onContentLocale,
}: {
    shopName: string;
    contentLocale: "fa" | "en";
    onContentLocale: (locale: "fa" | "en") => void;
}) {
    const t = useTranslations("composer.editor.topbar");
    const label = useLabel();
    const store = useEditorStore();
    const ui = useEditorUi();
    const manifest = useEditor((s) => s.manifest);
    const page = useEditor((s) => s.page);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const publishing = useEditor((s) => s.publishing);
    const canPublish = useEditor((s) => s.hasUnpublished || s.saveState !== "saved");
    const [discardOpen, setDiscardOpen] = useState(false);
    const panels = registeredPanels();

    const exit = async () => {
        await store.flush();
        store.dispose();
        await store.api.request("DELETE", "session");
        window.location.assign("/");
    };

    const menuItem =
        "flex h-10 w-full cursor-default items-center gap-3 rounded-control px-3 text-body text-foreground outline-none select-none data-highlighted:bg-muted data-disabled:opacity-50";

    return (
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-2 sm:px-3">
            <button
                type="button"
                aria-label={t("outline")}
                onClick={() => ui.setOutlineOpen(true)}
                className={iconButtonClasses({ size: "sm", className: "md:hidden" })}
            >
                <ListTree aria-hidden="true" className="size-4" />
            </button>
            <span className="hidden max-w-40 truncate text-body font-bold lg:inline">{shopName}</span>
            <span aria-hidden="true" className="hidden h-6 w-px bg-divider lg:inline" />
            <div className="w-36 sm:w-44">
                <Select
                    value={page}
                    onValueChange={(next) => {
                        if (!next || next === page) return;
                        ui.closeSettings();
                        store.setPage(next);
                    }}
                    options={Object.values(manifest.pages).map((definition) => ({
                        value: definition.key,
                        label: label(definition.label),
                    }))}
                    className="h-9"
                />
            </div>
            <div className="hidden min-w-0 sm:block">
                <SaveStatus />
            </div>
            <div className="ms-auto flex items-center gap-1 sm:gap-1.5">
                <DeviceToggle />
                <fieldset className="hidden items-center rounded-control bg-muted p-0.5 lg:flex">
                    <legend className="sr-only">{t("contentLocale")}</legend>
                    {(["fa", "en"] as const).map((locale) => (
                        <button
                            key={locale}
                            type="button"
                            aria-pressed={contentLocale === locale}
                            onClick={() => onContentLocale(locale)}
                            className={cn(
                                "h-7 rounded-control px-2 text-caption font-bold text-muted-foreground transition-colors",
                                contentLocale === locale && "bg-surface text-foreground shadow-xs",
                                FOCUS_RING,
                            )}
                        >
                            {locale === "fa" ? "فا" : "EN"}
                        </button>
                    ))}
                </fieldset>
                <span aria-hidden="true" className="hidden h-6 w-px bg-divider md:inline" />
                <HistoryButtons />
                <Tooltip content={t("versions")} side="bottom">
                    <button
                        type="button"
                        aria-label={t("versions")}
                        onClick={() => ui.setVersionsOpen(true)}
                        className={iconButtonClasses({ size: "sm", className: "hidden sm:inline-grid" })}
                        data-testid="composer-versions-open"
                    >
                        <History aria-hidden="true" className="size-4" />
                    </button>
                </Tooltip>
                {panels.map((definition) => (
                    <Tooltip key={definition.key} content={label(definition.label)} side="bottom">
                        <button
                            type="button"
                            aria-label={label(definition.label)}
                            aria-pressed={ui.panel === definition.key}
                            onClick={() => ui.togglePanel(definition.key)}
                            data-testid={`composer-panel-${definition.key}`}
                            className={iconButtonClasses({
                                size: "sm",
                                className: cn(ui.panel === definition.key && "bg-accent-soft text-accent-ink"),
                            })}
                        >
                            <definition.icon className="size-4" />
                        </button>
                    </Tooltip>
                ))}
                <BaseMenu.Root>
                    <BaseMenu.Trigger
                        aria-label={t("more")}
                        className={iconButtonClasses({ size: "sm" })}
                        data-testid="composer-more"
                    >
                        <MoreHorizontal aria-hidden="true" className="size-4" />
                    </BaseMenu.Trigger>
                    <BaseMenu.Portal>
                        <BaseMenu.Positioner side="bottom" align="end" sideOffset={8} className="z-overlay">
                            <BaseMenu.Popup className="min-w-56 rounded-tile border border-divider bg-surface p-1.5 shadow-popover outline-none motion-popover">
                                <BaseMenu.Item className={cn(menuItem, "sm:hidden")} onClick={() => ui.setVersionsOpen(true)}>
                                    <History aria-hidden="true" className="size-4" />
                                    {t("versions")}
                                </BaseMenu.Item>
                                <BaseMenu.Item className={menuItem} onClick={() => ui.setTourOpen(true)}>
                                    <CircleHelp aria-hidden="true" className="size-4" />
                                    {t("tour")}
                                </BaseMenu.Item>
                                <BaseMenu.Item className={menuItem} onClick={() => ui.setShortcutsOpen(true)}>
                                    <Keyboard aria-hidden="true" className="size-4" />
                                    {t("shortcuts")}
                                </BaseMenu.Item>
                                <BaseMenu.Item className={menuItem} onClick={() => window.open("/", "_blank", "noopener")}>
                                    <ExternalLink aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                                    {t("viewShop")}
                                </BaseMenu.Item>
                                <BaseMenu.Separator className="my-1 h-px bg-divider" />
                                <BaseMenu.Item
                                    className={cn(menuItem, "text-danger-ink")}
                                    disabled={!writable}
                                    onClick={() => setDiscardOpen(true)}
                                >
                                    <Undo aria-hidden="true" className="size-4" />
                                    {t("discard")}
                                </BaseMenu.Item>
                                <BaseMenu.Item className={menuItem} onClick={() => void exit()} data-testid="composer-exit">
                                    <LogOut aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                                    {t("exit")}
                                </BaseMenu.Item>
                            </BaseMenu.Popup>
                        </BaseMenu.Positioner>
                    </BaseMenu.Portal>
                </BaseMenu.Root>
                <Button
                    size="sm"
                    loading={publishing}
                    disabled={!writable || !canPublish}
                    iconStart={<Rocket aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
                    onClick={() => ui.setPublishOpen(true)}
                    data-testid="composer-publish"
                    data-tour="publish"
                    className="px-3"
                >
                    {publishing ? t("publishing") : t("publish")}
                </Button>
            </div>
            <DiscardDialog open={discardOpen} onOpenChange={setDiscardOpen} />
        </header>
    );
}

function DiscardDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations("composer.editor.discard");
    const store = useEditorStore();
    const [busy, setBusy] = useState(false);
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("title")}
            size="sm"
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="danger"
                        loading={busy}
                        onClick={async () => {
                            setBusy(true);
                            await store.discard();
                            setBusy(false);
                            onOpenChange(false);
                        }}
                    >
                        {t("confirm")}
                    </Button>
                </div>
            }
        >
            <p className="p-4 text-body leading-7">{t("body")}</p>
        </Dialog>
    );
}
