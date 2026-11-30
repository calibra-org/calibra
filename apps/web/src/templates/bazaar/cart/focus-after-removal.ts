/** The first control a keyboard user can land on inside `el` (its product link, else a button). */
function firstFocusable(el: Element | null): HTMLElement | null {
    return el?.querySelector<HTMLElement>('a[href]:not([tabindex="-1"]), button:not([disabled])') ?? null;
}

/**
 * Keep keyboard focus in place when a list row is about to unmount (a removed or saved-for-later
 * cart line). Call it BEFORE the mutation, with the row; call the returned function once the row is
 * gone. Focus moves to the next row's first control, else the previous row's, else the page's first
 * heading (made focusable) — never back to `<body>`. Does nothing when focus was not in the row.
 */
export function focusAfterRemoval(row: HTMLElement | null): () => void {
    if (!row || !row.contains(document.activeElement)) return () => undefined;
    const target = firstFocusable(row.nextElementSibling) ?? firstFocusable(row.previousElementSibling);
    return () => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (document.activeElement && document.activeElement !== document.body && !row.contains(document.activeElement))
                    return;
                let next: HTMLElement | null = target?.isConnected ? target : null;
                if (!next) {
                    next = document.querySelector<HTMLElement>("main h2, main h1");
                    if (next && !next.hasAttribute("tabindex")) next.tabIndex = -1;
                }
                next?.focus();
            });
        });
    };
}
