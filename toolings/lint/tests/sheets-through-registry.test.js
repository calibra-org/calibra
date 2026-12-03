import rule from "../rules/sheets-through-registry.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("sheets-through-registry", rule, {
    valid: [
        /** Content inside a registered sheet renders the frame and parts, never a root. */
        `import { SheetFrame } from "#/lib/sheets";
         const Body = () => <SheetFrame title="Deal">body</SheetFrame>;`,
        `import { SheetHeader, SheetTitle, SheetFooter } from "#/components/ui/sheet";
         const Head = () => <SheetHeader><SheetTitle>Deal</SheetTitle></SheetHeader>;`,
        /** Mounting a declared sheet's host. */
        `import { dealSheet } from "./deal-sheet-definition";
         const Page = () => <dealSheet.Host />;`,
        /** A same-named component from somewhere else is not the primitive. */
        `import { Sheet } from "./spreadsheet";
         const View = () => <Sheet open />;`,
        /** Type-only imports never render. */
        `import type { SheetContentProps } from "#/components/ui/sheet";
         type P = SheetContentProps;`,
        `import { type Sheet as SheetType } from "@raayti/panel-kit/sheet";
         const View = () => <div />;`,
        /** Dialogs stay local overlays. */
        `import { Dialog } from "#/components/ui/dialog";
         const View = ({ open }) => <Dialog open={open} />;`,
    ],
    invalid: [
        {
            code: `import { SheetRoot, SheetContent } from "#/components/ui/sheet";
                   const Edit = ({ open, onClose }) => (
                       <SheetRoot open={open} onOpenChange={onClose}><SheetContent side="end">x</SheetContent></SheetRoot>
                   );`,
            errors: [
                { messageId: "localSheet", data: { name: "SheetRoot" } },
                { messageId: "localSheet", data: { name: "SheetContent" } },
            ],
        },
        {
            code: `import { Sheet } from "@raayti/panel-kit/sheet";
                   const Edit = ({ open }) => <Sheet open={open} title="Edit">body</Sheet>;`,
            errors: [{ messageId: "localSheet", data: { name: "Sheet" } }],
        },
        {
            code: `import { Sheet as Drawer } from "@raayti/panel-kit";
                   const Edit = ({ editing }) => <Drawer open={editing !== null}>body</Drawer>;`,
            errors: [{ messageId: "localSheet", data: { name: "Drawer" } }],
        },
        {
            code: `import * as ui from "#/components/ui/sheet";
                   const Edit = ({ open }) => <ui.SheetRoot open={open} />;`,
            errors: [{ messageId: "localSheet", data: { name: "ui.SheetRoot" } }],
        },
        {
            code: `import { createSheetSystem } from "@raayti/panel-kit/sheets";`,
            errors: [{ messageId: "directSystem" }],
        },
    ],
});
