import rule from "../rules/single-primary-action.js";

import { ruleTester } from "./helpers.js";

const multiple = { messageId: "multiple" };
const deprecated = { messageId: "deprecatedDefault" };

ruleTester.run("single-primary-action", rule, {
    valid: [
        /** One primary per module. */
        'const A = () => <Button variant="primary">Save</Button>;',
        /** Bare buttons are secondary now; any number is fine. */
        'const A = () => <><Button>One</Button><Button>Two</Button><Button size="sm">Three</Button></>;',
        'const A = () => <><Button variant="primary">Add</Button><Button variant="outline">Export</Button><Button variant="ghost">More</Button></>;',
        /** A dialog / sheet confirm is its own scope. */
        'const A = () => <><Button variant="primary">Add</Button><DialogFooter><Button variant="primary">Create</Button></DialogFooter></>;',
        'const A = () => <><Button variant="primary">Add</Button><SheetContent><SheetFooter><Button variant="primary">Save</Button></SheetFooter></SheetContent></>;',
        'const A = () => <><Button variant="primary">Add</Button><Sheet footer={<Button variant="primary">Save</Button>} /></>;',
        'const A = () => <><Button variant="primary">Add</Button><Popover.Popup><Button variant="primary" size="xs">Apply</Button></Popover.Popup></>;',
        'const A = () => <><Button variant="primary">Add</Button><PopoverTrigger render={<Button variant="primary">Open</Button>} /></>;',
        'const A = () => <><Button variant="primary">Add</Button><AlertDialogFooter><Button variant="primary">Yes</Button></AlertDialogFooter></>;',
        /** A toned fill is a confirm, not the page primary. */
        'const A = () => <><Button variant="primary">Add</Button><Button variant="primary" tone="danger">Delete</Button></>;',
        'const A = () => <><Button variant="primary">Add</Button><Button variant="destructive">Delete</Button></>;',
        /** A conditional counts once. */
        'const A = ({ idle }) => <Button variant={idle ? "primary" : "outline"}>Add</Button>;',
        /** Two modules with one primary each are two views. */
        'export const B = () => <Button variant="primary">Only one here</Button>;',
        /** Badges are not buttons. */
        'const A = () => <><Button variant="primary">Add</Button><Badge variant="primary">3</Badge></>;',
        /** An unknown variant expression is left to the runtime audit. */
        'const A = ({ v }) => <><Button variant="primary">Add</Button><Button variant={v}>Maybe</Button></>;',
        'const cls = buttonVariants({ variant: "ghost", size: "sm" }); const A = () => <Button variant="primary">Add</Button>;',
    ],
    invalid: [
        {
            code: 'const A = () => <><Button variant="primary">Add</Button><Button variant="primary">Save</Button></>;',
            errors: [multiple],
        },
        {
            code: 'const A = () => <><Button variant="primary">A</Button><IconButton variant="primary" aria-label="b" /><Button variant="primary">C</Button></>;',
            errors: [multiple, multiple],
        },
        {
            code: 'const A = ({ on }) => <><Button variant="primary">Add</Button><Button variant={on ? "primary" : "outline"}>Day</Button></>;',
            errors: [multiple],
        },
        {
            code: 'const a = buttonVariants({ variant: "primary" }); const A = () => <Button variant="primary">Add</Button>;',
            errors: [multiple],
        },
        /** A non-literal tone may be undefined, so it can still render as the primary. */
        {
            code: 'const A = ({ t }) => <><Button variant="primary">Add</Button><Button variant="primary" tone={t}>Go</Button></>;',
            errors: [multiple],
        },
        {
            code: 'const A = () => <Button variant="default">Save</Button>;',
            output: 'const A = () => <Button variant="primary">Save</Button>;',
            errors: [deprecated],
        },
        {
            code: 'const A = ({ dirty }) => <Button variant={dirty ? "outline" : "default"}>Edit</Button>;',
            output: 'const A = ({ dirty }) => <Button variant={dirty ? "outline" : "primary"}>Edit</Button>;',
            errors: [deprecated],
        },
        {
            code: 'const c = buttonVariants({ variant: "default" });',
            output: 'const c = buttonVariants({ variant: "primary" });',
            errors: [deprecated],
        },
    ],
});
