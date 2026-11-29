import type { ComponentProps } from "react";

import { Loader2 } from "../icons";

import { type SpinnerVariants, spinnerVariants } from "./spinner.variants";

export interface SpinnerProps extends Omit<ComponentProps<"svg">, "size">, SpinnerVariants {}

/**
 * Inline loading indicator. Tier-2 primitive used as the loading-state affordance for every other
 * primitive (Button isLoading, Combobox search-in-flight, Toast loading, Pagination fetching,
 * Dialog body skeleton, …). Honours `prefers-reduced-motion`.
 *
 * This is the only place the raw loader glyph is rendered — the `calibra/no-raw-spinner-icon` lint
 * rule blocks importing `Loader` / `Loader2` / `LoaderCircle` anywhere else in the operator panels.
 */
export function Spinner({ size, className, ...props }: SpinnerProps) {
    return <Loader2 data-slot="spinner" aria-hidden className={spinnerVariants({ size, class: className })} {...props} />;
}
Spinner.displayName = "Spinner";
