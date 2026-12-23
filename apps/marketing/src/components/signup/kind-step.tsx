import type { MouseEvent } from "react";

import { plainButtonClasses } from "#/components/cta/button-classes";
import type { PreviewKind } from "#/content/shop-kinds";
import { Check } from "#/icons";
import type { ShopKind } from "#/lib/signup/flow";
import { shopArt } from "#/mocks/signup-preview/shop-art";

import type { StepProps } from "./signup-types";

interface KindStepProps extends StepProps {
    kinds: PreviewKind[];
    /** The chosen tile, now or before the visitor came back to change it. */
    chosen: ShopKind | null | undefined;
    /** A tile was chosen on a screen with room for the preview, which dresses as it. */
    onPick: (kind: ShopKind) => void;
}

/** From this width the preview stands beside the question, so a choice is looked at before it is taken. */
const BESIDE = "(min-width: 1024px)";

/**
 * What the shop sells: eight tiles, all in view, each with its shop's own banner art. With the preview
 * beside them a tap chooses and «ادامه» moves on; on a phone, where nothing would change in view, the
 * tap itself moves on. Every tile is a submit button of one form, so without JavaScript a tap moves on
 * at every width.
 */
export function KindStep({ strings, action, onSubmit, kinds, chosen, onPick }: KindStepProps) {
    const pick = (event: MouseEvent, kind: ShopKind) => {
        if (!window.matchMedia(BESIDE).matches) return;
        event.preventDefault();
        onPick(kind);
    };
    return (
        <form action={action} onSubmit={onSubmit} noValidate>
            <input type="hidden" name="intent" value="kind" />
            <fieldset aria-label={strings.kind.group} className="su-kinds">
                {kinds.map((kind) => (
                    <button
                        key={kind.key}
                        type="submit"
                        name="shop_kind"
                        value={kind.key}
                        aria-pressed={chosen === kind.key}
                        onClick={(event) => pick(event, kind.key)}
                        className="su-kind mk-focus-ring"
                    >
                        {/* oxlint-disable-next-line nextjs/no-img-element -- the preview's own 10 KB banner art, shared with it so a choice needs no new request */}
                        <img src={shopArt(kind.key, "tile-1")} alt="" width={64} height={64} decoding="async" />
                        <span>{kind.label}</span>
                        <Check aria-hidden="true" strokeWidth={3} />
                    </button>
                ))}
            </fieldset>
            <div className="su-next">
                <button
                    type="submit"
                    name="shop_kind"
                    value={chosen ?? ""}
                    aria-disabled={chosen ? undefined : true}
                    aria-describedby={chosen ? undefined : "signup-kind-first"}
                    onClick={(event) => {
                        if (!chosen) event.preventDefault();
                    }}
                    className={`${plainButtonClasses({ size: "xl" })} w-full`}
                >
                    {strings.kind.next}
                </button>
                {chosen ? null : (
                    <span id="signup-kind-first" role="tooltip">
                        {strings.kind.first}
                    </span>
                )}
            </div>
            <button
                type="submit"
                name="shop_kind"
                value=""
                className={`${plainButtonClasses({ variant: "secondary", size: "xl" })} mt-3 w-full`}
            >
                {strings.kind.skip}
            </button>
        </form>
    );
}
