import type { CSSProperties, ReactNode } from "react";

import { cn } from "#/lib/cn";
import type { ScriptBeat } from "#/lib/in-view-script";

import { ScriptStage } from "./script-stage";

/** The stage's fixed block size per breakpoint, in px: CLS stays 0 whatever the shot does. */
export interface ShotHeights {
    /** ≥ 1024. */
    lg: number;
    /** 768–1023; defaults to `lg`. */
    md?: number;
    /** < 768, the single-card restyle. */
    sm: number;
}

interface ShotStageProps {
    /** The shot itself: DOM at its true (admin or storefront) size. Decorative: hidden and inert. */
    children: ReactNode;
    heights: ShotHeights;
    /** A card that overlaps the shot, kept outside the mask so it stays crisp. */
    floating?: ReactNode;
    /** `shot`: a 1344-wide chapter panel; `card`: the DM storefront card (360 wide, radius 24). */
    variant?: "shot" | "card";
    /** `both` (default): bottom + inline-end dissolve; `bottom`: the bottom only. */
    fade?: "both" | "bottom";
    /** Which piece is the single card under 768: the masked shot (default) or the floating card. */
    mobileFocus?: "shot" | "float";
    /**
     * From 1024 up, the top band (in px from the panel's top) that stays clear of the side fade: a
     * shot whose acting controls sit in its top bar at the inline end (the Composer's «انتشار», the
     * orders header's buttons) keeps them legible instead of dissolving them.
     */
    clearTop?: number;
    /** The shot's in-view script (ascending, ≤ 5 s). Omit for a still shot (no island hydrates). */
    beats?: readonly ScriptBeat[];
    /** The beat at which the shot's `[data-flip]` pieces reorder and glide (WAAPI FLIP). */
    flipOn?: string;
    /** Extra classes for the stage root, which is also the script's state root. */
    className?: string;
    /** Extra classes for the panel (the shot's paper). */
    panelClassName?: string;
}

/**
 * The product-shot stage every chapter and the DM section share (PLAN §3.3, §4 P4.4; styles in
 * `styles/shot.css`): a fixed-height stage whose panel dissolves through composite masks (300px off
 * the bottom, 400px off the inline end, open-bottom radius), carries the static lit corner, and
 * offers a floating-card slot outside the mask. Under 768 it keeps the shot's own single-card
 * restyle at a fixed height with a short bottom fade.
 *
 * The stage is decoration (`aria-hidden`, `inert`): the section's heading and copy say what it
 * shows. With `beats` its root is the in-view script's state root (`ScriptStage`, the only part
 * that hydrates); without them it is plain server markup.
 */
export function ShotStage({
    children,
    heights,
    floating,
    variant = "shot",
    fade = "both",
    mobileFocus = "shot",
    clearTop,
    beats,
    flipOn,
    className,
    panelClassName,
}: ShotStageProps) {
    const style = {
        "--shot-h": `${heights.lg}px`,
        "--shot-h-md": `${heights.md ?? heights.lg}px`,
        "--shot-h-sm": `${heights.sm}px`,
        ...(clearTop === undefined ? {} : { "--shot-clear-top": `${clearTop}px` }),
    } as CSSProperties;
    const props = {
        className: cn("mk-shot-stage", className),
        style,
        "data-variant": variant,
        "data-fade": variant === "card" ? "bottom" : fade,
        "data-mobile": mobileFocus,
        "data-clear-top": clearTop === undefined ? undefined : "",
        "aria-hidden": true,
        inert: true,
    } as const;
    const body = (
        <>
            <div className="mk-shot-mask">
                <div className={cn("mk-shot-panel", panelClassName)}>
                    {children}
                    <span className="mk-shot-edge" />
                </div>
            </div>
            {floating === undefined ? null : (
                <div className="mk-shot-float">
                    {floating}
                    <span className="mk-shot-edge" />
                </div>
            )}
        </>
    );
    return beats === undefined ? (
        <div {...props}>{body}</div>
    ) : (
        <ScriptStage beats={beats} flipOn={flipOn} {...props}>
            {body}
        </ScriptStage>
    );
}
