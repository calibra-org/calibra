"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { Dialog } from "#/components/ui/dialog";
import { useRouter } from "#/lib/i18n/navigation";
import { isEditableTarget } from "#/lib/keyboard";
import { useModKeyLabel } from "#/lib/platform";
import { routes } from "#/lib/routes";

interface KeyboardShortcutsProps {
    onOpenPalette: () => void;
    /** `⌘K` / `Ctrl-K` toggles: it opens the palette, or closes it when it is already open. */
    onTogglePalette: () => void;
    helpOpen: boolean;
    onHelpOpenChange: (open: boolean) => void;
}

/**
 * Global keyboard manager for the console:
 * - `⌘K` / `Ctrl-K` — toggle the command palette (works even while typing in a field).
 * - `/` — open the palette as a search (ignored inside inputs).
 * - `g o` / `g s` / `g b` / `g t` / `g p` / `g ,` — go to Overview / Shops / Billing / Support (tickets) /
 *   Plans / Settings (chord, ignored inside inputs). `g s` stays Shops, so Support is `g t`.
 * - `?` — open this shortcuts cheatsheet.
 *
 * Renders the cheatsheet dialog. Mounted once by {@link CommandProvider}.
 */
export function KeyboardShortcuts({ onOpenPalette, onTogglePalette, helpOpen, onHelpOpenChange }: KeyboardShortcutsProps) {
    const t = useTranslations("Shortcuts");
    const router = useRouter();
    const pendingChord = useRef<{ key: string; at: number } | null>(null);
    const modKey = useModKeyLabel();

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            const editable = isEditableTarget(event.target);

            if ((event.metaKey || event.ctrlKey) && (event.key ?? "").toLowerCase() === "k") {
                event.preventDefault();
                onTogglePalette();
                return;
            }
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (editable) return;

            if (event.key === "/") {
                event.preventDefault();
                /** On a list screen `/` focuses its search box; elsewhere it opens the palette. */
                const search = document.querySelector<HTMLInputElement>("[data-list-search]");
                if (search) search.focus();
                else onOpenPalette();
                return;
            }
            if (event.key === "?") {
                event.preventDefault();
                onHelpOpenChange(true);
                return;
            }

            const key = physicalKey(event);
            const now = Date.now();
            const chord = pendingChord.current;
            if (chord !== null && chord.key === "g" && now - chord.at < 800) {
                const target = (
                    {
                        o: routes.overview.generate(),
                        s: routes.tenants.list.generate(),
                        b: routes.billing.overview.generate(),
                        l: routes.leads.generate(),
                        t: routes.support.inbox.generate(),
                        a: routes.accounts.generate(),
                        p: routes.plans.generate(),
                        ",": routes.settings.generate(),
                    } as Record<string, string>
                )[key];
                if (target !== undefined) {
                    event.preventDefault();
                    router.push(target);
                }
                pendingChord.current = null;
                return;
            }
            pendingChord.current = key === "g" ? { key: "g", at: now } : null;
        }

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [onOpenPalette, onTogglePalette, onHelpOpenChange, router]);

    /** Letter keys are shown as keycaps (uppercase), matching the in-button hints — pressed without Shift. */
    const rows: { keys: string[]; label: string }[] = [
        { keys: [modKey, "K"], label: t("palette") },
        { keys: ["/"], label: t("search") },
        { keys: ["G", "O"], label: t("goOverview") },
        { keys: ["G", "S"], label: t("goShops") },
        { keys: ["G", "B"], label: t("goBilling") },
        { keys: ["G", "T"], label: t("goSupport") },
        { keys: ["G", "L"], label: t("goLeads") },
        { keys: ["G", "A"], label: t("goAccounts") },
        { keys: ["G", "P"], label: t("goPlans") },
        { keys: ["G", ","], label: t("goSettings") },
        { keys: ["J", "K"], label: t("rowNav") },
        { keys: ["↵"], label: t("rowOpen") },
        { keys: ["."], label: t("rowActions") },
        { keys: ["1", "6"], label: t("shopTabs") },
        { keys: ["S"], label: t("shopStatus") },
        { keys: ["P"], label: t("shopPayment") },
        { keys: ["I"], label: t("shopInvoice") },
        { keys: ["X"], label: t("ticketSelect") },
        { keys: ["R", "N"], label: t("ticketReplyNote") },
        { keys: ["A"], label: t("ticketAssign") },
        { keys: ["E"], label: t("ticketSolve") },
        { keys: ["S"], label: t("ticketSnooze") },
        { keys: ["L"], label: t("ticketTags") },
        { keys: ["P"], label: t("ticketPriority") },
        { keys: [modKey, "↵"], label: t("ticketSend") },
        { keys: ["?"], label: t("help") },
    ];

    return (
        <Dialog open={helpOpen} onOpenChange={onHelpOpenChange} title={t("title")} size="sm">
            <ul className="flex flex-col gap-2">
                {rows.map((row) => (
                    <li key={row.label} className="flex items-center justify-between gap-4 text-sm">
                        <span className="text-muted-foreground">{row.label}</span>
                        <span dir="ltr" className="flex items-center gap-1">
                            {row.keys.map((key) => (
                                <kbd
                                    key={key}
                                    className="inline-flex min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                                >
                                    {key}
                                </kbd>
                            ))}
                        </span>
                    </li>
                ))}
            </ul>
        </Dialog>
    );
}

/**
 * The key a chord reads, from the physical key (`event.code`) so `g t` works on the Persian layout
 * too: letter keys give their Latin letter, `Comma` gives `,`; anything else falls back to `event.key`.
 */
function physicalKey(event: KeyboardEvent): string {
    if (event.code.startsWith("Key") && event.code.length === 4) return event.code.slice(3).toLowerCase();
    if (event.code === "Comma") return ",";
    return event.key;
}
