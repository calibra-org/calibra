/**
 * PSP responses recorded verbatim from the public sandboxes on 2026-11-29 with
 * `node ace payments:sandbox-check <code> --json` (and the follow-up probes listed in
 * `docs/payments/psp-sandbox-results.md`). Sandbox data only — nothing here is a real card or
 * merchant. `status` is the HTTP status the PSP answered with; providers must read business
 * outcomes from 2xx and 4xx bodies alike.
 *
 * IDPay / Pay.ir / NextPay could not be round-tripped (unreachable or no public sandbox key);
 * their fixtures below are the docs' own example bodies and are labelled as such.
 */
export interface Recorded {
    status: number;
    body: unknown;
}

export const zarinpalRecorded = {
    requestOk: {
        status: 200,
        body: {
            data: {
                authority: "S000000000000000000000000000000oo8zw",
                fee: 1000,
                fee_type: "Merchant",
                code: 100,
                message: "Success",
            },
            errors: [],
        },
    },
    requestBadMerchant: {
        status: 422,
        body: { data: {}, errors: { message: "The merchant id must be at least 36 characters.", code: -9, validations: [] } },
    },
    requestAmountTooLow: {
        status: 422,
        body: { data: {}, errors: { message: "The amount must be at least 1000.", code: -9, validations: [] } },
    },
    callbackOk: { Authority: "S000000000000000000000000000000oo8zw", Status: "OK" },
    callbackNok: { Authority: "S000000000000000000000000000000rr765", Status: "NOK" },
    verifyPaid: {
        status: 200,
        body: {
            data: {
                wages: null,
                code: 100,
                message: "Paid",
                card_hash: "0866A6EAEA5CB085E4CF6EF19296BF19647552DD5F96F1E530DB3AE61837EFE7",
                card_pan: "999999******9999",
                ref_id: 26424201,
                fee_type: "Merchant",
                fee: 1000,
                shaparak_fee: 1200,
                order_id: "sbx-1795944787949",
            },
            errors: [],
        },
    },
    verifyAgain: {
        status: 200,
        body: {
            data: {
                wages: null,
                code: 101,
                message: "Verified",
                card_hash: "0866A6EAEA5CB085E4CF6EF19296BF19647552DD5F96F1E530DB3AE61837EFE7",
                card_pan: "999999******9999",
                ref_id: 26424201,
                fee_type: "Merchant",
                fee: 1000,
                shaparak_fee: 1200,
                order_id: "sbx-1795944787949",
            },
            errors: [],
        },
    },
    verifyAmountMismatch: {
        status: 401,
        body: {
            data: {},
            errors: { message: "Session is not valid, amounts values is not the same.", code: -50, validations: [] },
        },
    },
    verifyNotPaid: {
        status: 401,
        body: {
            data: {},
            errors: { message: "Session is not valid, session is not active paid try.", code: -51, validations: [] },
        },
    },
    verifyUnknownAuthority: {
        status: 422,
        body: { data: {}, errors: { message: "Invalid authority.", code: -54, validations: [] } },
    },
    verifyMalformedAuthority: {
        status: 422,
        body: { data: {}, errors: { message: "The authority must be 36 characters.", code: -9, validations: [] } },
    },
    inquiryInBank: { status: 200, body: { data: { status: "IN_BANK", code: 100, message: "Success" }, errors: [] } },
    inquiryPaid: { status: 200, body: { data: { status: "PAID", code: 100, message: "Success" }, errors: [] } },
    inquiryVerified: { status: 200, body: { data: { status: "VERIFIED", code: 100, message: "Success" }, errors: [] } },
    inquiryReversed: { status: 200, body: { data: { status: "REVERSED", code: 100, message: "Success" }, errors: [] } },
    inquiryUnknownAuthority: {
        status: 422,
        body: { message: "Invalid authority. (and 1 more error)", errors: { authority: ["Invalid authority.", "-54"] } },
    },
    reverseOk: { status: 200, body: { data: { code: 100, message: "Reversed" }, errors: [] } },
    reverseAgain: {
        status: 401,
        body: { data: {}, errors: { message: "Session is not in success status.", code: -61, validations: [] } },
    },
    /** Docs example (reverse.html) — cannot be provoked in the sandbox. */
    reverseExpired: {
        status: 401,
        body: { data: {}, errors: { message: "Maximum time for reverse this session is expired.", code: -63, validations: [] } },
    },
    /** Observed from next.zarinpal.com with an invalid bearer token. */
    graphqlUnauthorized: {
        status: 401,
        body: {
            data: null,
            errors: [
                {
                    readable_code: "UNAUTHORIZED",
                    message: "invalid access token or data",
                    fa_message: "خطای اهراز هویت",
                    data: [],
                },
            ],
        },
    },
} satisfies Record<string, Recorded | Record<string, string>>;

export const zibalRecorded = {
    requestOk: { status: 200, body: { message: "success", result: 100, trackId: 4943885151 } },
    requestBadMerchant: { status: 200, body: { message: "invalid merchant", result: 104 } },
    requestAmountTooLow: { status: 200, body: { message: "amount<1000 IRR", result: 105 } },
    requestNoCallback: { status: 200, body: { message: "callBackUrl is required", result: 140 } },
    callbackOk: { success: "1", status: "2", trackId: "4943885151", orderId: "sbx-1795944809347" },
    callbackCancelled: { success: "0", status: "3", trackId: "4943885229", orderId: "sbx-1795944811545" },
    verifyPaid: {
        status: 200,
        body: {
            message: "success",
            result: 100,
            refNumber: null,
            paidAt: "2026-11-29T13:03:30.552000",
            status: 1,
            amount: 15000,
            orderId: "sbx-1795944809347",
            description: "Calibra sandbox check",
            multiplexingInfos: [],
            cardNumber: null,
        },
    },
    verifyAgain: { status: 200, body: { message: "previously verifed", result: 201 } },
    verifyFailed: { status: 200, body: { message: "transaction failed", result: 202 } },
    verifyUnknown: { status: 200, body: { message: "trackId not found", result: 203 } },
    inquiryWaiting: {
        status: 200,
        body: {
            message: "success",
            result: 100,
            refNumber: null,
            paidAt: null,
            verifiedAt: null,
            status: -1,
            amount: 15000,
            orderId: "cal-1795944082632",
            description: "t",
            cardNumber: "-",
            iban: "-",
            multiplexingInfos: [],
            wage: 0,
            shaparakFee: 2000,
            createdAt: "2026-11-29T12:51:23.711000",
        },
    },
    inquiryPaidUnverified: {
        status: 200,
        body: {
            message: "success",
            result: 100,
            refNumber: null,
            paidAt: "2026-11-29T12:51:33.817000",
            verifiedAt: null,
            status: 2,
            amount: 15000,
            orderId: "cal-1795944092711",
            description: "t",
            cardNumber: "-",
            iban: "-",
            multiplexingInfos: [],
            wage: 0,
            shaparakFee: 2000,
            createdAt: "2026-11-29T12:51:33.655000",
        },
    },
    inquiryVerified: {
        status: 200,
        body: {
            message: "success",
            result: 100,
            refNumber: null,
            paidAt: "2026-11-29T13:03:30.552000",
            verifiedAt: "2026-11-29T13:03:30.622000",
            status: 1,
            amount: 15000,
            orderId: "sbx-1795944809347",
            description: "Calibra sandbox check",
            cardNumber: "-",
            iban: "-",
            multiplexingInfos: [],
            wage: 0,
            shaparakFee: 2000,
            createdAt: "2026-11-29T13:03:30.404000",
        },
    },
    inquiryCancelled: {
        status: 200,
        body: {
            message: "success",
            result: 100,
            refNumber: null,
            paidAt: null,
            verifiedAt: null,
            status: 3,
            amount: 15000,
            orderId: "sbx-1795944811545",
            description: "Calibra sandbox check",
            cardNumber: "-",
            iban: "-",
            multiplexingInfos: [],
            wage: 0,
            shaparakFee: 2000,
            createdAt: "2026-11-29T13:03:32.484000",
        },
    },
    inquiryUnknown: { status: 400, body: { message: "trackId not found", result: 203 } },
} satisfies Record<string, Recorded | Record<string, string>>;

/** NextPay — observed live: the docs' example api_key is rejected (`-39` api key does not exist). */
export const nextpayRecorded = {
    tokenUnknownKey: { status: 200, body: { code: -39, trans_id: null } },
    /** Docs examples (nextpay.org/nx/docs) — no sandbox to record from. */
    tokenOk: { status: 200, body: { code: -1, trans_id: "f7c07568-c6d1-4bee-87b1-4a9e5ed2e4c1" } },
    verifyPaid: {
        status: 200,
        body: {
            code: 0,
            amount: 74250,
            order_id: "85NX85s427",
            card_holder: "5022-29**-****-5020",
            customer_phone: "09121234567",
            Shaparak_Ref_Id: "141196584609",
            custom: {},
            created_at: "1397-01-01 14:16:17",
        },
    },
    refundOk: { status: 200, body: { code: -90, amount: 74250, order_id: "85NX85s427", card_holder: "5022-29**-****-5020" } },
} satisfies Record<string, Recorded>;

/** IDPay v1.1 docs examples — the service's TLS certificate has been expired since 2025-05-27. */
export const idpayDocs = {
    createOk: {
        status: 201,
        body: { id: "d2e353189823079e1e4181772cff5292", link: "https://idpay.ir/p/ws-sandbox/d2e353189823079e1e4181772cff5292" },
    },
    error: { status: 406, body: { error_code: 32, error_message: "شماره سفارش `order_id` نباید خالی باشد." } },
    verifyOk: {
        status: 200,
        body: {
            status: "100",
            track_id: "10012",
            id: "d2e353189823079e1e4181772cff5292",
            order_id: "101",
            amount: "10000",
            date: "1546288200",
            payment: {
                track_id: "888001",
                amount: "10000",
                card_no: "123456******1234",
                hashed_card_no: "E59FA6241C94B8836E3D03120DF33E80FD988888BBA0A122240C2E7D23B48295",
                date: "1546288500",
            },
            verify: { date: "1546288800" },
        },
    },
} satisfies Record<string, Recorded>;

/** Pay.ir docs examples — pay.ir does not resolve outside Iran. */
export const payirDocs = {
    sendOk: { status: 200, body: { status: 1, token: "abc123token" } },
    verifyOk: {
        status: 200,
        body: {
            status: 1,
            amount: "15000",
            transId: "4545454",
            factorNumber: "1001",
            mobile: "",
            description: "",
            cardNumber: "603799******1234",
            message: "OK",
        },
    },
    verifyUnpaid: {
        status: 422,
        body: { status: 0, errorCode: -15, errorMessage: "امکان وریفای وجود ندارد. این تراکنش پرداخت نشده است" },
    },
} satisfies Record<string, Recorded>;
