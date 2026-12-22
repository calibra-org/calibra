"use client";

import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { SHOP_IS_MULTILINGUAL, SHOP_LOCALES } from "@raayti/composer/locales";
import { manifestFor } from "@raayti/composer/registry";
import {
    CircleHelp,
    ExternalLink,
    History,
    Keyboard,
    Languages,
    ListTree,
    LogOut,
    MoreHorizontal,
    Rocket,
    Undo,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { routes } from "#/lib/routes";

import { Announcer } from "./a11y/announcer";
import { Blocked, BLOCKED, useReadOnlyReason } from "./a11y/blocked";
import { useLabel } from "./a11y/labels";
import { Canvas } from "./canvas/canvas";
import { DeviceToggle } from "./device/device-toggle";
import { registerGenericFields } from "./fields";
import { CanvasImageDrop } from "./fields/slides";
import { GalleryPanel, GallerySheet } from "./gallery/gallery";
import { HintsProvider } from "./hints-ui/use-hints";
import { HistoryButtons } from "./history-ui/history-buttons";
import { EditorI18nProvider, useContentLocale, useOpenTranslations } from "./i18n/context";
import { TranslationsView } from "./i18n/translations-view";
import { LockBanner, LockLostDialog, Notices } from "./lock-ui/lock-ui";
import { OutlinePanel, OutlineSheet } from "./outline/outline";
import { PageGoneDialog } from "./pages-ui/page-gone";
import { PageSwitcher } from "./pages-ui/page-switcher";
import { EditorUiProvider, useEditorUi } from "./panels/editor-ui";
import { SettingsDrill, SettingsSheet } from "./panels/settings-panel";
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
import { initialTarget } from "./state/page-target";
import { createEditorStore, type DraftPayload, type EditorStore } from "./state/store";
import { useEditorTab } from "./tab";
import { DeleteDialog } from "./toolbar/delete-dialog";
import { Tour, useFirstRunTour } from "./tour/tour";
import { Button, cn, Dialog, FOCUS_RING, iconButtonClasses, Spinner, ToastProvider, Tooltip } from "./ui";
import { VersionPreview } from "./versions-ui/version-preview";
import { VersionsSheet } from "./versions-ui/versions-sheet";

/** The canvas frame marker every frame URL carries (the proxy marks the render for the editor). */
const FRAME = { _cmp: "frame" } as const;

export { EDITOR_SENTINEL };

registerGenericFields();

/**
 * The Composer editor shell (lazy: loaded only by `/__editor` through `mounts/shell-mount.tsx`, so
 * shoppers never download it). Top bar (page, autosave, device, undo / redo, versions, panels,
 * publish), the sidebar at the inline start (outline, or drilled in: the "add a section" gallery, a
 * section's settings, a top-bar panel), the canvas (the real page in a same-origin iframe with the
 * shell's chrome drawn over it), and the overlays (publish, versions, lock, tour, shortcuts; on a
 * phone-sized editor the gallery and settings are bottom sheets). Everything edits through one store.
 */
export interface ShellProps {
    page: string;
    /** The editor interface language (the admin's); the preview's content language starts the same. */
    locale: string;
    shopName: string;
    /** The signed-in editor (the lock tells "you, elsewhere" from someone else). */
    userId?: number | null;
}

function newTabId(): string {
    return globalThis.crypto.randomUUID();
}

export default function EditorShell(props: ShellProps) {
    const [store, setStore] = useState<EditorStore | null>(null);
    const [failed, setFailed] = useState(false);
    /** Bumped by "try again" after a failed load. */
    const [attempt, setAttempt] = useState(0);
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
            setFailed(false);
            const target = initialTarget(props.page);
            created = createEditorStore({
                manifest,
                draft: res.data,
                page: target.kind === "fixed" ? target.key : "home",
                api,
                frame: new FrameBridge(),
                userId: props.userId ?? null,
            });
            /** A content page (`page:<id>`) opens before the first render; if it cannot, the home page does. */
            if (target.kind === "page") await created.openTarget(target);
            if (!active) return;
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
    }, [props.locale, props.page, props.userId, attempt]);

    const direction = props.locale === "en" ? "ltr" : "rtl";
    let body: ReactNode;
    if (failed) {
        body = (
            <div data-editor={EDITOR_SENTINEL} className="grid min-h-dvh place-items-center p-4 text-body text-muted-foreground">
                <div
                    role="alert"
                    className="flex max-w-sm flex-col items-center gap-4 text-center"
                    data-testid="composer-load-failed"
                >
                    <p>{t("loadFailed")}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                        <Button
                            onClick={() => {
                                setFailed(false);
                                setAttempt((n) => n + 1);
                            }}
                        >
                            {t("retry")}
                        </Button>
                        <Button variant="secondary" onClick={() => window.close()}>
                            {t("backToAdmin")}
                        </Button>
                    </div>
                </div>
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
                    <EditorI18nProvider>
                        <HintsProvider>
                            <Layout {...props} />
                        </HintsProvider>
                    </EditorI18nProvider>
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
    const pageId = useEditor((s) => s.pageTarget?.id ?? null);
    const selection = useEditor((s) => s.selection);
    const [samples, setSamples] = useState<Samples | null>(null);
    /** One content language for the canvas and every field (see `i18n/context.tsx`). */
    const { locale: contentLocale, setLocale: setContentLocale } = useContentLocale();
    const onFrameKeyDown = useShortcuts();
    useEditorTab(contentLocale);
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
        /** A content page by id: renames and draft status never matter, and the proxy lets it through in the frame. */
        if (pageId !== null) return `${prefix}${routes.page.generate({ id: pageId }, FRAME)}`;
        if (page === "product" && samples?.product)
            return `${prefix}${routes.product.generate({ slug: samples.product.slug }, FRAME)}`;
        if (page === "listing" && samples?.category)
            return `${prefix}${routes.category.generate({ slug: samples.category.slug }, FRAME)}`;
        if (page === "login") return `${prefix}${routes.login.generate(undefined, FRAME)}`;
        return `${prefix}${routes.home.generate(undefined, FRAME)}`;
    }, [page, pageId, samples, contentLocale]);

    return (
        <div data-editor={EDITOR_SENTINEL} className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
            <SkipLink />
            <ThemeLiveSync />
            <TopBar shopName={shopName} contentLocale={contentLocale} onContentLocale={setContentLocale} />
            <LockBanner />
            <Notices />
            <div className="flex min-h-0 flex-1">
                <Sidebar />
                <main id="composer-canvas-region" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
                    {ui.previewVersion ? (
                        <VersionPreview src={src} />
                    ) : (
                        <Canvas src={src} onFrameKeyDown={onFrameKeyDown} contentLocale={contentLocale} />
                    )}
                </main>
            </div>
            <SettingsSheet />
            <NarrowPanel />
            <CanvasImageDrop />
            <OutlineSheet />
            <GallerySheet />
            <PublishDialog />
            <VersionsSheet />
            <LockLostDialog />
            <ShortcutsDialog />
            <DeleteDialog />
            <PageGoneDialog />
            <TranslationsView />
            <Tour />
        </div>
    );
}

/** "Skip to the preview": the first tab stop, visible only when focused (past the top bar and the outline). */
function SkipLink() {
    const t = useTranslations("composer.editor.topbar");
    return (
        <a
            href="#composer-canvas-region"
            onClick={(event) => {
                event.preventDefault();
                document.getElementById("composer-canvas-region")?.focus();
            }}
            className={cn(
                "fixed start-2 top-2 z-toast -translate-y-16 rounded-control bg-foreground px-3 py-2 text-body-sm font-bold text-background shadow-popover transition-transform focus:translate-y-0",
                FOCUS_RING,
            )}
            data-testid="composer-skip-link"
        >
            {t("skipToCanvas")}
        </a>
    );
}

/**
 * The editor's single sidebar (wide editor), at the inline start: the outline, or, drilled in, the
 * "add a section" gallery or a section's settings (back arrow → outline) or the open top-bar panel
 * (theme, …; its close button → outline). One fixed width whatever it shows, so the canvas never
 * jumps or rescales when settings or the gallery open or close.
 */
function Sidebar() {
    const t = useTranslations("composer.editor");
    const ui = useEditorUi();
    const wide = useMediaQuery("(min-width: 48rem)");
    const Panel = registeredPanels().find((definition) => definition.key === ui.panel)?.Component ?? null;
    if (!wide) return null;
    let content: ReactNode;
    if (ui.gallery.isOpen) content = <GalleryPanel key="gallery" />;
    else if (ui.settings) content = <SettingsDrill key="settings" target={ui.settings} />;
    else if (Panel)
        content = (
            <div key={`panel-${ui.panel}`} className="cmp-dock flex min-h-0 flex-1 flex-col">
                <Panel onClose={ui.closePanel} />
            </div>
        );
    else content = <OutlinePanel key="outline" />;
    return (
        <aside
            aria-label={t("outline.title")}
            className="flex w-72 shrink-0 flex-col overflow-hidden border-e border-border bg-surface lg:w-[22rem]"
            data-testid="composer-sidebar"
        >
            {content}
        </aside>
    );
}

/** A top-bar panel on a phone-sized editor: a full-height overlay over a scrim (tap outside to close). */
function NarrowPanel() {
    const ui = useEditorUi();
    const wide = useMediaQuery("(min-width: 48rem)");
    const Panel = registeredPanels().find((definition) => definition.key === ui.panel)?.Component ?? null;
    if (wide || !Panel) return null;
    return (
        <>
            <div aria-hidden="true" className="fixed inset-0 z-overlay bg-scrim motion-backdrop" onClick={ui.closePanel} />
            <aside className="cmp-dock fixed inset-y-0 end-0 z-overlay flex w-full max-w-sm flex-col bg-surface shadow-popover">
                <Panel onClose={ui.closePanel} />
            </aside>
        </>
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
    const readOnly = useReadOnlyReason();
    const publishing = useEditor((s) => s.publishing);
    const onPage = useEditor((s) => s.pageTarget !== null);
    /** A content page can always be published (it may be hidden, or ship the design's pending changes). */
    const canPublish = useEditor(
        (s) => s.hasUnpublished || s.designHasUnpublished || s.saveState !== "saved" || s.pageTarget !== null,
    );
    const canDiscard = useEditor((s) => s.hasUnpublished || s.saveState !== "saved");
    const publishBlocked = readOnly ?? (canPublish ? null : t("nothingToPublish"));
    const discardBlocked = readOnly ?? (canDiscard ? null : t("nothingToDiscard"));
    const [discardOpen, setDiscardOpen] = useState(false);
    const openTranslations = useOpenTranslations();
    const panels = registeredPanels();

    const exit = async () => {
        await store.flush();
        store.dispose();
        await store.api.request("DELETE", "session");
        window.location.assign("/");
    };

    const menuItem =
        "flex h-10 w-full cursor-default items-center gap-3 rounded-control px-3 text-body text-foreground outline-none select-none data-highlighted:bg-muted data-disabled:cursor-not-allowed data-disabled:text-muted-foreground/60 data-disabled:data-highlighted:bg-transparent";

    return (
        <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-border bg-surface px-2 sm:gap-2 sm:px-3">
            <button
                type="button"
                aria-label={t("outline")}
                onClick={() => ui.setOutlineOpen(true)}
                data-tour="outline-button"
                className={iconButtonClasses({ size: "sm", className: "md:hidden" })}
            >
                <ListTree aria-hidden="true" className="size-4" />
            </button>
            <span className="hidden max-w-40 truncate text-body font-bold lg:inline">{shopName}</span>
            <span aria-hidden="true" className="hidden h-6 w-px bg-divider lg:inline" />
            <div className="w-28 shrink sm:w-44 lg:w-52">
                <PageSwitcher
                    /** The sidebar goes to the opened page's own sections and settings. */
                    onSwitch={() => {
                        ui.closeSettings();
                        ui.closePanel();
                    }}
                />
            </div>
            <div className="hidden min-w-0 sm:block">
                <SaveStatus />
            </div>
            <div className="ms-auto flex min-w-0 items-center gap-0.5 sm:gap-1.5">
                <DeviceToggle />
                {SHOP_IS_MULTILINGUAL ? (
                    <fieldset className="hidden items-center rounded-control bg-muted p-0.5 lg:flex">
                        <legend className="sr-only">{t("contentLocale")}</legend>
                        {SHOP_LOCALES.map((locale) => (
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
                ) : null}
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
                                {SHOP_IS_MULTILINGUAL ? (
                                    <>
                                        {SHOP_LOCALES.map((locale) => (
                                            <BaseMenu.Item
                                                key={locale}
                                                className={cn(menuItem, "lg:hidden", contentLocale === locale && "font-bold")}
                                                onClick={() => onContentLocale(locale)}
                                                aria-checked={contentLocale === locale}
                                            >
                                                <span aria-hidden="true" className="w-4 text-center text-caption font-bold">
                                                    {locale === "fa" ? "فا" : "EN"}
                                                </span>
                                                {t(locale === "fa" ? "previewFa" : "previewEn")}
                                            </BaseMenu.Item>
                                        ))}
                                        <BaseMenu.Separator className="my-1 h-px bg-divider lg:hidden" />
                                    </>
                                ) : null}
                                {SHOP_IS_MULTILINGUAL ? (
                                    <BaseMenu.Item
                                        className={menuItem}
                                        onClick={() => openTranslations({ sectionId: null })}
                                        data-testid="composer-translations-page"
                                    >
                                        <Languages aria-hidden="true" className="size-4" />
                                        {t("translations")}
                                    </BaseMenu.Item>
                                ) : null}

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
                                <Blocked reason={discardBlocked} side="inline-start">
                                    <BaseMenu.Item
                                        className={cn(menuItem, "text-danger-ink")}
                                        disabled={discardBlocked !== null}
                                        data-testid="composer-discard"
                                        onClick={() => setDiscardOpen(true)}
                                    >
                                        <Undo aria-hidden="true" className="size-4" />
                                        {t("discard")}
                                    </BaseMenu.Item>
                                </Blocked>
                                <BaseMenu.Item className={menuItem} onClick={() => void exit()} data-testid="composer-exit">
                                    <LogOut aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                                    {t("exit")}
                                </BaseMenu.Item>
                            </BaseMenu.Popup>
                        </BaseMenu.Positioner>
                    </BaseMenu.Portal>
                </BaseMenu.Root>
                <Blocked reason={publishing ? null : publishBlocked}>
                    <Button
                        size="sm"
                        loading={publishing}
                        aria-disabled={publishBlocked !== null || undefined}
                        iconStart={<Rocket aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
                        onClick={() => publishBlocked === null && ui.setPublishOpen(true)}
                        data-testid="composer-publish"
                        data-tour="publish"
                        aria-label={publishing ? t("publishing") : onPage ? t("publishPage") : t("publish")}
                        className={cn("shrink-0 px-3 max-sm:px-2.5", BLOCKED, "aria-disabled:hover:bg-accent")}
                    >
                        <span className="max-sm:sr-only">
                            {publishing ? t("publishing") : onPage ? t("publishPage") : t("publish")}
                        </span>
                    </Button>
                </Blocked>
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
            <p className="text-body leading-7">{t("body")}</p>
        </Dialog>
    );
}
