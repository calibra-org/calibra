"use client";

import { type ComponentProps, Fragment, type ReactNode, useSyncExternalStore } from "react";

import { cn } from "../lib/cn";

/**
 * Keyboard shortcuts, drawn as key caps and written for the viewer's platform (after the Noctis `Kbd`).
 *
 * `keys` is a small grammar: `+` joins keys pressed together, a space separates steps pressed one
 * after another. `Mod` is ⌘ on Apple and Ctrl elsewhere, so one string serves both platforms:
 *
 *     <Kbd keys="Mod+S" />          ⌘ S  ·  Ctrl S
 *     <Kbd keys="Mod+Shift+P" />    ⌘ ⇧ P  ·  Ctrl Shift P
 *     <Kbd keys="G D" />            G then D
 *
 * Apple platforms get the drawn glyphs (⌘ ⇧ ⌥ ↵); Windows and Linux get the words their keyboards
 * print (Ctrl, Shift, Alt, Enter). Arrows and Backspace are glyphs everywhere. The server renders the
 * non-Apple form and Apple viewers switch after hydration, so the HTML never mismatches. Screen readers
 * hear the spoken names («Control+S»), the caps themselves are hidden from them. Colours come from the
 * panel's tokens only.
 */

type GlyphName = "command" | "shift" | "option" | "enter" | "up" | "down" | "left" | "right" | "backspace";

/** Glyph paths on a 24×24 grid, content kept inside about 3–21 so they sit at cap height beside letters. */
const GLYPHS: Readonly<Record<GlyphName, ReactNode>> = {
    command: (
        <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
    ),
    shift: <path d="M12 4 4.5 11.5H8.5V18.5H15.5V11.5H19.5Z" />,
    option: (
        <>
            <path d="M4 7h6l8 10h2" />
            <path d="M14 7h6" />
        </>
    ),
    enter: (
        <>
            <path d="M9 10 4 15l5 5" />
            <path d="M20 4v7a4 4 0 0 1-4 4H4" />
        </>
    ),
    up: <path d="M12 19V5M5 12l7-7 7 7" />,
    down: <path d="M12 5v14M19 12l-7 7-7-7" />,
    left: <path d="M19 12H5M12 19l-7-7 7-7" />,
    right: <path d="M5 12h14M12 5l7 7-7 7" />,
    backspace: (
        <>
            <path d="M9 5 3 12l6 7h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z" />
            <path d="M17 9 11 15M11 9l6 6" />
        </>
    ),
};

function Glyph({ name }: { name: GlyphName }) {
    return (
        <svg
            width="1em"
            height="1em"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            data-kbd-glyph={name}
        >
            {GLYPHS[name]}
        </svg>
    );
}

/** How one key shows and is spoken, per platform. */
interface KeyFace {
    /** What the cap shows: a glyph or a short word. */
    show: { glyph: GlyphName } | { text: string };
    /** The spoken name (also the `aria-keyshortcuts` token where one exists). */
    spoken: string;
    /** The token `aria-keyshortcuts` expects. */
    aria: string;
}

/** Resolves one key token (`Mod`, `shift`, `↵`, `k`, `/`) to its face on this platform. */
export function keyFace(token: string, apple: boolean): KeyFace {
    const key = token.trim();
    switch (key.toLowerCase()) {
        case "mod":
            return apple
                ? { show: { glyph: "command" }, spoken: "Command", aria: "Meta" }
                : { show: { text: "Ctrl" }, spoken: "Control", aria: "Control" };
        case "cmd":
        case "command":
        case "meta":
        case "⌘":
            return { show: { glyph: "command" }, spoken: "Command", aria: "Meta" };
        case "ctrl":
        case "control":
        case "⌃":
            return { show: { text: "Ctrl" }, spoken: "Control", aria: "Control" };
        case "shift":
        case "⇧":
            return apple
                ? { show: { glyph: "shift" }, spoken: "Shift", aria: "Shift" }
                : { show: { text: "Shift" }, spoken: "Shift", aria: "Shift" };
        case "alt":
        case "option":
        case "opt":
        case "⌥":
            return apple
                ? { show: { glyph: "option" }, spoken: "Option", aria: "Alt" }
                : { show: { text: "Alt" }, spoken: "Alt", aria: "Alt" };
        case "enter":
        case "return":
        case "↵":
        case "↩":
            return apple
                ? { show: { glyph: "enter" }, spoken: "Enter", aria: "Enter" }
                : { show: { text: "Enter" }, spoken: "Enter", aria: "Enter" };
        case "esc":
        case "escape":
            return { show: { text: "Esc" }, spoken: "Escape", aria: "Escape" };
        case "del":
        case "delete":
            return { show: { text: "Del" }, spoken: "Delete", aria: "Delete" };
        case "backspace":
        case "⌫":
            return { show: { glyph: "backspace" }, spoken: "Backspace", aria: "Backspace" };
        case "tab":
            return { show: { text: "Tab" }, spoken: "Tab", aria: "Tab" };
        case "space":
            return { show: { text: "Space" }, spoken: "Space", aria: "Space" };
        case "up":
        case "arrowup":
        case "↑":
            return { show: { glyph: "up" }, spoken: "Up arrow", aria: "ArrowUp" };
        case "down":
        case "arrowdown":
        case "↓":
            return { show: { glyph: "down" }, spoken: "Down arrow", aria: "ArrowDown" };
        case "left":
        case "arrowleft":
        case "←":
            return { show: { glyph: "left" }, spoken: "Left arrow", aria: "ArrowLeft" };
        case "right":
        case "arrowright":
        case "→":
            return { show: { glyph: "right" }, spoken: "Right arrow", aria: "ArrowRight" };
        default:
            /** A single letter shows uppercase (as printed on the key) and is spoken lowercase. */
            if (/^\p{L}$/u.test(key))
                return { show: { text: key.toUpperCase() }, spoken: key.toLowerCase(), aria: key.toLowerCase() };
            return { show: { text: key }, spoken: key, aria: key };
    }
}

/** Splits the grammar into steps of chords: `"Mod+Shift+P"` → `[["Mod","Shift","P"]]`, `"G D"` → `[["G"],["D"]]`. */
export function parseKeys(keys: string): string[][] {
    return keys
        .trim()
        .split(/\s+/)
        .filter((step) => step.length > 0)
        .map((step) => (step === "+" ? ["+"] : step.split("+").filter((key) => key.length > 0)));
}

const subscribeNever = () => () => undefined;

function detectApple(): boolean {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = nav.userAgentData?.platform ?? nav.platform ?? "";
    return /mac|iphone|ipad|ipod/i.test(platform);
}

/**
 * Whether the viewer is on an Apple platform. `false` on the server and during hydration (so the HTML
 * matches), the real answer right after.
 */
export function useApplePlatform(): boolean {
    return useSyncExternalStore(subscribeNever, detectApple, () => false);
}

/** The shortcut as plain text for this platform (`"⌘S"`, `"Ctrl+S"`): for placeholders and titles. */
export function shortcutText(keys: string, apple: boolean): string {
    return parseKeys(keys)
        .map((chord) =>
            chord
                .map((token) => {
                    const face = keyFace(token, apple);
                    if ("text" in face.show) return face.show.text;
                    const glyphText: Record<GlyphName, string> = {
                        command: "⌘",
                        shift: "⇧",
                        option: "⌥",
                        enter: "↵",
                        up: "↑",
                        down: "↓",
                        left: "←",
                        right: "→",
                        backspace: "⌫",
                    };
                    return glyphText[face.show.glyph];
                })
                .join(apple ? "" : "+"),
        )
        .join(" ");
}

/** The value for `aria-keyshortcuts` (`"Control+S"`, `"Meta+Shift+P"`). */
export function ariaKeyShortcuts(keys: string, apple: boolean): string {
    return parseKeys(keys)
        .map((chord) => chord.map((token) => keyFace(token, apple).aria).join("+"))
        .join(" ");
}

const SIZE = {
    sm: "text-[10px]",
    md: "text-[10.5px]",
} as const;

/**
 * One key cap: square at minimum, a hairline rim and a 1px bottom lip in the border token so it reads
 * as a physical key in light and dark. Metrics are `em`-based so the cap scales with its size.
 */
export function KbdKey({ className, children, ...props }: ComponentProps<"kbd">) {
    return (
        <kbd
            data-slot="kbd-key"
            className={cn(
                "inline-flex h-[1.6em] min-w-[1.6em] items-center justify-center rounded-[0.35em] border border-border bg-card px-[0.35em]",
                "font-medium font-mono text-muted-foreground leading-none",
                "shadow-[inset_0_-1px_0_0_var(--color-border)]",
                className,
            )}
            {...props}
        >
            {children}
        </kbd>
    );
}

export interface KbdProps extends Omit<ComponentProps<"kbd">, "children"> {
    /** The shortcut in the `Mod+Shift+P` / `G D` grammar. */
    keys: string;
    size?: keyof typeof SIZE;
}

/** A whole shortcut: chords of nearly flush caps, steps spaced apart, always left to right. */
export function Kbd({ keys, size = "md", className, ...props }: KbdProps) {
    const apple = useApplePlatform();
    const steps = parseKeys(keys);
    const spoken = steps.map((chord) => chord.map((token) => keyFace(token, apple).spoken).join("+")).join(", then ");
    return (
        <kbd
            data-slot="kbd"
            aria-label={spoken}
            className={cn("inline-flex shrink-0 align-middle", SIZE[size], className)}
            {...props}
        >
            {/**
             * Keys always read left to right, but only this inner row is LTR: the root keeps the page's
             * direction, so logical spacing a caller puts on it (`ms-auto ps-4` in a menu) lands on the
             * side it means in RTL too.
             */}
            <span dir="ltr" className="inline-flex items-center gap-[0.4em]">
                {steps.map((chord, stepIndex) => (
                    <Fragment key={stepIndex}>
                        {stepIndex > 0 && (
                            <span aria-hidden="true" className="text-faint">
                                ›
                            </span>
                        )}
                        <span aria-hidden="true" className="inline-flex items-center gap-[0.15em]">
                            {chord.map((token, keyIndex) => {
                                const face = keyFace(token, apple);
                                return (
                                    <KbdKey key={keyIndex}>
                                        {"glyph" in face.show ? <Glyph name={face.show.glyph} /> : face.show.text}
                                    </KbdKey>
                                );
                            })}
                        </span>
                    </Fragment>
                ))}
            </span>
        </kbd>
    );
}

/** Several ways to do the same thing (`["J", "Down"]`), each its own shortcut, separated by a faint slash. */
export function KbdAlternatives({ options, size = "md" }: { options: readonly string[]; size?: keyof typeof SIZE }) {
    return (
        <span dir="ltr" className="inline-flex items-center gap-1.5">
            {options.map((keys, index) => (
                <Fragment key={keys}>
                    {index > 0 && (
                        <span aria-hidden="true" className="text-faint text-xs">
                            /
                        </span>
                    )}
                    <Kbd keys={keys} size={size} />
                </Fragment>
            ))}
        </span>
    );
}
