"use client";

import { useRender } from "@base-ui/react/use-render";
import { type ComponentProps, type ReactNode, useCallback, useState } from "react";

import { cn } from "../lib/cn";
import { Spinner } from "../spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "../tooltip";

import { buttonRank, type ButtonVariants, buttonVariants } from "./button.variants";

export interface ButtonRootProps extends Omit<ComponentProps<"button">, "disabled">, ButtonVariants {
    /**
     * Render the button as another element (Base UI `render` prop) — e.g. `render={<Link href={…} />}`
     * — while keeping the button's styling and attributes. The button's children become the
     * element's children.
     */
    render?: useRender.RenderProp;
    /**
     * Loading state. While true: keeps the rendered width (children stay in DOM but invisible so
     * the button doesn't collapse), overlays a centred {@link Spinner}, sets `aria-busy`, and
     * disables pointer events. Pair this with the async action the click triggers so the operator
     * gets immediate feedback without inventing a parent loading shell.
     */
    isLoading?: boolean;
    /** Disabled state — separated from `isLoading` so a parent can pass either independently. */
    disabled?: boolean;
}

/**
 * Canonical button primitive. Every clickable affordance in the admin renders through this — no
 * inline `<button>` tags in views. Use {@link ButtonVariants} for variant / tone / size; use
 * `isLoading` for async-action feedback (keeps width, doesn't shift layout); use `render` to
 * compose with `<Link>` or any other element while inheriting the styling + a11y attributes.
 */
export function ButtonRoot({
    className,
    variant,
    tone,
    size,
    render,
    isLoading = false,
    disabled = false,
    children,
    type,
    ref,
    ...props
}: ButtonRootProps) {
    const effectiveDisabled = disabled || isLoading;
    /** `data-variant` carries the rank (`primary`, `secondary`, …) for the primary-action audit and e2e. */
    const rank = buttonRank(variant, tone);
    /**
     * With `render` the children pass through unchanged: a spinner overlay inside an arbitrary
     * element (a link, usually) would break its layout, so `isLoading` only sets `aria-busy` there.
     * Without it the children sit in a `contents` span the spinner can hide without a width change.
     */
    return useRender({
        render,
        ref,
        defaultTagName: "button",
        props: {
            ...props,
            "data-slot": "button",
            "data-variant": rank,
            type: render ? type : (type ?? "button"),
            disabled: effectiveDisabled || undefined,
            "aria-busy": isLoading || undefined,
            className: cn(buttonVariants({ variant, tone, size }), !render && isLoading && "relative", className),
            children: render ? (
                children
            ) : (
                <>
                    <span className={cn("contents", isLoading && "invisible")}>{children}</span>
                    {isLoading && (
                        <span className="absolute inset-0 inline-flex items-center justify-center" aria-hidden>
                            <Spinner />
                        </span>
                    )}
                </>
            ),
        },
    });
}
ButtonRoot.displayName = "ButtonRoot";

/**
 * A plain `<a>` for a {@link ButtonRoot} / {@link IconButton} to render as (`render={<Anchor href={…} download />}`)
 * when the target is not an app route (downloads, `tel:` / `sms:`, another origin). The button supplies the
 * content and label, which the a11y lint cannot see through a `render` element, so the check lives here once.
 */
export function Anchor(props: ComponentProps<"a">) {
    // oxlint-disable-next-line jsx-a11y/anchor-has-content -- content and label come from the Button that renders it
    return <a {...props} />;
}

export interface IconButtonProps extends Omit<ButtonRootProps, "size"> {
    /** Required — `IconButton` has no visible label, so screen readers depend on this. It is also the tooltip text. */
    "aria-label": string;
    /** Square size: `icon` 32px (default), `sm` 28px for the top bar, headers and toolbars, `xs` 24px for table rows and inline chips. */
    size?: "icon" | "sm" | "xs";
    /** Show `aria-label` as a hover/focus tooltip. Defaults to `true`; pass `false` where a visible label already sits beside it. */
    tooltip?: boolean;
}

const ICON_SIZE = { icon: "icon", sm: "icon-sm", xs: "icon-xs" } as const;

/**
 * Square button for icon-only affordances: a real square hit area at every size (never the text
 * button's padding collapsed to the glyph), a required `aria-label` that doubles as the tooltip, and
 * quiet ghost styling by default — ghost icons rest muted and lift to the foreground on hover; a `danger` ghost
 * rests muted too and only turns red on hover/focus, so a row of actions doesn't shout.
 */
export function IconButton({
    size = "icon",
    tooltip = true,
    variant = "ghost",
    "aria-label": ariaLabel,
    children,
    className,
    ...props
}: IconButtonProps) {
    const ghost = variant === "ghost";
    const quiet = ghost && (props.tone === undefined || props.tone === "default");
    const quietDanger = ghost && props.tone === "danger";
    const button = (
        <ButtonRoot
            {...props}
            variant={variant}
            size={ICON_SIZE[size]}
            aria-label={ariaLabel}
            className={cn(
                quiet && "text-muted-foreground hover:text-foreground focus-visible:text-foreground",
                quietDanger && "text-muted-foreground hover:bg-danger-subtle hover:text-danger focus-visible:text-danger",
                className,
            )}
        >
            {children}
        </ButtonRoot>
    );
    if (!tooltip) return button;
    return (
        <Tooltip>
            <TooltipTrigger render={button} />
            <TooltipContent>{ariaLabel}</TooltipContent>
        </Tooltip>
    );
}
IconButton.displayName = "IconButton";

export interface ToggleButtonProps extends Omit<ButtonRootProps, "render" | "type"> {
    /** Pressed state (controlled). Sets `aria-pressed` and the selected styling. */
    pressed?: boolean;
    /** Initial pressed state (uncontrolled). */
    defaultPressed?: boolean;
    /** Fired with the next pressed value when the user toggles. */
    onPressedChange?: (pressed: boolean) => void;
    children?: ReactNode;
}

/**
 * Single binary toggle button. Wraps {@link ButtonRoot} with `aria-pressed` and pressed-state
 * styling — used for inline "active / inactive" affordances (favourite, mute, pin, etc.). Built
 * on a plain `<button>` rather than a Base UI primitive because v1.4.1 doesn't expose Toggle,
 * and the surface here is simple enough that the extra dependency wouldn't earn its place.
 */
export function ToggleButton({
    pressed,
    defaultPressed,
    onPressedChange,
    onClick,
    className,
    variant = "outline",
    children,
    ...props
}: ToggleButtonProps) {
    const [uncontrolled, setUncontrolled] = useState(defaultPressed ?? false);
    const isControlled = pressed !== undefined;
    const effectivePressed = isControlled ? pressed : uncontrolled;

    const handleClick = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            onClick?.(event);
            if (event.defaultPrevented) return;
            const next = !effectivePressed;
            if (!isControlled) setUncontrolled(next);
            onPressedChange?.(next);
        },
        [effectivePressed, isControlled, onClick, onPressedChange],
    );

    return (
        <ButtonRoot
            {...props}
            variant={variant}
            aria-pressed={effectivePressed}
            data-state={effectivePressed ? "on" : "off"}
            className={cn(effectivePressed && "border-input bg-selected text-foreground hover:bg-selected", className)}
            onClick={handleClick}
        >
            {children}
        </ButtonRoot>
    );
}
ToggleButton.displayName = "ToggleButton";
