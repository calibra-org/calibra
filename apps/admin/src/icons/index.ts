/**
 * Re-export shim → `@calibra/panel-kit/icons`. The icon registry (lucide re-exports + RTL-aware
 * directional aliases) moved into the shared operator-panel package. Loading indicators are the
 * `<Spinner>` component from `#/components/ui/spinner`, not an icon. Existing `#/icons` imports
 * keep resolving through this file unchanged.
 *
 * The directional aliases tag icons with `data-rtl-flip`; the CSS rule that flips them under
 * `dir="rtl"` still lives in each app's `styles/globals.css`.
 */
export * from "@calibra/panel-kit/icons";
