/**
 * Wire fixtures for the SMS gateway adapters, copied from each provider's official docs (and, where
 * marked "live", from a real response to a request with an invalid key, captured 2026-11-29).
 * Phone numbers are masked in the docs; the shapes and field names are verbatim.
 *
 * - Kavenegar: https://kavenegar.com/rest.html
 * - SMS.ir: https://sms.ir/rest-api/ (+ the official IPeCompany/SmsPanelV2.TypeScript SDK)
 * - Ghasedak (gateway API): https://ghasedak.me/docs (+ the official ghasedakapi/ghasedak_sms_node SDK)
 */

export const kavenegarFixtures = {
    sendOk: {
        return: { status: 200, message: "تایید شد" },
        entries: [
            {
                messageid: 8792343,
                message: "خدمات پیام کوتاه کاوه نگار",
                status: 1,
                statustext: "در صف ارسال",
                sender: "10004346",
                receptor: "09*********",
                date: 1356619709,
                cost: 120,
            },
        ],
    },
    lookupOk: {
        return: { status: 200, message: "تایید شد" },
        entries: [
            {
                messageid: 8792343,
                message: "ممنون از ثبت نام شما کد تایید عضویت : 852596 ",
                status: 5,
                statustext: "ارسال به مخابرات",
                sender: "10004346",
                receptor: "09*********",
                date: 1356619709,
                cost: 120,
            },
        ],
    },
    statusOk: {
        return: { status: 200, message: "تایید شد" },
        entries: [{ messageid: 85463238, status: 10, statustext: "رسیده به گیرنده" }],
    },
    accountInfoOk: {
        return: { status: 200, message: "تایید شد" },
        entries: { remaincredit: 1500000, expiredate: 13548889, type: "master" },
    },
    /** live */
    invalidKey: { return: { status: 403, message: "کد شناسائی معتبر نمی باشد " }, entries: null },
    outOfCredit: { return: { status: 418, message: "اعتبار حساب شما کافی نیست" }, entries: null },
    ipRestricted: { return: { status: 429, message: "IP restricted" }, entries: null },
    throttled: { return: { status: 451, message: "too many requests" }, entries: null },
} as const;

export const smsIrFixtures = {
    bulkRequest: {
        lineNumber: 30004505000017,
        messageText: "سرویس پیامکی ایده پردازان با بیش از یک دهه سابقه همراه شماست",
        mobiles: ["00912xxxx677", "0919xxxx904"],
    },
    bulkOk: {
        status: 1,
        message: "موفق",
        data: { packId: "2b99e63c-9bf8-4a21-9bfe-3f72dc1b46f1", messageIds: [86522023, 86522024], cost: 2.0 },
    },
    bulkBlacklisted: { status: 1, message: "موفق", data: { packId: "x", messageIds: [0], cost: 0 } },
    verifyRequest: { mobile: "919xxxx904", templateId: 123456, parameters: [{ name: "Code", value: "12345" }] },
    verifyOk: { status: 1, message: "موفق", data: { messageId: 89545112, cost: 1.0 } },
    reportOk: {
        status: 1,
        message: "موفق",
        data: {
            messageId: 89545112,
            mobile: 912_0000_677,
            messageText: "…",
            sendDateTime: 1628683626,
            lineNumber: 30004505000017,
            cost: 1.0,
            deliveryState: 1,
            deliveryDateTime: 1628683629,
        },
    },
    reportPending: { status: 1, message: "موفق", data: { messageId: 89545112, deliveryState: null } },
    creditOk: { status: 1, message: "موفق", data: 165.3 },
    /** live (HTTP 401) */
    invalidKey: { data: null, status: 10, message: "کلید وب سرویس نامعتبر است" },
    outOfCredit: { data: null, status: 102, message: "اعتبار کافی نیست" },
    templateNotFound: { data: null, status: 113, message: "قالب یافت نشد" },
    throttled: { data: null, status: 20, message: "تعداد درخواست بیش از حد مجاز است" },
} as const;

export const ghasedakFixtures = {
    singleRequest: {
        sendDate: "2024-07-03T07:22:15.842Z",
        lineNumber: "210002100",
        receptor: "09*********",
        message: "test ghasedak",
        clientReferenceId: "1",
        udh: true,
    },
    /** Docs casing (PascalCase). */
    singleOk: {
        Data: {
            Receptor: "09*********",
            LineNumber: "210002100",
            Cost: 1732,
            MessageId: "2387933",
            Message: "test ghasedak",
            SendDate: "2024-07-09T14:01:28.4277539+03:30",
        },
        IsSuccess: true,
        StatusCode: 200,
        Message: "با موفقیت انجام شد",
    },
    otpOk: {
        Data: {
            LineNumber: "10002000200101",
            MessageBody: "…",
            Items: [{ Receptor: "0939*******", Cost: 940, MessageId: "2387934", SendDate: "2024-07-04T06:20:10.856Z" }],
            Cost: 1760,
        },
        IsSuccess: true,
        StatusCode: 200,
        Message: "با موفقیت انجام شد",
    },
    statusOk: {
        Data: [
            {
                MessageId: "2387931",
                ClientReferenceId: "testOldOtp2",
                Message: "…",
                LineNumber: "10002000200101",
                Receptor: "09396387926",
                Status: 5,
                Price: 940,
                SendDate: "2024-07-09T14:01:02.193563",
            },
        ],
        IsSuccess: true,
        StatusCode: 200,
        Message: "با موفقیت انجام شد",
    },
    accountOk: {
        Data: { Credit: 9135538, ExpireDate: "2024-07-16T10:48:21+03:30", Plan: "نقره ای" },
        IsSuccess: true,
        StatusCode: 200,
        Message: "با موفقیت انجام شد",
    },
    /** live (HTTP 401) — note the camelCase the real gateway answers with. */
    invalidKey: { isSuccess: false, statusCode: 401, message: "ApiKey معتبر نمی باشد", data: null },
    outOfCredit: { isSuccess: false, statusCode: 418, message: "اعتبار کافی نیست", data: null },
    paramNotFound: { isSuccess: false, statusCode: 429, message: "پارامتر یافت نشد", data: null },
} as const;
