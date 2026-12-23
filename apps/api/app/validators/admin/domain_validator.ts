import vine from "@vinejs/vine";

/** Whatever the merchant pasted; `normalizeDomainInput` finds the host in it and answers in their words. */
export const attachShopDomainValidator = vine.compile(vine.object({ domain: vine.string().trim().minLength(1).maxLength(300) }));
