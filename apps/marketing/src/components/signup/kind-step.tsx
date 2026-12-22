import { plainButtonClasses } from "#/components/cta/button-classes";
import type { PreviewKind } from "#/content/shop-kinds";
import type { ShopKind } from "#/lib/signup/flow";

import type { StepProps } from "./signup-types";

interface KindStepProps extends StepProps {
    kinds: PreviewKind[];
    /** The kind chosen before, when the visitor came back to change it. */
    chosen: ShopKind | null | undefined;
    /** The tile under the pointer or the focus: the preview tries it on. */
    onPeek: (kind: ShopKind | null) => void;
}

/**
 * What the shop sells: eight tiles, all in view, and a way past them of the same size («چیز دیگر»
 * shows its second photo, because its first is also «خانه و آشپزخانه»'s). A tap answers
 * and moves on. Every tile is a submit button of one form, so it works the same without JavaScript.
 */
export function KindStep({ strings, action, onSubmit, kinds, chosen, onPeek }: KindStepProps) {
    return (
        <form action={action} onSubmit={onSubmit} noValidate>
            <input type="hidden" name="intent" value="kind" />
            <fieldset aria-label={strings.kind.group} className="su-kinds" onPointerLeave={() => onPeek(null)}>
                {kinds.map((kind) => (
                    <button
                        key={kind.key}
                        type="submit"
                        name="shop_kind"
                        value={kind.key}
                        aria-pressed={chosen === kind.key ? true : undefined}
                        onPointerEnter={(event) => {
                            if (event.pointerType === "mouse") onPeek(kind.key);
                        }}
                        onFocus={() => onPeek(kind.key)}
                        onBlur={() => onPeek(null)}
                        className="su-kind mk-focus-ring"
                    >
                        {/* oxlint-disable-next-line nextjs/no-img-element -- the preview's own 2 to 10 KB photo, shared with it so a tap swaps the shelves without a new request */}
                        <img
                            src={kind.products[kind.key === "other" ? 1 : 0]?.photo}
                            alt=""
                            width={56}
                            height={56}
                            decoding="async"
                        />
                        <span>{kind.label}</span>
                    </button>
                ))}
            </fieldset>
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
