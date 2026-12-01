"use client";

import { Menu as BaseMenu } from "@base-ui/react/menu";
import { Toolbar } from "@base-ui/react/toolbar";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { pageView } from "@calibra/composer";
import { useDraggable } from "@dnd-kit/core";
import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    Copy,
    Eye,
    EyeOff,
    GripVertical,
    type LucideIcon,
    Settings2,
    Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type CSSProperties, memo, type ReactElement, type ReactNode } from "react";

import { useReasonText, useSectionName } from "../a11y/labels";
import type { Step } from "../canvas/flow";
import { HintDot } from "../hints-ui/hint-list";
import { useSectionHints } from "../hints-ui/use-hints";
import { useEditorUi } from "../panels/editor-ui";
import { useEditor } from "../state/context";
import { cn, FOCUS_RING } from "../ui";

import { type Availability, useSectionAvailability, useSectionCommands } from "./use-section-commands";

/** The arrow (and its label) for each direction a one-step move can go on the page. */
const STEP_ICONS: Record<Step, LucideIcon> = { up: ChevronUp, down: ChevronDown, left: ChevronLeft, right: ChevronRight };
const STEP_LABELS = { up: "moveUp", down: "moveDown", left: "moveLeft", right: "moveRight" } as const;

/**
 * The floating toolbar of the selected section (Base UI Toolbar: one tab stop, arrow keys between
 * buttons). drag handle · up · down · visibility per device · duplicate · settings · delete.
 * Disabled actions stay visible and focusable, and their tooltip says why ("only once per page").
 */
export const TOOLBAR_HEIGHT = 40;

const BUTTON = cn(
    "relative grid size-8 place-items-center rounded-control text-foreground transition-colors hover:bg-muted",
    "data-disabled:cursor-not-allowed data-disabled:text-muted-foreground/60 data-disabled:hover:bg-transparent",
    "pressable",
    FOCUS_RING,
);

function Tip({ content, children }: { content: ReactNode; children: ReactElement }) {
    return (
        <BaseTooltip.Root>
            <BaseTooltip.Trigger render={children} delay={300} />
            <BaseTooltip.Portal>
                <BaseTooltip.Positioner side="top" sideOffset={6} className="z-toast">
                    <BaseTooltip.Popup className="max-w-60 rounded-control bg-toast px-2.5 py-1.5 text-caption text-toast-foreground shadow-popover motion-popover">
                        {content}
                    </BaseTooltip.Popup>
                </BaseTooltip.Positioner>
            </BaseTooltip.Portal>
        </BaseTooltip.Root>
    );
}

function Action({
    label,
    availability,
    onClick,
    children,
    testId,
    tone,
    step,
}: {
    label: string;
    availability: Availability;
    onClick: () => void;
    children: ReactNode;
    testId: string;
    tone?: "danger";
    /** The direction a move button goes (`data-step`, for tests and styling). */
    step?: Step;
}) {
    const reasonText = useReasonText();
    const reason = availability.ok ? null : reasonText(availability.reason);
    return (
        <Tip content={reason ? `${label} · ${reason}` : label}>
            <Toolbar.Button
                aria-label={reason ? `${label}. ${reason}` : label}
                disabled={!availability.ok}
                focusableWhenDisabled
                onClick={onClick}
                data-testid={testId}
                data-step={step}
                className={cn(BUTTON, tone === "danger" && "hover:bg-danger-soft hover:text-danger-ink")}
            >
                {children}
            </Toolbar.Button>
        </Tip>
    );
}

function DragHandle({ id, enabled, label }: { id: string; enabled: boolean; label: string }) {
    const { setNodeRef, listeners, attributes } = useDraggable({ id: `canvas:${id}`, data: { id }, disabled: !enabled });
    return (
        <Tip content={label}>
            <button
                ref={setNodeRef}
                type="button"
                {...attributes}
                {...listeners}
                aria-label={label}
                aria-disabled={!enabled || undefined}
                tabIndex={-1}
                data-testid="composer-drag-handle"
                className={cn(
                    BUTTON,
                    "cursor-grab touch-none active:cursor-grabbing",
                    !enabled && "cursor-not-allowed opacity-50",
                )}
            >
                <GripVertical aria-hidden="true" className="size-4" />
            </button>
        </Tip>
    );
}

function VisibilityMenu({ id, availability }: { id: string; availability: Availability }) {
    const t = useTranslations("composer.editor.toolbar");
    const commands = useSectionCommands();
    const reasonText = useReasonText();
    const section = useEditor((s) => {
        for (const list of Object.values(pageView(s.doc, s.page)?.zones ?? {})) {
            const found = list.find((candidate) => candidate.id === id);
            if (found) return found;
        }
        return null;
    });
    const hiddenMobile = section?.hidden?.mobile === true;
    const hiddenDesktop = section?.hidden?.desktop === true;
    const anyHidden = hiddenMobile || hiddenDesktop;
    const reason = availability.ok ? null : reasonText(availability.reason);
    const item =
        "flex h-10 cursor-default items-center gap-3 rounded-control px-3 text-body text-foreground outline-none select-none data-highlighted:bg-muted";
    return (
        <BaseMenu.Root>
            <Tip content={reason ? `${t("visibility")} · ${reason}` : t("visibility")}>
                <BaseMenu.Trigger
                    render={
                        <Toolbar.Button
                            aria-label={t("visibility")}
                            disabled={!availability.ok}
                            focusableWhenDisabled
                            data-testid="composer-visibility"
                            className={cn(BUTTON, anyHidden && "text-accent-ink")}
                        />
                    }
                >
                    {anyHidden ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
                </BaseMenu.Trigger>
            </Tip>
            <BaseMenu.Portal>
                <BaseMenu.Positioner side="bottom" align="end" sideOffset={8} className="z-toast">
                    <BaseMenu.Popup className="min-w-52 rounded-tile border border-divider bg-surface p-1.5 shadow-popover outline-none motion-popover">
                        {(
                            [
                                ["mobile", t("showOnMobile"), !hiddenMobile],
                                ["desktop", t("showOnDesktop"), !hiddenDesktop],
                            ] as const
                        ).map(([device, label, shown]) => (
                            <BaseMenu.CheckboxItem
                                key={device}
                                checked={shown}
                                closeOnClick={false}
                                onCheckedChange={(next) => commands.setHidden(id, device, !next)}
                                className={item}
                                data-testid={`composer-show-${device}`}
                            >
                                <span className="grid size-4 place-items-center">
                                    <BaseMenu.CheckboxItemIndicator>
                                        <Check aria-hidden="true" className="size-4 text-accent-ink" />
                                    </BaseMenu.CheckboxItemIndicator>
                                </span>
                                {label}
                            </BaseMenu.CheckboxItem>
                        ))}
                    </BaseMenu.Popup>
                </BaseMenu.Positioner>
            </BaseMenu.Portal>
        </BaseMenu.Root>
    );
}

/**
 * `docked`: a phone-sized editor shows the actions in a bar along the bottom of the screen (44px
 * targets, safe-area aware) instead of floating over the page, where they would cover the "+" slot
 * and the section itself. `previousStep` / `nextStep`: which way "one step back / forward" goes for this section on
 * the page (sideways to a neighbour in its row, else up / down), so the arrows point where the
 * section will actually go; a stacked zone is up / down.
 */
export const SectionToolbar = memo(function SectionToolbar({
    id,
    style,
    className,
    docked = false,
    previousStep = "up",
    nextStep = "down",
}: {
    id: string;
    style?: CSSProperties;
    className?: string;
    docked?: boolean;
    previousStep?: Step;
    nextStep?: Step;
}) {
    const steps = { previous: previousStep, next: nextStep };
    const t = useTranslations("composer.editor.toolbar");
    const commands = useSectionCommands();
    const ui = useEditorUi();
    const nameOf = useSectionName();
    const hints = useSectionHints(id);
    const availability = useSectionAvailability(id);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const type = useEditor((s) => {
        for (const list of Object.values(pageView(s.doc, s.page)?.zones ?? {})) {
            const found = list.find((candidate) => candidate.id === id);
            if (found) return found.type;
        }
        return null;
    });
    if (!availability || !type) return null;
    const name = nameOf(type);
    const PreviousIcon = STEP_ICONS[steps.previous];
    const NextIcon = STEP_ICONS[steps.next];
    const open = { ok: true } as const;

    return (
        <Toolbar.Root
            aria-label={t("label", { name })}
            data-testid="composer-toolbar"
            style={style}
            className={cn(
                docked
                    ? "pointer-events-auto fixed inset-x-0 bottom-0 z-sticky-bar flex items-center justify-between gap-0.5 border-t border-divider bg-surface px-safe pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] shadow-bar motion-popover [&_button]:size-11"
                    : "pointer-events-auto absolute z-20 flex items-center gap-0.5 rounded-tile border border-divider bg-surface p-1 shadow-popover motion-popover",
                className,
            )}
            data-docked={docked || undefined}
        >
            <DragHandle id={id} enabled={writable && (availability.moveUp.ok || availability.moveDown.ok)} label={t("drag")} />
            <Toolbar.Separator className="mx-0.5 h-5 w-px bg-divider" />
            <Action
                label={t(STEP_LABELS[steps.previous])}
                availability={availability.moveUp}
                onClick={() => commands.move(id, -1)}
                testId="composer-toolbar-up"
                step={steps.previous}
            >
                <PreviousIcon aria-hidden="true" className="size-4" />
            </Action>
            <Action
                label={t(STEP_LABELS[steps.next])}
                availability={availability.moveDown}
                onClick={() => commands.move(id, 1)}
                testId="composer-toolbar-down"
                step={steps.next}
            >
                <NextIcon aria-hidden="true" className="size-4" />
            </Action>
            <VisibilityMenu id={id} availability={availability.hide} />
            <Action
                label={t("duplicate")}
                availability={availability.duplicate}
                onClick={() => commands.duplicate(id)}
                testId="composer-toolbar-duplicate"
            >
                <Copy aria-hidden="true" className="size-4" />
            </Action>
            <Action
                label={t("settings")}
                availability={open}
                onClick={() => ui.openSettings({ kind: "section", id })}
                testId="composer-toolbar-settings"
            >
                <Settings2 aria-hidden="true" className="size-4" />
                <HintDot hints={hints} />
            </Action>
            <Toolbar.Separator className="mx-0.5 h-5 w-px bg-divider" />
            <Action
                label={t("remove")}
                availability={availability.remove}
                onClick={() =>
                    ui.confirmRemove.open({
                        id,
                        opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
                    })
                }
                testId="composer-toolbar-remove"
                tone="danger"
            >
                <Trash2 aria-hidden="true" className="size-4" />
            </Action>
        </Toolbar.Root>
    );
});
