/**
 * The in-place writer's own stylesheet, injected by the writer host (so it exists only in the
 * editor's canvas frame). The shop's Tailwind build never scans the editor's folders, so the
 * writer's chrome is styled here, from the shop's theme tokens (with fallbacks for tokens a shop's
 * build did not emit). The text itself carries the template's own classes and needs nothing here.
 */
export const WRITER_CSS = `
[data-cmp-rich-slot] .ProseMirror { outline: none; white-space: pre-wrap; word-wrap: break-word; }
[data-cmp-rich-slot] .ProseMirror[contenteditable="true"] {
    outline: 1.5px dashed color-mix(in oklab, var(--color-accent) 40%, transparent);
    outline-offset: 6px;
    border-radius: 2px;
    caret-color: var(--color-accent);
}
[data-cmp-rich-slot] .ProseMirror[contenteditable="false"] { cursor: text; }
[data-cmp-rich-slot] .ProseMirror .is-empty::before {
    content: attr(data-placeholder);
    float: inline-start;
    height: 0;
    color: var(--color-muted-foreground);
    pointer-events: none;
}
[data-cmp-rich-slot] .ProseMirror hr { cursor: pointer; }
[data-cmp-rich-slot] .ProseMirror hr.ProseMirror-selectednode { outline: 2px solid var(--color-accent); outline-offset: 4px; }
[data-cmp-rich-slot] .ProseMirror a { cursor: text; }
[data-cmp-rich-slot] .ProseMirror .ProseMirror-gapcursor:after { border-top-color: var(--color-foreground); }

[data-cmp-rich-chrome] { font-family: var(--font-sans); font-size: 13px; line-height: 1.4; color: var(--color-foreground); }
.cmp-rw-bar, .cmp-rw-menu {
    position: fixed;
    z-index: 60;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-tile, 0.75rem);
    box-shadow: var(--shadow-popover, 0 4px 12px rgb(0 0 0 / 0.08), 0 24px 56px -18px rgb(0 0 0 / 0.28));
}
.cmp-rw-bar { display: flex; align-items: center; gap: 2px; padding: 4px; }
.cmp-rw-btn {
    display: inline-grid;
    place-items: center;
    min-width: 32px;
    height: 32px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control, 0.5rem);
    background: transparent;
    color: var(--color-foreground);
    cursor: pointer;
}
.cmp-rw-btn:hover { background: var(--color-muted); }
.cmp-rw-btn[aria-pressed="true"] {
    background: color-mix(in oklch, var(--color-accent) 12%, var(--color-surface));
    color: var(--color-accent-ink, var(--color-accent));
}
.cmp-rw-btn:focus-visible, .cmp-rw-item:focus-visible, .cmp-rw-plus:focus-visible, .cmp-rw-done:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
}
.cmp-rw-btn svg, .cmp-rw-item svg, .cmp-rw-plus svg { width: 16px; height: 16px; }
.cmp-rw-sep { width: 1px; align-self: stretch; margin: 4px 2px; background: var(--color-border); }
.cmp-rw-menu { width: 15rem; max-height: 21rem; overflow: auto; padding: 4px; }
.cmp-rw-menu-title { padding: 6px 10px 4px; font-size: 11px; font-weight: 700; color: var(--color-muted-foreground); }
.cmp-rw-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--radius-control, 0.5rem);
    background: transparent;
    color: var(--color-foreground);
    font-size: 14px;
    text-align: start;
    cursor: pointer;
}
.cmp-rw-item[data-active] { background: var(--color-muted); }
.cmp-rw-item-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    height: 30px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control, 0.5rem);
    background: var(--color-surface);
    color: var(--color-muted-foreground);
}
.cmp-rw-item-hint { margin-inline-start: auto; font-size: 11px; color: var(--color-muted-foreground); direction: ltr; }
.cmp-rw-empty { padding: 10px; color: var(--color-muted-foreground); }
.cmp-rw-plus {
    position: fixed;
    z-index: 59;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: 9999px;
    background: var(--color-surface);
    color: var(--color-muted-foreground);
    box-shadow: var(--shadow-xs, 0 1px 2px rgb(0 0 0 / 0.06));
    cursor: pointer;
}
.cmp-rw-plus:hover { color: var(--color-accent-ink, var(--color-accent)); border-color: var(--color-accent); }
.cmp-rw-status {
    position: fixed;
    z-index: 60;
    inset-block-end: 16px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: calc(100vw - 32px);
    padding-block: 6px;
    padding-inline: 14px 6px;
    white-space: nowrap;
    border: 1px solid var(--color-border);
    border-radius: 9999px;
    background: var(--color-surface);
    box-shadow: var(--shadow-float, 0 8px 24px -8px rgb(0 0 0 / 0.24));
    color: var(--color-muted-foreground);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}
.cmp-rw-status[data-over] { border-color: var(--color-danger); color: var(--color-danger-ink, var(--color-danger)); }
.cmp-rw-status-note { color: var(--color-foreground); }
.cmp-rw-done {
    border: 0;
    border-radius: 9999px;
    padding: 5px 14px;
    background: var(--color-accent);
    color: var(--color-accent-foreground);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
}
@media (prefers-reduced-motion: no-preference) {
    .cmp-rw-bar, .cmp-rw-menu { animation: cmp-rw-in 120ms cubic-bezier(0.2, 0, 0, 1); }
}
@keyframes cmp-rw-in { from { opacity: 0; transform: translateY(4px) scale(0.98); } }
`;

/** Hides the page's own rendering of each text the writer is showing in its place. */
export function hiddenRootsCss(keys: readonly string[]): string {
    if (keys.length === 0) return "";
    return `${keys.map((key) => `[data-cmp-rich="${CSS.escape(key)}"]`).join(",")}{display:none!important}`;
}
