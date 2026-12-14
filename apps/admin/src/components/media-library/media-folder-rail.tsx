"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type DragEvent, type KeyboardEvent, type ReactNode, useState } from "react";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Input } from "#/components/ui/input";
import { Skeleton } from "#/components/ui/skeleton";
import { SortableHandle, type SortableHandleProps, SortableItem, SortableList } from "#/components/ui/sortable-list";
import { toast } from "#/components/ui/toast";
import {
    BadgeCheck,
    FileText,
    Folder,
    FolderPlus,
    FolderTree,
    ImageIcon,
    ImageOff,
    Inbox,
    Layers,
    LayoutGrid,
    type LucideIcon,
    MoreHorizontal,
    Newspaper,
    Package,
    Palette,
    Pencil,
    Trash2,
} from "#/icons";
import { formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";
import { cn } from "#/lib/utils";

import {
    buildFolderTree,
    type FolderNode,
    MEDIA_DRAG_TYPE,
    MEDIA_GROUPS,
    type MediaFolder,
    type MediaGroup,
    type MediaOverview,
    type MediaScope,
    parseDragIds,
    sameScope,
} from "./library-model";
import { useCreateMediaFolder, useDeleteMediaFolder, useReorderMediaFolders, useUpdateMediaFolder } from "./queries";

export const GROUP_ICONS: Record<MediaGroup, LucideIcon> = {
    products: Package,
    banners: ImageIcon,
    design: Palette,
    pages: FileText,
    posts: Newspaper,
    categories: FolderTree,
    brands: BadgeCheck,
    collections: Layers,
    unused: ImageOff,
};

interface MediaFolderRailProps {
    overview: MediaOverview | undefined;
    scope: MediaScope;
    onScopeChange: (scope: MediaScope) => void;
    /** Files dropped on a folder row (`null` = «بدون پوشه»). Left out, rows take no drops (the picker). */
    onDropFiles?: (ids: number[], folder: MediaFolder | null) => void;
    /**
     * `false` (the picker) shows the same rail read-only: no new-folder button, no row menu (add a
     * subfolder, rename, delete) and no drag to reorder. Choosing where to look is all it does there.
     */
    editable?: boolean;
    className?: string;
}

/**
 * The library's folder rail, at the inline start of the grid card (`md` and up; phones get
 * {@link MediaScopeSelect}). Three blocks:
 *
 * - **Library:** «همهٔ رسانه‌ها» and «بدون پوشه», with exact counts from `GET media/overview`.
 * - **Folders:** the owner's own folders, two levels deep. Drag a folder by its grip to reorder its
 *   level (settle-then-persist); drag tiles from the grid onto a folder to file them; the row menu
 *   adds a subfolder, renames or deletes (files go to «بدون پوشه», never deleted).
 * - **Smart groups:** where files are used (products, categories, brands, collections, banners, design, pages, unused).
 *   Filters, not folders: selecting one never moves a file.
 */
export function MediaFolderRail({
    overview,
    scope,
    onScopeChange,
    onDropFiles,
    editable = true,
    className,
}: MediaFolderRailProps) {
    const t = useTranslations("Media.library");
    const locale = useLocale() as Locale;
    const [creating, setCreating] = useState<{ parentId: number | null } | null>(null);
    const [renaming, setRenaming] = useState<number | null>(null);
    const [deleting, setDeleting] = useState<MediaFolder | null>(null);
    const create = useCreateMediaFolder();
    const update = useUpdateMediaFolder();
    const remove = useDeleteMediaFolder();

    const tree = overview === undefined ? [] : buildFolderTree(overview.folders);
    const failed = (error: unknown) =>
        toast.add({ title: proxyErrorMessage(error) ?? t("saveFailed"), timeout: 4000, data: { tone: "error" } });

    const submitCreate = (name: string, parentId: number | null) => {
        setCreating(null);
        if (name.trim().length === 0) return;
        create.mutate(
            { name: name.trim(), parentId },
            {
                onSuccess: (folder) => onScopeChange({ kind: "folder", id: folder.id }),
                onError: failed,
            },
        );
    };
    const submitRename = (folder: MediaFolder, name: string) => {
        setRenaming(null);
        if (name.trim().length === 0 || name.trim() === folder.name) return;
        update.mutate({ id: folder.id, name: name.trim() }, { onError: failed });
    };

    const rowProps = (folder: MediaFolder, depth: 0 | 1, handle: SortableHandleProps | null): FolderRowProps => ({
        folder,
        depth,
        handle,
        active: sameScope(scope, { kind: "folder", id: folder.id }),
        renaming: renaming === folder.id,
        locale,
        onSelect: () => onScopeChange({ kind: "folder", id: folder.id }),
        onDropFiles: onDropFiles === undefined ? undefined : (ids) => onDropFiles(ids, folder),
        onRename: () => setRenaming(folder.id),
        onSubmitRename: (name) => submitRename(folder, name),
        onCancelRename: () => setRenaming(null),
        onAddChild: depth === 0 ? () => setCreating({ parentId: folder.id }) : undefined,
        onDelete: () => setDeleting(folder),
    });

    return (
        <nav aria-label={t("railLabel")} className={cn("flex min-h-0 flex-col gap-4 text-ui", className)}>
            <RailSection>
                <ScopeRow
                    icon={LayoutGrid}
                    label={t("all")}
                    count={overview?.total}
                    locale={locale}
                    active={scope.kind === "all"}
                    onSelect={() => onScopeChange({ kind: "all" })}
                />
                <ScopeRow
                    icon={Inbox}
                    label={t("unfiled")}
                    count={overview?.unfiled}
                    locale={locale}
                    active={scope.kind === "unfiled"}
                    onSelect={() => onScopeChange({ kind: "unfiled" })}
                    onDropFiles={onDropFiles === undefined ? undefined : (ids) => onDropFiles(ids, null)}
                />
            </RailSection>

            <RailSection title={t("groups")} hint={t("groupsHint")}>
                {MEDIA_GROUPS.map((group) => (
                    <ScopeRow
                        key={group}
                        icon={GROUP_ICONS[group]}
                        label={t(`group.${group}`)}
                        count={overview?.groups[group]}
                        locale={locale}
                        active={sameScope(scope, { kind: "group", group })}
                        onSelect={() => onScopeChange({ kind: "group", group })}
                    />
                ))}
            </RailSection>

            {editable || overview === undefined || overview.folders.length > 0 ? (
                <RailSection
                    title={t("folders")}
                    action={
                        editable ? (
                            <IconButton
                                type="button"
                                variant="ghost"
                                size="xs"
                                aria-label={t("newFolder")}
                                onClick={() => setCreating({ parentId: null })}
                            >
                                <FolderPlus aria-hidden="true" />
                            </IconButton>
                        ) : undefined
                    }
                >
                    {overview === undefined ? (
                        <div className="flex flex-col gap-1" aria-busy="true">
                            <Skeleton className="h-8 rounded-md" />
                            <Skeleton className="h-8 rounded-md" />
                        </div>
                    ) : (
                        <FolderLevel
                            id="media-folders-root"
                            editable={editable}
                            parentId={null}
                            folders={tree.map((node) => node.folder)}
                            render={(folder, handle) => {
                                const node = tree.find((entry) => entry.folder.id === folder.id) as FolderNode;
                                return (
                                    <>
                                        <FolderRow {...rowProps(folder, 0, handle)} />
                                        {node.children.length > 0 || creating?.parentId === folder.id ? (
                                            <div className="ms-5 border-border-subtle border-s ps-1">
                                                <FolderLevel
                                                    id={`media-folders-${folder.id}`}
                                                    editable={editable}
                                                    parentId={folder.id}
                                                    folders={node.children}
                                                    render={(child, handle) => <FolderRow {...rowProps(child, 1, handle)} />}
                                                />
                                                {creating?.parentId === folder.id ? (
                                                    <NameInput
                                                        label={t("folderName")}
                                                        onSubmit={(name) => submitCreate(name, folder.id)}
                                                        onCancel={() => setCreating(null)}
                                                    />
                                                ) : null}
                                            </div>
                                        ) : null}
                                    </>
                                );
                            }}
                        />
                    )}
                    {creating !== null && creating.parentId === null ? (
                        <NameInput
                            label={t("folderName")}
                            onSubmit={(name) => submitCreate(name, null)}
                            onCancel={() => setCreating(null)}
                        />
                    ) : null}
                    {overview !== undefined && overview.folders.length === 0 && creating === null ? (
                        <p className="px-2 text-meta text-muted-foreground">{t("noFolders")}</p>
                    ) : null}
                </RailSection>
            ) : null}

            <OverlayTarget target={deleting} identity={(folder) => folder.id}>
                {(target, { open }) => (
                    <AlertDialog open={open} onOpenChange={(next) => (next ? undefined : setDeleting(null))}>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>{t("deleteTitle", { name: target.name })}</AlertDialogTitle>
                                <AlertDialogDescription>
                                    {t("deleteDescription", { count: formatNumber(folderFileCount(target, overview), locale) })}
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <Button type="button" variant="ghost" onClick={() => setDeleting(null)}>
                                    {t("cancel")}
                                </Button>
                                <Button
                                    type="button"
                                    variant="destructive"
                                    isLoading={remove.isPending}
                                    onClick={() =>
                                        remove.mutate(
                                            { id: target.id },
                                            {
                                                onSuccess: () => {
                                                    setDeleting(null);
                                                    toast.add({ title: t("deleted"), timeout: 2500, data: { tone: "success" } });
                                                    if (
                                                        sameScope(scope, { kind: "folder", id: target.id }) ||
                                                        isChildScope(scope, target, overview)
                                                    ) {
                                                        onScopeChange({ kind: "unfiled" });
                                                    }
                                                },
                                                onError: failed,
                                            },
                                        )
                                    }
                                >
                                    <Trash2 aria-hidden="true" />
                                    {t("deleteConfirm")}
                                </Button>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                )}
            </OverlayTarget>
        </nav>
    );
}

/** Files a folder delete unfiles: its own and its subfolders'. */
function folderFileCount(folder: MediaFolder, overview: MediaOverview | undefined): number {
    if (overview === undefined) return 0;
    return overview.folders
        .filter((entry) => entry.id === folder.id || entry.parentId === folder.id)
        .reduce((sum, entry) => sum + entry.mediaCount, 0);
}

function isChildScope(scope: MediaScope, parent: MediaFolder, overview: MediaOverview | undefined): boolean {
    if (scope.kind !== "folder" || overview === undefined) return false;
    return overview.folders.some((folder) => folder.id === scope.id && folder.parentId === parent.id);
}

function RailSection({
    title,
    hint,
    action,
    children,
}: {
    title?: string;
    hint?: string;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="flex flex-col gap-0.5">
            {title !== undefined ? (
                <div className="flex h-7 items-center gap-2 px-2">
                    <h3 className="flex-1 font-medium text-meta text-muted-foreground" title={hint}>
                        {title}
                    </h3>
                    {action}
                </div>
            ) : null}
            {children}
        </section>
    );
}

/** Accepts tiles dragged from the grid: highlight while over, file them on drop. */
function useFileDrop(onDropFiles: ((ids: number[]) => void) | undefined) {
    const [over, setOver] = useState(false);
    if (onDropFiles === undefined) return { over: false, handlers: {} };
    const accepts = (event: DragEvent) => Array.from(event.dataTransfer.types).includes(MEDIA_DRAG_TYPE);
    return {
        over,
        handlers: {
            onDragOver: (event: DragEvent) => {
                if (!accepts(event)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (!over) setOver(true);
            },
            onDragLeave: () => setOver(false),
            onDrop: (event: DragEvent) => {
                if (!accepts(event)) return;
                event.preventDefault();
                setOver(false);
                const ids = parseDragIds(event.dataTransfer.getData(MEDIA_DRAG_TYPE));
                if (ids.length > 0) onDropFiles(ids);
            },
        },
    };
}

const ROW_CLASS =
    "flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-start outline-none transition-colors duration-150 hover:bg-accent hover:duration-0 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none";

interface ScopeRowProps {
    icon: LucideIcon;
    label: string;
    count: number | undefined;
    locale: Locale;
    active: boolean;
    onSelect: () => void;
    onDropFiles?: (ids: number[]) => void;
}

function ScopeRow({ icon: Icon, label, count, locale, active, onSelect, onDropFiles }: ScopeRowProps) {
    const drop = useFileDrop(onDropFiles);
    return (
        <button
            type="button"
            onClick={onSelect}
            aria-current={active ? "true" : undefined}
            className={cn(
                ROW_CLASS,
                active && "bg-selected font-medium hover:bg-selected",
                drop.over && "bg-drop-target outline-2 outline-drag-indicator outline-dashed",
            )}
            {...drop.handlers}
        >
            <Icon className={cn("size-4 shrink-0", active ? "text-foreground" : "text-muted-foreground")} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <RailCount value={count} locale={locale} />
        </button>
    );
}

/** The count slot is always rendered (a muted dash until known), so rows never shift. */
function RailCount({ value, locale }: { value: number | undefined; locale: Locale }) {
    return (
        <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
            {value === undefined ? "–" : formatNumber(value, locale)}
        </span>
    );
}

interface FolderLevelProps {
    id: string;
    parentId: number | null;
    folders: MediaFolder[];
    /** Read-only levels pass no drag handle (`null`). */
    editable: boolean;
    render: (folder: MediaFolder, handle: SortableHandleProps | null) => ReactNode;
}

/** One level of folders, reordered by drag (settle-then-persist through `POST media/folders/reorder`). */
function FolderLevel({ id, parentId, folders, editable, render }: FolderLevelProps) {
    const reorder = useReorderMediaFolders();
    const order = useSortableOrder({
        items: folders,
        getId: (folder) => folder.id,
        persist: (ids) => reorder.mutateAsync({ parentId, ids }),
    });
    if (folders.length === 0) return null;
    if (!editable) {
        return (
            <ul className="flex flex-col gap-0.5">
                {folders.map((folder) => (
                    <li key={folder.id} className="flex flex-col">
                        {render(folder, null)}
                    </li>
                ))}
            </ul>
        );
    }
    return (
        <SortableList
            id={id}
            items={order.ordered}
            getId={(folder) => folder.id}
            getLabel={(folder) => folder.name}
            onReorder={(ids) => order.reorder(ids as number[])}
            renderOverlay={(folder) => (
                <div className="flex h-8 items-center gap-2 rounded-md border border-border bg-card px-2 text-ui">
                    <Folder className="size-4 text-muted-foreground" aria-hidden="true" />
                    {folder.name}
                </div>
            )}
        >
            <ul className="flex flex-col gap-0.5">
                {order.ordered.map((folder) => (
                    <SortableItem key={folder.id} id={folder.id} className="flex flex-col">
                        {(handle) => render(folder, handle)}
                    </SortableItem>
                ))}
            </ul>
        </SortableList>
    );
}

interface FolderRowProps {
    folder: MediaFolder;
    depth: 0 | 1;
    /** The drag grip for reordering (it takes the folder icon's place while the row is hovered or focused); `null` in a read-only rail. */
    handle: SortableHandleProps | null;
    active: boolean;
    renaming: boolean;
    locale: Locale;
    onSelect: () => void;
    onDropFiles?: (ids: number[]) => void;
    onRename: () => void;
    onSubmitRename: (name: string) => void;
    onCancelRename: () => void;
    onAddChild?: () => void;
    onDelete: () => void;
}

function FolderRow({
    folder,
    handle,
    active,
    renaming,
    locale,
    onSelect,
    onDropFiles,
    onRename,
    onSubmitRename,
    onCancelRename,
    onAddChild,
    onDelete,
}: FolderRowProps) {
    const t = useTranslations("Media.library");
    const drop = useFileDrop(onDropFiles);
    if (renaming) {
        return <NameInput label={t("folderName")} initial={folder.name} onSubmit={onSubmitRename} onCancel={onCancelRename} />;
    }
    if (handle === null) {
        /** Read-only (the picker): the row only chooses where to look. */
        return (
            <button
                type="button"
                onClick={onSelect}
                data-folder-id={folder.id}
                aria-current={active ? "true" : undefined}
                className={cn(ROW_CLASS, active && "bg-selected font-medium hover:bg-selected")}
                title={folder.name}
            >
                <Folder
                    className={cn("size-4 shrink-0", active ? "text-foreground" : "text-muted-foreground")}
                    aria-hidden="true"
                />
                <bdi className="min-w-0 flex-1 truncate">{folder.name}</bdi>
                <RailCount value={folder.mediaCount} locale={locale} />
            </button>
        );
    }
    return (
        <div className="group/row relative flex items-center">
            <SortableHandle
                {...handle}
                className="absolute start-1 z-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
            />
            <button
                type="button"
                onClick={onSelect}
                aria-current={active ? "true" : undefined}
                className={cn(
                    ROW_CLASS,
                    "pe-8",
                    active && "bg-selected font-medium hover:bg-selected",
                    drop.over && "bg-drop-target outline-2 outline-drag-indicator outline-dashed",
                )}
                title={folder.name}
                {...drop.handlers}
            >
                <Folder
                    className={cn(
                        "size-4 shrink-0 group-focus-within/row:opacity-0 group-hover/row:opacity-0",
                        active ? "text-foreground" : "text-muted-foreground",
                    )}
                    aria-hidden="true"
                />
                <bdi className="min-w-0 flex-1 truncate">{folder.name}</bdi>
                <span className="group-focus-within/row:invisible group-hover/row:invisible">
                    <RailCount value={folder.mediaCount} locale={locale} />
                </span>
            </button>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={(props) => (
                        <IconButton
                            {...props}
                            type="button"
                            variant="ghost"
                            size="xs"
                            tooltip={false}
                            aria-label={t("folderMenu", { name: folder.name })}
                            className="absolute end-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 data-[popup-open]:opacity-100"
                        >
                            <MoreHorizontal aria-hidden="true" />
                        </IconButton>
                    )}
                />
                <DropdownMenuContent align="end">
                    {onAddChild !== undefined ? (
                        <DropdownMenuItem onClick={onAddChild}>
                            <FolderPlus aria-hidden="true" />
                            {t("newSubfolder")}
                        </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem onClick={onRename}>
                        <Pencil aria-hidden="true" />
                        {t("rename")}
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="danger" onClick={onDelete}>
                        <Trash2 aria-hidden="true" />
                        {t("deleteFolder")}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}

/** Inline name field for a new or renamed folder: Enter saves, Esc or blurring empty cancels. */
function NameInput({
    label,
    initial = "",
    onSubmit,
    onCancel,
}: {
    label: string;
    initial?: string;
    onSubmit: (name: string) => void;
    onCancel: () => void;
}) {
    const [value, setValue] = useState(initial);
    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter") {
            event.preventDefault();
            onSubmit(value);
        }
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
        }
    };
    return (
        <div className="flex h-8 items-center gap-2 px-1">
            <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Input
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- the field appears because the owner just asked to name a folder
                autoFocus
                dir="auto"
                aria-label={label}
                placeholder={label}
                maxLength={80}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                onKeyDown={onKeyDown}
                onBlur={() => (value.trim().length > 0 && value.trim() !== initial ? onSubmit(value) : onCancel())}
                className="h-7"
            />
        </div>
    );
}
