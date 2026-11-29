import rule from "../rules/no-raw-spinner-icon.js";

import { ruleTester } from "./helpers.js";

const raw = (name) => [{ messageId: "raw", data: { name } }];

ruleTester.run("no-raw-spinner-icon", rule, {
    valid: [
        'import { Spinner } from "#/components/ui/spinner";',
        'import { Spinner } from "../spinner";',
        'import { Spinner } from "@calibra/panel-kit/spinner";',
        'import { Search, RefreshCw } from "#/icons";',
        /** A name that merely starts with "Loader" is a different icon. */
        'import { LoaderPinwheel } from "lucide-react";',
        /** A `Loader2` from a module that is not an icon set is somebody else's export. */
        'import { Loader2 } from "#/lib/loaders";',
        'import { Loader2 } from "./data-loader";',
        /** Aliasing a non-loader icon to a loader-ish local name is not a loader import. */
        'import { Search as Loader2 } from "#/icons";',
        'import * as Icons from "#/icons"; const x = Icons.Search;',
        "const Icons = { Loader2: 1 }; const x = Icons.Loader2;",
    ],
    invalid: [
        { code: 'import { Loader2 } from "lucide-react";', errors: raw("Loader2") },
        { code: 'import { Loader } from "lucide-react";', errors: raw("Loader") },
        { code: 'import { LoaderCircle } from "lucide-react";', errors: raw("LoaderCircle") },
        { code: 'import { Loader2Icon } from "lucide-react";', errors: raw("Loader2Icon") },
        { code: 'import { LucideLoaderCircle } from "lucide-react";', errors: raw("LucideLoaderCircle") },
        { code: 'import { Search, Loader2 } from "#/icons";', errors: raw("Loader2") },
        { code: 'import { Loader2 as Busy } from "#/icons";', errors: raw("Loader2") },
        { code: 'import { Loader2 } from "@calibra/panel-kit/icons";', errors: raw("Loader2") },
        { code: 'import { Loader2 } from "../icons";', errors: raw("Loader2") },
        { code: 'import { Loader2 } from "../../icons/icons.generated";', errors: raw("Loader2") },
        { code: 'export { Loader2 as Spinner } from "../icons";', errors: raw("Loader2") },
        { code: 'import Loader from "lucide-react/dist/esm/icons/loader-2";', errors: raw("loader-2") },
        {
            code: 'import * as Icons from "#/icons"; const C = Icons.LoaderCircle;',
            errors: raw("LoaderCircle"),
        },
        {
            code: 'import * as Icons from "#/icons"; const el = <Icons.Loader2 className="animate-spin" />;',
            errors: raw("Loader2"),
        },
    ],
});
