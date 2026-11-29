# Iranian PSP sandbox verification

Recorded on 2026-11-29 from a network outside Iran with `node ace payments:sandbox-check <code>` (`apps/api/commands/payments_sandbox_check.ts`), which drives the production provider classes over the real network. The raw bodies below are the fixtures in `apps/api/tests/helpers/psp_sandbox_recordings.ts`. To re-run them (needs internet access to the PSP hosts, so never in CI):

```sh
cd apps/api
node ace payments:sandbox-check zarinpal --refund       # request → pay → verify ×2 → inquiry → reverse ×2 → inquiry
node ace payments:sandbox-check zarinpal --unit=toman
node ace payments:sandbox-check zarinpal --outcome=cancel
node ace payments:sandbox-check zibal [--outcome=cancel]
node ace payments:sandbox-check payir | idpay --api-key=… | nextpay --api-key=…   # see "blocked" below
PSP_SANDBOX_LIVE=1 node ace test --files tests/unit/payments/psp_sandbox_live.spec.ts
```

Exit code `0` = passed, `1` = our mapping disagreed with the PSP, `2` = blocked (unreachable, no public key, or a page that needs a person).

## Status

| PSP | `metadata.status` | Sandbox round trip | What it verified / what blocked it |
| --- | --- | --- | --- |
| ZarinPal | **live** | passed (rial, toman, cancel, reverse) | request, headless StartPay (OK + NOK), callback parse, verify `100` → `101`, inquiry `IN_BANK`/`VERIFIED`/`REVERSED`, full refund via `reverse.json` and its idempotent retry. GraphQL `AddRefund` (partial / late refunds) has **no sandbox** — implemented from the official SDK and docs, see "Live merchant checklist". |
| Zibal | **live** | passed (success, cancel) | request with test merchant `zibal`, headless start page, callback parse, verify `100` → `201`, inquiry statuses `-1`/`2`/`1`/`3`, unknown trackId `203`. Refunds are a separate Zibal service — not integrated. |
| Pay.ir | stub | blocked | `pay.ir` does not resolve outside Iran: public resolvers answer SERVFAIL ("No Reachable Authority at delegation pay.ir"); the docs list error `-25` "service unavailable in your country". Implemented from the archived v1 docs; sandbox = `api: "test"`. Re-run `payments:sandbox-check payir` from an Iranian network to go live. |
| IDPay | stub | blocked | `api.idpay.ir` serves a TLS certificate that expired on 2025-05-27 (Certum DV, `*.idpay.ir`); certificate-checking clients cannot connect, and the docs site is down too (IDPay's licence was suspended in 2024). Sandbox (`X-SANDBOX: 1`) still needs a real merchant API key — no public one exists. Implemented from the archived v1.1 docs. |
| NextPay | stub | blocked | No public sandbox or test key. A live probe confirmed the token endpoint accepts JSON and reads `api_key` from it: the docs' example key answers `{"code":-39,"trans_id":null}` ("api key does not exist"). Implemented from nextpay.org/nx/docs; going live means a real-money round trip with a merchant key, then `refund_request` within 20 minutes. |

## Mismatches found and fixed

- **ZarinPal error envelope**: errors arrive as HTTP **401** (`-50`, `-51`, `-61`) or **422** (`-9`, `-54`) with `data: {}` — an empty *object*, not `[]`. The old parser treated `{}` as a success payload, so inquiry errors mapped to `unknown`. Empty objects are now "no data".
- **ZarinPal inquiry of an unknown authority** answers a Laravel validation body, `{"message":"Invalid authority. (and 1 more error)","errors":{"authority":["Invalid authority.","-54"]}}` — the numeric code is now dug out of the validation array → `not_found` (reconcile fails the attempt instead of waiting).
- **ZarinPal NOK leaves inquiry at `IN_BANK`**, not `FAILED`, so reconcile correctly waits until the payment page has expired before verifying.
- **ZarinPal verify codes** `-53` (other merchant's session) and `-55` (not found) now map to `not_found`; `-9` stays `error`.
- **ZarinPal toman**: `currency: "IRT"` makes `amount` toman (page shows ×10 rial) and verify must send the same toman figure — a rial figure answers `-50`. The existing mapping already did this; now pinned by a test.
- **Zibal sandbox verify returns `refNumber: null` and `cardNumber: null`**, and `201` (already verified) returns no fields at all. Without a fallback every Zibal payment would fail with `verify_missing_reference`; the reference now falls back to the `trackId` (production `refNumber` still wins).
- **Zibal cancel** (`success=0&status=3`) is reported as `cancelled`, not a generic failure.
- **Stub capabilities were wrong**: IDPay, Pay.ir and Zibal advertised refunds; none of their gateway APIs has a refund endpoint. They now advertise `refunds: false`.

## Recorded exchanges

### ZarinPal (`sandbox.zarinpal.com`, any UUID merchant)

```text
POST /pg/v4/payment/request.json {"merchant_id":"4a830dcc-…","amount":15000,"currency":"IRR","callback_url":"https://example.com/calibra-sandbox-callback","description":"Calibra sandbox check","metadata":{"order_id":"sbx-1795944787949"}}
← 200 {"data":{"authority":"S000000000000000000000000000000oo8zw","fee":1000,"fee_type":"Merchant","code":100,"message":"Success"},"errors":[]}
GET  /pg/StartPay/S000…oo8zw ← 200 static page; "پرداخت" links to /pg/verify/<id>/?status=OK, "انصراف" to ?status=NOK
GET  /pg/verify/jl6z8tn/?status=OK ← 302 Location: https://example.com/calibra-sandbox-callback?Authority=S000…oo8zw&Status=OK
POST /pg/v4/payment/verify.json {"merchant_id":"…","amount":15000,"authority":"S000…oo8zw"}
← 200 {"data":{"wages":null,"code":100,"message":"Paid","card_hash":"0866A6EA…37EFE7","card_pan":"999999******9999","ref_id":26424201,"fee_type":"Merchant","fee":1000,"shaparak_fee":1200,"order_id":"sbx-1795944787949"},"errors":[]}
POST verify.json (again) ← 200 {"data":{…,"code":101,"message":"Verified",…same ref_id…}}
POST inquiry.json ← 200 {"data":{"status":"VERIFIED","code":100,"message":"Success"},"errors":[]}
POST reverse.json {"merchant_id":"…","authority":"S000…oo8zw"} ← 200 {"data":{"code":100,"message":"Reversed"},"errors":[]}
POST reverse.json (again) ← 401 {"data":{},"errors":{"message":"Session is not in success status.","code":-61,"validations":[]}}
POST inquiry.json ← 200 {"data":{"status":"REVERSED","code":100,"message":"Success"},"errors":[]}
```

Errors and other paths:

```text
NOK callback → inquiry ← 200 {"data":{"status":"IN_BANK",…}}; verify ← 401 {"data":{},"errors":{"message":"Session is not valid, session is not active paid try.","code":-51,"validations":[]}}
verify with a rial amount on an IRT payment ← 401 {"data":{},"errors":{"message":"Session is not valid, amounts values is not the same.","code":-50,"validations":[]}}
verify unknown authority ← 422 {"data":{},"errors":{"message":"Invalid authority.","code":-54,"validations":[]}}
verify malformed authority ← 422 {"data":{},"errors":{"message":"The authority must be 36 characters.","code":-9,"validations":[]}}
inquiry unknown authority ← 422 {"message":"Invalid authority. (and 1 more error)","errors":{"authority":["Invalid authority.","-54"]}}
request merchant_id "not-a-uuid" ← 422 {"data":{},"errors":{"message":"The merchant id must be at least 36 characters.","code":-9,"validations":[]}}
request amount 500 ← 422 {…"The amount must be at least 1000.","code":-9…}
request without callback_url ← 422 {…"The callback url field is required.","code":-9…}
POST https://next.zarinpal.com/api/v4/graphql/ with a bad bearer ← 401 {"data":null,"errors":[{"readable_code":"UNAUTHORIZED","message":"invalid access token or data","fa_message":"خطای اهراز هویت","data":[]}]}
POST https://sandbox.zarinpal.com/api/v4/graphql/ ← 301 to the docs (no GraphQL sandbox)
```

### Zibal (`gateway.zibal.ir`, merchant `zibal`)

```text
POST /v1/request {"merchant":"zibal","amount":15000,"callbackUrl":"https://example.com/calibra-sandbox-callback","description":"Calibra sandbox check","orderId":"sbx-1795944809347"}
← 200 {"message":"success","result":100,"trackId":4943885151}
GET  /start/4943885151 (Referer required) ← 200 static page; pay → /redirect/<id>, cancel → /redirect/<id>?cancel=1
GET  /redirect/6b0bf16a… ← 302 Location: https://example.com/calibra-sandbox-callback?success=1&status=2&trackId=4943885151&orderId=sbx-1795944809347
POST /v1/verify {"merchant":"zibal","trackId":4943885151}
← 200 {"message":"success","result":100,"refNumber":null,"paidAt":"2026-11-29T13:03:30.552000","status":1,"amount":15000,"orderId":"sbx-1795944809347","description":"Calibra sandbox check","multiplexingInfos":[],"cardNumber":null}
POST /v1/verify (again) ← 200 {"message":"previously verifed","result":201}
POST /v1/inquiry ← 200 {"message":"success","result":100,"refNumber":null,"paidAt":"…","verifiedAt":"2026-11-29T13:03:30.622000","status":1,"amount":15000,…,"cardNumber":"-","iban":"-","wage":0,"shaparakFee":2000,"createdAt":"…"}
```

```text
cancel → Location: …?success=0&status=3&trackId=4943885229&orderId=…; verify ← 200 {"message":"transaction failed","result":202}; inquiry status 3
before payment: inquiry status -1; after payment, before verify: inquiry status 2
verify unknown trackId ← 200 {"message":"trackId not found","result":203}; inquiry unknown ← 400 same body
request bad merchant ← 200 {"message":"invalid merchant","result":104}; amount 500 ← {"message":"amount<1000 IRR","result":105}; no callback ← {"message":"callBackUrl is required","result":140}
```

### Pay.ir / IDPay / NextPay

```text
POST https://pay.ir/pg/send {"api":"test",…} → transport error (curl: Could not resolve host: pay.ir; DoH: Status 2, "No Reachable Authority at delegation pay.ir")
POST https://api.idpay.ir/v1.1/payment → TLS error: certificate has expired (notAfter=May 27 13:52:13 2025 GMT)
POST https://nextpay.org/nx/gateway/token {"api_key":"b11ee9c3-d23d-414e-8b6e-f2370baac97b",…} ← 200 {"code":-39,"trans_id":null}
POST https://nextpay.org/nx/gateway/token (form, api_key=test) ← 200 {"code":-20,"trans_id":null}
```

## Zarinpal refunds

| Case | Path | Verified |
| --- | --- | --- |
| Full amount, nothing refunded yet, within 30 min of payment | `POST /pg/v4/payment/reverse.json` — instant, no fee | sandbox ✓ (incl. retry: `-61` + inquiry `REVERSED` → treated as already refunded) |
| Partial, after 30 min, or reverse refused (`-60` bank, `-62` server IP not pinned, `-63` window over) | GraphQL `Session(reference_id)` → `AddRefund(session_id, amount [rial], description, method CARD/PAYA, reason CUSTOMER_REQUEST)` with `Authorization: Bearer <access_token>` | **not verifiable** — no GraphQL sandbox; only the `UNAUTHORIZED` error shape was observed |

Engine side (`PaymentService.refund`): every successful refund is appended to the attempt's `gateway_payload.refunds` ledger with the refund key `refund-<order_refunds.id>`; the same key never reaches the PSP twice; the ledger sum bounds partial refunds (`refund_exceeds_captured`); gateways without partial refunds refuse anything but the full amount (`partial_refunds_unsupported`). For a GraphQL refund whose response was lost, the provider looks for its `calibra:<key>` marker in the terminal's latest refunds (`GetRefunds`, needs the `terminal_id` setting) before creating another.

### Live merchant checklist (before relying on GraphQL refunds)

1. Generate an access token in the ZarinPal panel, set `access_token` (+ `terminal_id`) on the gateway.
2. Pay a small real order, wait > 30 minutes, refund part of it from the admin; confirm the `Session(reference_id:)` lookup returns the session and `AddRefund` returns an id. Note the actual `timeline.refund_status` vocabulary (the code treats `DONE` as refunded, `FAILED`/`REJECTED` as failed, anything else as pending).
3. Confirm `GetRefunds(terminal_id:)` exposes `description` (the dedupe marker) — marked `TODO(live-merchant)` in `zarinpal_provider.ts`.
4. Confirm `reverse.json` works from the production server IP (pin it on the terminal, else `-62`).
