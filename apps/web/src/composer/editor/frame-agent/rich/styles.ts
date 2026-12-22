/**
 * The in-place writer's own stylesheet, injected by the writer host (so it exists only in the
 * editor's canvas frame). The shop's Tailwind build never scans the editor's folders, so the
 * writer's chrome is styled here. The chrome is the editor's, so it redeclares the colour tokens with
 * the dashboard's values (`../../tokens.css`; `tokens-sync.test.ts` keeps them equal). The text itself carries the template's own classes and needs nothing here:
 * writing looks exactly like the published page, with no box, tint or ring around it. The caret is
 * the affordance; the chrome is small, quiet and appears only where it is needed.
 */
export const WRITER_CSS = `
[data-cmp-rich-slot] { position: relative; }
[data-cmp-rich-slot] .ProseMirror { outline: none; white-space: pre-wrap; word-wrap: break-word; }
[data-cmp-rich-slot] .ProseMirror[contenteditable="true"] { caret-color: var(--color-accent); cursor: text; }
[data-cmp-rich-slot] .ProseMirror[contenteditable="false"] { cursor: text; }
[data-cmp-rich-slot] .ProseMirror ::selection { background: color-mix(in oklab, var(--color-accent) 22%, transparent); }
[data-cmp-rich-slot] .ProseMirror .is-empty::before {
    content: attr(data-placeholder);
    float: inline-start;
    height: 0;
    color: color-mix(in oklab, var(--color-muted-foreground) 55%, transparent);
    pointer-events: none;
}
[data-cmp-rich-slot] .ProseMirror hr { cursor: pointer; }
[data-cmp-rich-slot] .ProseMirror hr.ProseMirror-selectednode { border-color: var(--color-accent); }
[data-cmp-rich-slot] .ProseMirror a { cursor: text; }
[data-cmp-rich-slot] .ProseMirror .ProseMirror-gapcursor:after { border-top-color: var(--color-foreground); }

.cmp-rw-note {
    position: absolute;
    inset-block-start: calc(100% + 6px);
    inset-inline-start: 0;
    margin: 0;
    font-family: var(--font-sans);
    font-size: 12px;
    line-height: 1.6;
    color: var(--color-muted-foreground);
    font-variant-numeric: tabular-nums;
    pointer-events: none;
}
.cmp-rw-note[data-tone="warning"] { color: var(--color-warning-ink, var(--color-muted-foreground)); }
.cmp-rw-note[data-tone="danger"] { color: var(--color-danger-ink, var(--color-danger)); }

[data-cmp-rich-chrome] {
    --color-surface: hsl(0 0% 100%);
    --color-muted: hsl(240 14% 96%);
    --color-border: hsl(240 6.4% 90.8%);
    --color-foreground: hsl(240 7% 16%);
    --color-muted-foreground: hsl(240 4.4% 31.2%);
    --color-accent: hsl(254.4 71% 60.8%);
    --color-accent-ink: hsl(255 48.4% 48.6%);
}
[data-cmp-rich-chrome] { font-family: var(--font-sans); font-size: 13px; line-height: 1.4; color: var(--color-foreground); }
.cmp-rw-bar, .cmp-rw-menu {
    position: fixed;
    z-index: 60;
    background: var(--color-surface);
    border: 1px solid color-mix(in oklab, var(--color-border) 80%, transparent);
    border-radius: 10px;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.04), 0 8px 24px -8px rgb(0 0 0 / 0.18);
}
.cmp-rw-bar { display: flex; align-items: center; gap: 2px; padding: 3px; }
.cmp-rw-btn {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: color-mix(in oklab, var(--color-foreground) 78%, transparent);
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
}
.cmp-rw-btn:hover { background: var(--color-muted); color: var(--color-foreground); }
.cmp-rw-btn[aria-pressed="true"] {
    background: color-mix(in oklch, var(--color-accent) 12%, var(--color-surface));
    color: var(--color-accent-ink, var(--color-accent));
}
.cmp-rw-btn:focus-visible, .cmp-rw-item:focus-visible, .cmp-rw-plus:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
}
.cmp-rw-btn svg { width: 15px; height: 15px; stroke-width: 2; }
.cmp-rw-sep { width: 1px; height: 16px; margin: 0 4px; background: var(--color-border); }
.cmp-rw-menu { width: 13rem; max-height: 17.5rem; overflow: auto; padding: 4px; }
.cmp-rw-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--color-foreground);
    font: inherit;
    font-size: 13.5px;
    text-align: start;
    cursor: pointer;
}
.cmp-rw-item svg { flex: none; width: 16px; height: 16px; color: var(--color-muted-foreground); }
.cmp-rw-item[data-active] { background: var(--color-muted); }
.cmp-rw-item[data-active] svg { color: var(--color-foreground); }
.cmp-rw-empty { padding: 8px 10px; color: var(--color-muted-foreground); }
.cmp-rw-plus {
    position: fixed;
    z-index: 59;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: color-mix(in oklab, var(--color-muted-foreground) 70%, transparent);
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
}
.cmp-rw-plus svg { width: 16px; height: 16px; }
.cmp-rw-plus:hover { background: var(--color-muted); color: var(--color-foreground); }
@media (prefers-reduced-motion: no-preference) {
    .cmp-rw-bar, .cmp-rw-menu { animation: cmp-rw-in 110ms cubic-bezier(0.2, 0, 0, 1); }
    .cmp-rw-plus { animation: cmp-rw-fade 160ms ease-out; }
}
@keyframes cmp-rw-in { from { opacity: 0; transform: translateY(3px); } }
@keyframes cmp-rw-fade { from { opacity: 0; } }
`;

/** Hides the page's own rendering of each text the writer is showing in its place. */
export function hiddenRootsCss(keys: readonly string[]): string {
    if (keys.length === 0) return "";
    return `${keys.map((key) => `[data-cmp-rich="${CSS.escape(key)}"]`).join(",")}{display:none!important}`;
}
