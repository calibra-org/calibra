import rule from "../rules/no-native-date-input.js";

import { ruleTester } from "./helpers.js";

const native = (type) => [{ messageId: "native", data: { type } }];

ruleTester.run("no-native-date-input", rule, {
    valid: [
        '<input type="text" />',
        '<Input type="number" />',
        '<input type="search" inputMode="numeric" />',
        /** A dynamic type cannot be read statically. */
        "<Input type={kind} />",
        "<input type={`${kind}`} />",
        /** Not an input: a button labelled "date", a picker that takes a `type` prop of its own. */
        '<button type="button">date</button>',
        '<DatePicker type="time" />',
        '<Inputs type="date" />',
        /** No type at all. */
        "<input />",
    ],
    invalid: [
        { code: '<input type="date" />', errors: native("date") },
        { code: '<input type="datetime-local" />', errors: native("datetime-local") },
        { code: '<Input type="time" dir="ltr" />', errors: native("time") },
        { code: '<input type={"month"} />', errors: native("month") },
        { code: "<Input type={`week`} />", errors: native("week") },
        { code: '<AdornedInput type="date" />', errors: native("date") },
        { code: '<Form.Input type="time" />', errors: native("time") },
        { code: '<input type="Date" />', errors: native("Date") },
    ],
});
