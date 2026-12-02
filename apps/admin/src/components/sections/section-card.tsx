"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, GripVertical } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { IconButton } from "#/components/ui/button";
import { cn } from "#/lib/utils";

interface SectionCardProps {
    sectionId: string;
    title: ReactNode;
    badge?: ReactNode;
    actions?: ReactNode;
    isCollapsible?: boolean;
    isDraggable?: boolean;
    isOpen: boolean;
    onOpenChange: (next: boolean) => void;
    collapseLabel: string;
    expandLabel: string;
    grabLabel: string;
    /** When true, this card is the drag source — render a muted placeholder while the `DragOverlay` shows the real preview. */
    isSourcePlaceholder?: boolean;
    children: ReactNode;
}

/**
 * One card inside a {@link DraggableSectionGrid}. Tight 44px header with a hover-revealed grip
 * handle (muted by default, brighter on hover/focus); body collapses to zero height when
 * `isOpen` is false. The grip is the ONLY drag-bound area — clicking the header background does
 * not initiate a drag, so the chevron and header actions stay unambiguous.
 *
 * The outer card is a plain `<div>` rather than shadcn's `<Card>` because `<Card>` is not a
 * `forwardRef` component and silently drops `ref` + `style`. dnd-kit needs both to apply the
 * translate transform during a drag — without them, drag-to-reorder feels broken.
 */
export function SectionCard({
    sectionId,
    title,
    badge,
    actions,
    isCollapsible = true,
    isDraggable = true,
    isOpen,
    onOpenChange,
    collapseLabel,
    expandLabel,
    grabLabel,
    isSourcePlaceholder = false,
    children,
}: SectionCardProps) {
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
        id: sectionId,
        disabled: !isDraggable,
    });
    const bodyId = useId();
    /**
     * When THIS card is the drag source, fade the whole card and hide its body. The real
     * preview is rendered inside the {@link DragOverlay}; this faded version stays in the layout
     * so the sortable has a stable slot to swap against. We keep the header mounted so dnd-kit's
     * `setActivatorNodeRef` doesn't lose its DOM binding mid-drag.
     */
    const renderAsPlaceholder = isSourcePlaceholder || isDragging;
    /**
     * The body mounts on first open and then stays mounted: collapsing, and turning into the drag
     * placeholder, only hide it. Unmounting threw away heavy subtrees (the variations table, the
     * Tiptap editor) that the next expand or drop rebuilt in one synchronous commit inside the
     * click / pointer handler — a 250–450 ms long task on the product editor. A body that starts
     * collapsed still waits for its first expand before it mounts.
     */
    const [hasOpened, setHasOpened] = useState(isOpen);
    if (isOpen && !hasOpened) setHasOpened(true);
    const isBodyVisible = isOpen && !renderAsPlaceholder;

    return (
        <div
            ref={setNodeRef}
            data-section-id={sectionId}
            data-dragging={isDragging || undefined}
            style={{
                transform: CSS.Transform.toString(transform),
                transition,
            }}
            className={cn(
                "group/section rounded-lg border border-border bg-card shadow-xs text-card-foreground",
                renderAsPlaceholder && "border-border border-dashed bg-inset opacity-50",
            )}
        >
            <header
                className={cn(
                    "flex h-11 items-center gap-1.5 ps-2 pe-2",
                    isOpen && !renderAsPlaceholder && "border-border-subtle border-b",
                )}
            >
                {isDraggable && (
                    <button
                        type="button"
                        ref={setActivatorNodeRef}
                        {...attributes}
                        {...listeners}
                        className={cn(
                            "grid size-6 shrink-0 cursor-grab place-items-center rounded-md text-faint",
                            /** Quiet by default (spec §6.5): the grip shows on card hover or keyboard focus; touch keeps it. */
                            "opacity-0 transition-[opacity,color] duration-150 pointer-coarse:opacity-100",
                            "group-hover/section:opacity-100 focus-visible:opacity-100",
                            "hover:bg-accent hover:text-foreground active:cursor-grabbing",
                            "outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring",
                        )}
                        aria-label={grabLabel}
                    >
                        <GripVertical className="size-3.5" aria-hidden="true" />
                    </button>
                )}
                <div className={cn("flex min-w-0 flex-1 items-center gap-2", !isDraggable && "ps-2")}>
                    <h3 className="truncate font-semibold text-body text-foreground">{title}</h3>
                    {badge}
                </div>
                {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
                {isCollapsible && (
                    <IconButton
                        type="button"
                        size="xs"
                        tooltip={false}
                        className={cn(
                            "text-faint",
                            /** Like the grip, an open card's chevron shows on hover or focus only (spec §6.5); a collapsed card keeps it so it can reopen. */
                            isOpen &&
                                "opacity-0 transition-opacity duration-150 focus-visible:opacity-100 group-hover/section:opacity-100 pointer-coarse:opacity-100",
                        )}
                        aria-expanded={isOpen}
                        aria-controls={bodyId}
                        aria-label={isOpen ? collapseLabel : expandLabel}
                        onClick={() => onOpenChange(!isOpen)}
                    >
                        <ChevronDown
                            className={cn("size-4 transition-transform duration-200", isOpen ? "rotate-180" : "rotate-0")}
                            aria-hidden="true"
                        />
                    </IconButton>
                )}
            </header>
            {hasOpened && (
                <div id={bodyId} hidden={!isBodyVisible} className="p-4">
                    {children}
                </div>
            )}
        </div>
    );
}

/** Re-exported small grip handle for niche cases where the activator needs to live outside the header. */
export function SectionGripHandle({ sectionId, label, className }: { sectionId: string; label: string; className?: string }) {
    const { attributes, listeners, setActivatorNodeRef } = useSortable({ id: sectionId });
    return (
        <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={label}
            className={cn("cursor-grab text-muted-foreground hover:text-foreground active:cursor-grabbing", className)}
        >
            <GripVertical className="size-4" aria-hidden="true" />
        </button>
    );
}
