/** Shell parts a page can hide while it is mounted. */
export type ShellPart = "mobile-header" | "bottom-nav" | "footer" | "mobile-footer";

/**
 * Hide shell parts for the current page — pure CSS, so it is correct in the server HTML (no flash):
 * the shell parts check `:has([data-shell-hide~="…"])` on `<body>`. The PDP hides the mobile header
 * (it renders its own toolbar) and the bottom nav (its sticky buy bar owns the bottom); the cart
 * hides the bottom nav for its checkout bar. `mobile-footer` drops the marketing footer below `lg`
 * only, for app-like phone screens (the account area, the cart, the category browser).
 *
 * ```tsx
 * <ShellHide parts={["bottom-nav"]} />
 * ```
 */
export function ShellHide({ parts }: { parts: ShellPart[] }) {
    return <span hidden data-shell-hide={parts.join(" ")} />;
}
