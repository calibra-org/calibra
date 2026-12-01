import rule from "../rules/no-primary-in-chrome.js";

import { ruleTester } from "./helpers.js";

const chrome = [{ messageId: "chrome" }];

ruleTester.run("no-primary-in-chrome", rule, {
    valid: [
        'const A = () => <Button variant="ghost" size="sm">Customize shop</Button>;',
        "const A = () => <Button>Add</Button>;",
        'const A = () => <IconButton variant="ghost" size="sm" aria-label="Notifications" />;',
        'const c = buttonVariants({ variant: "ghost", size: "sm" });',
        'const A = () => <Button variant="primary" tone="danger">Sign out everywhere</Button>;',
        'const A = () => <Badge variant="primary">3</Badge>;',
    ],
    invalid: [
        { code: 'const A = () => <Button variant="primary">Customize shop</Button>;', errors: chrome },
        { code: 'const A = () => <Button variant="default">Customize shop</Button>;', errors: chrome },
        { code: 'const A = ({ on }) => <Button variant={on ? "primary" : "ghost"}>x</Button>;', errors: chrome },
        /** No overlay exemption in the chrome: the account menu is chrome too. */
        {
            code: 'const A = () => <DropdownMenuContent><Button variant="primary">x</Button></DropdownMenuContent>;',
            errors: chrome,
        },
        { code: 'const c = buttonVariants({ variant: "primary" });', errors: chrome },
    ],
});
