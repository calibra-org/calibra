import rule from "../rules/no-fa-tracking.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("no-fa-tracking", rule, {
    valid: [
        '<h1 className="text-mk-display-1 font-semibold text-balance" />',
        /** `tracking-normal` resets inherited spacing to 0, which is what Persian wants. */
        '<p className="tracking-normal normal-case text-start" />',
        "<span style={{ letterSpacing: 0 }} />",
        '<span style={{ letterSpacing: "normal", lineHeight: 1.9 }} />',
        'const style = { letterSpacing: "0em" };',
        /** Words in prose and partial tokens against an interpolation are not classes. */
        'const copy = "tracking number 4821309755";',
        "const c = `tracking-${size} p-2`;",
    ],
    invalid: [
        { code: '<h1 className="tracking-tight text-5xl" />', errors: [{ messageId: "tracking" }] },
        { code: '<p className="md:tracking-[0.02em]" />', errors: [{ messageId: "tracking" }] },
        { code: '<p className="[letter-spacing:-0.01em]" />', errors: [{ messageId: "tracking" }] },
        { code: '<span className="uppercase text-xs" />', errors: [{ messageId: "latinOnly" }] },
        {
            code: '<p className="text-justify hover:capitalize" />',
            errors: [{ messageId: "latinOnly" }, { messageId: "latinOnly" }],
        },
        { code: '<span style={{ letterSpacing: "-0.02em" }} />', errors: [{ messageId: "style" }] },
        { code: "<span style={{ letterSpacing: 1 }} />", errors: [{ messageId: "style" }] },
        { code: "const style = { letterSpacing: spacing };", errors: [{ messageId: "style" }] },
        { code: "const c = `p-2 tracking-wide ${extra}`;", errors: [{ messageId: "tracking" }] },
    ],
});
