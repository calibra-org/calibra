/**
 * Which message namespaces the console sends to the browser. The server renders with the whole
 * catalog; a client component can only read what the providers above it shipped:
 *
 * - {@link CONSOLE_ROOT_MESSAGES}: the root layout, so every page (signed in or not) has them.
 * - {@link CONSOLE_SHELL_MESSAGES}: the `(authenticated)` layout: the sidebar, top bar, command
 *   palette and shortcuts, and the dialogs they open from any page (new shop, invoices, plans).
 * - Each page adds its own with `<ClientMessages namespaces={[…]}>`.
 *
 * `client-namespaces.test.ts` walks every route's client import graph and fails when a
 * `useTranslations("…")` it can reach is not covered. Missing messages render as raw keys, so the
 * test is the guard.
 */
export const CONSOLE_ROOT_MESSAGES = ["Common"] as const;

export const CONSOLE_SHELL_MESSAGES = [
    "Command",
    "Health",
    "Impersonate",
    "Invoices",
    "Lifecycle",
    "Nav",
    "NewShop",
    "PanelKit",
    "Plans",
    "Settings",
    "Shortcuts",
    "Site",
    "Tab.live",
    "Theme",
    "Toasts",
] as const;
