import rule from "../rules/panel-heavy-lazy-boundary.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("panel-heavy-lazy-boundary", rule, {
    valid: [
        'const Chart = dynamic(() => import("#/components/charts/SalesAreaChart"), { ssr: false });',
        'const load = () => import("recharts");',
        'import type { TooltipProps } from "recharts";',
        'import { type Editor } from "@tiptap/react";'.replace("{ type Editor }", "type { Editor }"),
        'export type { Content } from "@tiptap/core";',
        'import { cn } from "@raayti/panel-kit/cn";',
        'import { rechartsTheme } from "#/lib/recharts-theme";',
    ],
    invalid: [
        { code: 'import { AreaChart } from "recharts";', errors: [{ messageId: "forbidden" }] },
        { code: 'import * as R from "recharts/es6";', errors: [{ messageId: "forbidden" }] },
        { code: 'import { useEditor } from "@tiptap/react";', errors: [{ messageId: "forbidden" }] },
        { code: 'import StarterKit from "@tiptap/starter-kit";', errors: [{ messageId: "forbidden" }] },
        { code: 'import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";', errors: [{ messageId: "forbidden" }] },
        { code: 'export { Bar } from "recharts";', errors: [{ messageId: "forbidden" }] },
        { code: 'export * from "@tiptap/pm/state";', errors: [{ messageId: "forbidden" }] },
    ],
});
