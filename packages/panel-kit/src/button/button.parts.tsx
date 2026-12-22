"use client";

import { useRender } from "@base-ui/react/use-render";
import { type ComponentProps, type ReactNode, useCallback, useId, useState } from "react";

import { cn } from "../lib/cn";
import { Spinner } from "../spinner";
import { Tooltip, TooltipContent, TooltipTrigger, useTapTooltip } from "../tooltip";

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
    /**
     * Disabled state — separated from `isLoading` so a parent can pass either independently. A silent
     * `disabled` is only for a request in flight or a self-evident end (previous / next at the last
     * page); anything the person could act on or wonder about says why through {@link disabledReason}.
     */
    disabled?: boolean;
    /**
     * Why the button cannot be used right now («ابتدا نام را وارد کنید»). A non-empty reason makes the
     * button unavailable by itself (no separate `disabled`) and shows as its tooltip on hover, on
     * keyboard focus and on tap; `null` / `undefined` / `""` leaves the button as it is. The button
     * then carries `aria-disabled` instead of the native attribute, so it can still be pointed at and
     * focused, but it never clicks, opens or submits. `isLoading` wins: a busy button shows no reason.
     */
    disabledReason?: ReactNode;
}

/** What {@link BaseButton} takes beyond the public props. */
interface BaseButtonProps extends Omit<ButtonRootProps, "disabledReason"> {
    /** Unavailable with a reason: the disabled look and behaviour, still reachable by pointer and focus. */
    blocked?: boolean;
    /** Text for assistive tech, linked through `aria-describedby`; used only while {@link blocked}. */
    reason?: ReactNode;
}

/** True when a reason has something to show. */
function hasReason(reason: ReactNode): boolean {
    return reason !== undefined && reason !== null && reason !== "" && typeof reason !== "boolean";
}

/** Class tokens that answer the pointer or an open popup; a blocked button shows none of them. */
const INTERACTIVE_TOKEN = /(?:^|:)(?:hover|active|data-\[popup-open\]):/;

/** The class list without its hover, pressed and popup-open looks. */
function restingClasses(className: string): string {
    return className
        .split(/\s+/)
        .filter((token) => !INTERACTIVE_TOKEN.test(token))
        .join(" ");
}

/** The props without their event handlers: a natively disabled button fires none, and neither may a blocked one. */
function withoutHandlers<TProps extends object>(props: TProps): TProps {
    return Object.fromEntries(Object.entries(props).filter(([key]) => !/^on[A-Z]/.test(key))) as TProps;
}

/** The button element itself; {@link ButtonRoot} adds the reason tooltip around it. */
function BaseButton({
    className,
    variant,
    tone,
    size,
    render,
    isLoading = false,
    disabled = false,
    blocked = false,
    reason,
    children,
    type,
    ref,
    "aria-describedby": describedBy,
    ...props
}: BaseButtonProps) {
    const reasonId = useId();
    const effectiveDisabled = !blocked && (disabled || isLoading);
    /** `data-variant` carries the rank (`primary`, `secondary`, …) for the primary-action audit and e2e. */
    const rank = buttonRank(variant, tone);
    /** An unavailable link is no link: a blocked button drops `render` and stays a plain `<button>`. */
    const element = blocked ? undefined : render;
    const classes = cn(buttonVariants({ variant, tone, size }), !element && isLoading && "relative", className);
    /**
     * With `render` the children pass through unchanged: a spinner overlay inside an arbitrary
     * element (a link, usually) would break its layout, so `isLoading` only sets `aria-busy` there.
     * Without it the children sit in a `contents` span the spinner can hide without a width change.
     */
    return useRender({
        render: element,
        ref,
        defaultTagName: "button",
        props: {
            ...props,
            "data-slot": "button",
            "data-variant": rank,
            type: element ? type : (type ?? "button"),
            disabled: effectiveDisabled || undefined,
            ...(blocked && { "aria-disabled": true }),
            "aria-busy": isLoading || undefined,
            "aria-describedby": blocked ? [describedBy, reasonId].filter(Boolean).join(" ") : describedBy,
            className: blocked ? restingClasses(classes) : classes,
            children: element ? (
                children
            ) : (
                <>
                    <span className={cn("contents", isLoading && "invisible")}>{children}</span>
                    {isLoading && (
                        <span className="absolute inset-0 inline-flex items-center justify-center" aria-hidden>
                            <Spinner />
                        </span>
                    )}
                    {blocked && (
                        <span id={reasonId} hidden>
                            {reason}
                        </span>
                    )}
                </>
            ),
        },
    });
}

interface ExplainedButtonProps extends ButtonRootProps {
    /** The label tooltip of an icon-only button; a reason sits under it, in the same tooltip. */
    hint?: ReactNode;
}

/**
 * A button with one tooltip that holds its hint, its reason, or both. The tree is the same whether or
 * not there is a reason right now, so a button that gains or loses one keeps its element and its focus.
 */
function ExplainedButton({ hint, disabledReason, ...props }: ExplainedButtonProps) {
    const { open, onOpenChange, openFrom } = useTapTooltip();
    const blocked = hasReason(disabledReason) && props.isLoading !== true;
    const unavailable = !blocked && (props.disabled === true || props.isLoading === true);

    /**
     * Stops the click before it reaches a row, a trigger or the form (Enter in a field clicks the
     * default button too), and shows the reason: a tap has neither hover nor visible focus to open it.
     */
    const refuse = (event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        openFrom(event);
    };

    /** Pressing a natively disabled button leaves focus where it was (a field, an editor's selection); so does this. */
    const keepFocus = (event: React.MouseEvent<HTMLButtonElement>) => event.preventDefault();

    return (
        <Tooltip open={open} onOpenChange={onOpenChange} disabled={unavailable || (!blocked && hint === undefined)}>
            <TooltipTrigger
                closeOnClick={!blocked}
                render={
                    blocked ? (
                        <BaseButton
                            {...withoutHandlers(props)}
                            blocked
                            reason={disabledReason}
                            onMouseDown={keepFocus}
                            onClick={refuse}
                        />
                    ) : (
                        <BaseButton {...props} />
                    )
                }
            />
            <TooltipContent className={cn(blocked && "max-w-64 whitespace-normal text-start leading-relaxed")}>
                {blocked && hint !== undefined ? (
                    <>
                        <span className="block font-medium">{hint}</span>
                        <span className="block">{disabledReason}</span>
                    </>
                ) : blocked ? (
                    disabledReason
                ) : (
                    hint
                )}
            </TooltipContent>
        </Tooltip>
    );
}

/**
 * Canonical button primitive. Every clickable affordance in the admin renders through this — no
 * inline `<button>` tags in views. Use {@link ButtonVariants} for variant / tone / size; use
 * `isLoading` for async-action feedback (keeps width, doesn't shift layout); use `render` to
 * compose with `<Link>` or any other element while inheriting the styling + a11y attributes; use
 * `disabledReason` when the action is unavailable for a reason the person should know.
 */
export function ButtonRoot(props: ButtonRootProps) {
    /** Keyed on the prop being passed, not on its value: see {@link ExplainedButton} on focus. */
    return "disabledReason" in props ? <ExplainedButton {...props} /> : <BaseButton {...props} />;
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
    /**
     * The hover/focus tooltip. `true` (default) shows `aria-label`; `false` shows none, for where a visible
     * label already sits beside it; content replaces the label (a name with its shortcut).
     */
    tooltip?: ReactNode;
}

const ICON_SIZE = { icon: "icon", sm: "icon-sm", xs: "icon-xs" } as const;

/**
 * Square button for icon-only affordances: a real square hit area at every size (never the text
 * button's padding collapsed to the glyph), a required `aria-label` that doubles as the tooltip, and
 * quiet ghost styling by default — ghost icons rest muted and lift to the foreground on hover; a `danger` ghost
 * rests muted too and only turns red on hover/focus, so a row of actions doesn't shout. A
 * `disabledReason` shows under the label in the same tooltip.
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
    const shared: ButtonRootProps = {
        ...props,
        variant,
        size: ICON_SIZE[size],
        "aria-label": ariaLabel,
        className: cn(
            quiet && "text-muted-foreground hover:text-foreground focus-visible:text-foreground",
            quietDanger && "text-muted-foreground hover:bg-danger-subtle hover:text-danger focus-visible:text-danger",
            className,
        ),
        children,
    };
    if (tooltip === false) return <ButtonRoot {...shared} />;
    return <ExplainedButton {...shared} hint={tooltip === true ? ariaLabel : tooltip} />;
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
