import rule from "../rules/star-colour.js";

import { ruleTester } from "./helpers.js";

const tone = (utility) => [{ messageId: "statusTone", data: { utility } }];

ruleTester.run("star-colour", rule, {
    valid: [
        '<Star className="size-4 fill-star text-star" />',
        '<Star className={cn("size-4", active && "fill-star")} />',
        '<Star className="size-4 text-faint hover:text-star" />',
        /** A non-star icon may wear a status colour. */
        '<AlertTriangle className="size-4 text-warning" />',
        /** Muted / foreground tones are fine on an empty star. */
        '<Star className="fill-muted text-muted" />',
    ],
    invalid: [
        { code: '<Star className="size-4 fill-warning text-warning" />', errors: tone("fill-warning") },
        { code: '<Star className="fill-warning-dot text-warning-dot" />', errors: tone("fill-warning-dot") },
        { code: '<Star className={cn("size-4", on && "fill-warning-solid")} />', errors: tone("fill-warning-solid") },
        { code: '<StarIcon className="hover:text-amber-500" />', errors: tone("hover:text-amber-500") },
        { code: "<Icons.StarHalf className={`size-3 text-yellow-400`} />", errors: tone("text-yellow-400") },
    ],
});
