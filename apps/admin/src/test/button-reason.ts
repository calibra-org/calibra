/** Reading a button's `disabledReason` in tests: it sits in a hidden element the button is described by. */

function reasonElement(button: Element | null | undefined): Element | null {
    if (button?.getAttribute("aria-disabled") !== "true") return null;
    const id = button.getAttribute("aria-describedby")?.split(" ").at(-1);
    return id === undefined ? null : button.ownerDocument.getElementById(id);
}

/** Why the button says it is unavailable, or `null` when it gives no reason. */
export function reasonOf(button: Element | null | undefined): string | null {
    return reasonElement(button)?.textContent ?? null;
}

/** The button's visible text, without its reason. */
export function labelOf(button: Element): string {
    const text = button.textContent ?? "";
    const reason = reasonOf(button);
    return (reason === null ? text : text.slice(0, text.length - reason.length)).trim();
}
