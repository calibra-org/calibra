import rule from "../rules/disabled-says-why.js";

import { ruleTester } from "./helpers.js";

const BUTTON = 'import { Button, IconButton, ToggleButton } from "#/components/ui/button";';
const jsx = (element) => `${BUTTON} const el = ${element};`;
const silent = (name = "Button") => [{ messageId: "silent", data: { name } }];

ruleTester.run("disabled-says-why", rule, {
    valid: [
        jsx("<Button onClick={save}>Save</Button>"),
        jsx("<Button disabledReason={name === '' ? t('enterName') : undefined}>Save</Button>"),
        jsx("<Button disabled={create.isPending}>Cancel</Button>"),
        jsx("<Button disabled={list.isFetchingNextPage}>More</Button>"),
        jsx("<Button disabled={state?.isSaving === true}>Discard</Button>"),
        jsx("<Button disabled={busy !== null}>Decline</Button>"),
        jsx('<Button disabled={pendingAction === "create"}>Create</Button>'),
        jsx("<Button disabled={rollbackingId !== null}>Undo</Button>"),
        jsx("<Button disabled={startLoading || previewLoading}>Back</Button>"),
        jsx("<Button disabled={dirty && update.isPending}>Save</Button>"),
        jsx("<IconButton aria-label='x' disabled={ctx.isMarkingCompleted(order.id)} />"),
        jsx("<Button disabled={(saving as boolean)}>Save</Button>"),
        jsx("<Button disabled={false}>Save</Button>"),
        /** Both: the request in flight stays plain, the condition is a reason. */
        jsx("<Button disabled={busy} disabledReason={reason}>Save</Button>"),
        /** Fields and other components are not buttons. */
        jsx("<Input disabled={name === ''} />"),
        /** Somebody else's Button. */
        'import { Button } from "./button"; const el = <Button disabled={x} />;',
    ],
    invalid: [
        { code: jsx("<Button disabled>Save</Button>"), errors: silent() },
        { code: jsx("<Button disabled={true}>Save</Button>"), errors: silent() },
        { code: jsx("<Button disabled={name === ''}>Save</Button>"), errors: silent() },
        { code: jsx("<Button disabled={!dirty}>Save</Button>"), errors: silent() },
        /** A forwarded prop hides the condition from the reader too. */
        { code: jsx("<Button disabled={disabled}>Save</Button>"), errors: silent() },
        /** Mixed: only one half is in flight. */
        { code: jsx("<Button disabled={create.isPending || name === ''}>Save</Button>"), errors: silent() },
        { code: jsx("<Button disabled={busy === null}>Stop</Button>"), errors: silent() },
        { code: jsx("<Button disabled={!isPending}>Stop</Button>"), errors: silent() },
        /** A reason beside a silent condition still leaves that condition unexplained. */
        { code: jsx("<Button disabled={!dirty} disabledReason={slugReason}>Save</Button>"), errors: silent() },
        { code: jsx("<IconButton aria-label='x' disabled={row.is_fallback} />"), errors: silent("IconButton") },
        { code: jsx("<ToggleButton disabled={!canPin}>Pin</ToggleButton>"), errors: silent("ToggleButton") },
        {
            code: 'import { Button as Action } from "@raayti/panel-kit"; const el = <Action disabled={x} />;',
            errors: silent(),
        },
        {
            code: 'import * as Kit from "@raayti/panel-kit/button"; const el = <Kit.IconButton aria-label="x" disabled={x} />;',
            errors: silent("IconButton"),
        },
    ],
});
