/**
 * Keeps keyboard focus inside the editor when the control that held it disappears (a deleted
 * section's toolbar or outline row, the "+" slot that opened the gallery). Focus goes to the
 * section's outline row, else its floating toolbar, else the canvas region; never back to
 * `<body>`, which would throw a keyboard user to the top of the page.
 */

/** Whether focus has been lost (nothing focused, or the focused element left the document). */
export function focusLost(doc: Document = document): boolean {
    const active = doc.activeElement;
    return active === null || active === doc.body || !active.isConnected;
}

/** The best element to focus for a section, in order: its outline row, the toolbar, the canvas. */
export function focusTargetFor(id: string | null, doc: Document = document): HTMLElement | null {
    if (id) {
        const row = doc.querySelector<HTMLElement>(
            `[data-testid="composer-outline-row"][data-section-id="${CSS.escape(id)}"] [data-testid="composer-outline-select"]`,
        );
        if (row) return row;
    }
    const toolbar = doc.querySelector<HTMLElement>('[data-testid="composer-toolbar"] button:not([tabindex="-1"])');
    if (toolbar) return toolbar;
    return doc.getElementById("composer-canvas-region");
}

/**
 * Once the UI has re-rendered (two frames), moves focus to the section's best target, but only
 * when focus was actually lost (or `force`): a merchant who already moved on keeps their place.
 */
export function restoreFocusTo(id: string | null, { force = false }: { force?: boolean } = {}): void {
    if (typeof window === "undefined") return;
    requestAnimationFrame(() =>
        requestAnimationFrame(() => {
            if (!force && !focusLost()) return;
            focusTargetFor(id)?.focus({ preventScroll: false });
        }),
    );
}
