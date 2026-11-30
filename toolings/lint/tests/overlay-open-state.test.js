import rule from "../rules/overlay-open-state.js";

import { ruleTester } from "./helpers.js";

const alwaysOpen = [{ messageId: "alwaysOpen" }];
const fromPayload = [{ messageId: "fromPayload" }];

ruleTester.run("overlay-open-state", rule, {
    valid: [
        "<Autocomplete.Root open inline grid items={items} />",
        "<Combobox.Root open inline={true} />",
        "<Sheet open={open} onOpenChange={setOpen} />",
        "<Sheet {...overlay.props} title={title} />",
        "<Dialog open={overlay.isOpen} />",
        "<AlertDialog open={confirmOpen === 'trash'} />",
        "<StickyActionBar open={count > 0} />",
        "<Sheet open={state.open} />",
        "<Sheet open={false} />",
        /** Intrinsic HTML elements are not overlays. */
        "<details open />",
        "<details open={draft.items.length > 0} />",
        "<dialog open={x !== null} />",
        /** Other props are none of this rule's business. */
        "<Accordion defaultOpen />",
        "<Sheet modal={x !== null} />",
    ],
    invalid: [
        { code: "<Autocomplete.Root open inline={false} />", errors: [{ messageId: "alwaysOpen" }] },
        { code: "<Sheet open onOpenChange={close} />", errors: alwaysOpen },
        { code: "<Sheet open={true} />", errors: alwaysOpen },
        { code: "{editing ? <AddressEditor key={k} open /> : null}", errors: alwaysOpen },
        { code: "<Dialog.Root open />", errors: alwaysOpen },
        { code: "<Sheet open={alert !== null} />", errors: fromPayload },
        { code: "<Sheet open={alert != null} />", errors: fromPayload },
        { code: "<Sheet open={null !== alert} />", errors: fromPayload },
        { code: "<Sheet open={target !== undefined} />", errors: fromPayload },
        { code: "<Sheet open={Boolean(editing)} />", errors: fromPayload },
        { code: "<Sheet open={!!editing} />", errors: fromPayload },
    ],
});
