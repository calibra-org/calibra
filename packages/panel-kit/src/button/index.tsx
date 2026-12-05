"use client";

import {
    Anchor,
    ButtonRoot,
    type ButtonRootProps,
    IconButton,
    type IconButtonProps,
    ToggleButton,
    type ToggleButtonProps,
} from "./button.parts";
import { buttonVariants } from "./button.variants";

export type ButtonProps = ButtonRootProps;

/**
 * Convenience alias for {@link ButtonRoot}. Default API for every action in the admin:
 *
 * ```tsx
 * <Button variant="outline" tone="danger" isLoading={mutation.isPending} onClick={…}>
 *   {t("orders.cancel")}
 * </Button>
 * ```
 *
 * For polymorphic rendering (link, anchor, custom element) pass the element as `render`:
 *
 * ```tsx
 * <Button render={<Link href="/orders" />}>{t("nav.orders")}</Button>
 * ```
 */
export const Button = ButtonRoot;

export type { IconButtonProps, ToggleButtonProps };
export { Anchor, ButtonRoot, buttonVariants, IconButton, ToggleButton };
