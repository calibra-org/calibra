"use client";

import { type Command, type ConstraintReason, type DesignDocument, findSection, pageView } from "@calibra/composer";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { useAnnounce } from "../a11y/announcer";
import { restoreFocusTo } from "../a11y/focus";
import { useReasonText, useSectionName } from "../a11y/labels";
import { useEditorDerived, useEditorStore } from "../state/context";
import type { Device } from "../state/store";
import { useToast } from "../ui";

/** One section action's availability: allowed, or why not (shown as the disabled button's tooltip). */
export type Availability = { ok: true } | { ok: false; reason: ConstraintReason };

export interface SectionAvailability {
    moveUp: Availability;
    moveDown: Availability;
    duplicate: Availability;
    remove: Availability;
    hide: Availability;
}

const READ_ONLY: Availability = { ok: false, reason: { key: "composer.reasons.read_only" } };

/**
 * Every section action the toolbar, the outline and the keyboard offer, in one place: each runs the
 * package command through the store (undoable, autosaved), then announces what happened and keeps
 * the selection on the section. Refusals are announced with their reason; deleting shows a toast
 * with Undo instead of asking for confirmation.
 */
export function useSectionCommands() {
    const store = useEditorStore();
    const t = useTranslations("composer.editor");
    const announce = useAnnounce();
    const toast = useToast();
    const nameOf = useSectionName();
    const reasonText = useReasonText();

    return useMemo(() => {
        const state = () => store.getState();
        const writable = () => state().lock.held && !state().lock.lost;
        const locate = (id: string, doc: DesignDocument = state().doc) => findSection(doc, state().page, id);
        const zoneSize = (zone: string, doc: DesignDocument = state().doc) =>
            pageView(doc, state().page)?.zones[zone]?.length ?? 0;

        const run = (command: Command, label: string, options?: { coalesceKey?: string }): boolean => {
            const reason = store.dispatch(command, label, options);
            if (reason) {
                announce(t("announce.refused", { reason: reasonText(reason) }));
                return false;
            }
            return true;
        };

        const check = (command: Command): Availability => (writable() ? store.can(command) : READ_ONLY);

        /**
         * `quiet`: a drag already told the screen reader where the section landed (dnd-kit's own
         * "dropped" announcement), so the move is not read out twice.
         */
        const moveTo = (id: string, index: number, zone?: string, options: { quiet?: boolean } = {}): boolean => {
            const found = locate(id);
            if (!found) return false;
            const target = zone ?? found.zone;
            const name = nameOf(found.section);
            if (!run({ op: "move", page: state().page, id, zone: target, index }, t("history.move", { name }))) return false;
            const after = locate(id);
            if (after && !options.quiet) {
                announce(t("announce.moved", { name, position: after.index + 1, total: zoneSize(after.zone) }));
            }
            store.select(id);
            store.reveal(id);
            return true;
        };

        return {
            availability(id: string): SectionAvailability | null {
                const found = locate(id);
                if (!found) return null;
                const page = state().page;
                const last = zoneSize(found.zone) - 1;
                const edge = (key: "atTop" | "atBottom"): Availability => ({
                    ok: false,
                    reason: { key: `composer.editor.toolbar.${key}` },
                });
                return {
                    moveUp:
                        found.index === 0
                            ? edge("atTop")
                            : check({ op: "move", page, id, zone: found.zone, index: found.index - 1 }),
                    moveDown:
                        found.index >= last
                            ? edge("atBottom")
                            : check({ op: "move", page, id, zone: found.zone, index: found.index + 1 }),
                    duplicate: check({ op: "duplicate", page, id }),
                    remove: check({ op: "remove", page, id }),
                    hide: check({ op: "hide", page, id, device: "mobile", hidden: !found.section.hidden?.mobile }),
                };
            },
            move(id: string, delta: -1 | 1): boolean {
                const found = locate(id);
                if (!found) return false;
                return moveTo(id, found.index + delta);
            },
            moveTo,
            moveFirst(id: string): boolean {
                return moveTo(id, 0);
            },
            setHidden(id: string, device: Device | "both", hidden: boolean): boolean {
                const found = locate(id);
                if (!found) return false;
                const name = nameOf(found.section);
                const label = hidden ? t("history.hide", { name }) : t("history.show", { name });
                if (!run({ op: "hide", page: state().page, id, device, hidden }, label)) return false;
                const deviceName = device === "both" ? `${t("topbar.mobile")} + ${t("topbar.desktop")}` : t(`topbar.${device}`);
                announce(
                    hidden
                        ? t("announce.hidden", { name, device: deviceName })
                        : t("announce.shown", { name, device: deviceName }),
                );
                return true;
            },
            duplicate(id: string): string | null {
                const found = locate(id);
                if (!found) return null;
                const name = nameOf(found.section);
                const before = new Set((pageView(state().doc, state().page)?.zones[found.zone] ?? []).map((s) => s.id));
                if (!run({ op: "duplicate", page: state().page, id }, t("history.duplicate", { name }))) return null;
                const copy = (pageView(state().doc, state().page)?.zones[found.zone] ?? []).find((s) => !before.has(s.id));
                announce(t("announce.duplicated", { name }));
                if (copy) {
                    store.select(copy.id);
                    store.reveal(copy.id);
                }
                return copy?.id ?? null;
            },
            remove(id: string): boolean {
                const found = locate(id);
                if (!found) return false;
                const name = nameOf(found.section);
                if (!run({ op: "remove", page: state().page, id }, t("history.remove", { name }))) return false;
                const list = pageView(state().doc, state().page)?.zones[found.zone] ?? [];
                const neighbour = list[Math.min(found.index, list.length - 1)];
                store.select(neighbour?.id ?? null, { scroll: false });
                restoreFocusTo(neighbour?.id ?? null);
                announce(t("announce.removed", { name }));
                toast({
                    tone: "info",
                    title: t("toast.removed", { name }),
                    action: { label: t("toast.undo"), onClick: () => store.undo() },
                    timeout: 6000,
                });
                return true;
            },
            insert(zone: string, index: number, type: string): string | null {
                const name = nameOf(type);
                const before = new Set((pageView(state().doc, state().page)?.zones[zone] ?? []).map((s) => s.id));
                if (!run({ op: "insert", page: state().page, zone, index, type }, t("history.insert", { name }))) return null;
                const added = (pageView(state().doc, state().page)?.zones[zone] ?? []).find((s) => !before.has(s.id));
                announce(t("announce.inserted", { name }));
                if (added) {
                    store.select(added.id);
                    store.reveal(added.id);
                }
                return added?.id ?? null;
            },
            setting(id: string, key: string, value: unknown, label: string): ConstraintReason | null {
                return store.dispatch({ op: "setting", page: state().page, id, key, value }, label, {
                    coalesceKey: `${id}:${key}`,
                });
            },
            pageSetting(key: string, value: unknown, label: string): ConstraintReason | null {
                return store.dispatch({ op: "page_setting", page: state().page, key, value }, label, {
                    coalesceKey: `page:${key}`,
                });
            },
        };
    }, [store, t, announce, toast, nameOf, reasonText]);
}

export type SectionCommands = ReturnType<typeof useSectionCommands>;

/** A section's action availability, recomputed only when the document, page or lock changes (a stable object). */
export function useSectionAvailability(id: string): SectionAvailability | null {
    const commands = useSectionCommands();
    return useEditorDerived(
        (s) => [s.doc, s.page, s.lock],
        () => commands.availability(id),
        [id, commands],
    );
}
