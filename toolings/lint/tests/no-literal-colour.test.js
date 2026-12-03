import rule from "../rules/no-literal-colour.js";

import { ruleTester } from "./helpers.js";

const named = (utility) => [{ messageId: "namedColour", data: { utility } }];
const literal = (utility) => [{ messageId: "literal", data: { utility } }];

ruleTester.run("no-literal-colour", rule, {
    valid: [
        '<div className="shadow-[0_0_0_9999px_hsl(var(--scrim))] ring-2 ring-on-scrim-edge" />',
        '<div className="bg-gradient-to-t from-scrim-strong to-transparent text-on-scrim" />',
        '<span className="bg-[hsl(var(--warning-dot,var(--warning)))]" />',
        '<p className="whitespace-nowrap text-foreground" />',
        /** A mask gradient is alpha, not colour, and is not a utility class. */
        "const mask = `linear-gradient(to right, transparent, #000 12px)`;",
        /** Text that only looks like a hex is no class. */
        'const label = "Refund #1004";',
        '<div className="w-1/2 bg-control-thumb" />',
    ],
    invalid: [
        {
            code: '<div className="pointer-events-none shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]" />',
            errors: literal("shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"),
        },
        { code: '<div className="bg-[#7a5cff]" />', errors: literal("bg-[#7a5cff]") },
        {
            code: '<div className="[box-shadow:0_0_0_1px_hsl(240_5%_50%)]" />',
            errors: literal("[box-shadow:0_0_0_1px_hsl(240_5%_50%)]"),
        },
        { code: '<div className="bg-gradient-to-t from-black/70 to-transparent" />', errors: named("from-black/70") },
        { code: '<Badge className="w-fit bg-success text-white" />', errors: named("text-white") },
        { code: '<div className={cn("ring-2", on && "ring-white/80")} />', errors: named("ring-white/80") },
        { code: '<div className="hover:bg-black" />', errors: named("hover:bg-black") },
    ],
});
