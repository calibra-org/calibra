import { BaseTransformer } from "@adonisjs/core/transformers";

import type CustomerAddress from "#models/customer_address";

/**
 * Customer address transformer. Returns the raw stored fields — the storefront looks up label
 * strings on its own side (Pattern 4), so we deliberately do not localize anything here.
 */
export default class CustomerAddressTransformer extends BaseTransformer<CustomerAddress> {
    toObject() {
        return {
            id: this.resource.id,
            kind: this.resource.kind,
            label_kind: this.resource.labelKind ?? null,
            label: this.resource.label,
            first_name: this.resource.firstName,
            last_name: this.resource.lastName,
            company: this.resource.company,
            address_line_1: this.resource.addressLine1,
            address_line_2: this.resource.addressLine2,
            city: this.resource.city,
            city_id: this.resource.cityId === null || this.resource.cityId === undefined ? null : Number(this.resource.cityId),
            region_id:
                this.resource.regionId === null || this.resource.regionId === undefined ? null : Number(this.resource.regionId),
            region_text: this.resource.regionText,
            postcode: this.resource.postcode,
            plaque: this.resource.plaque ?? null,
            unit: this.resource.unit ?? null,
            country: this.resource.country,
            phone: this.resource.phone,
            latitude: this.resource.latitude ?? null,
            longitude: this.resource.longitude ?? null,
            is_default: this.resource.isDefault,
            last_used_at: this.resource.lastUsedAt?.toISO() ?? null,
            attributes: this.resource.attributes ?? {},
            created_at: this.resource.createdAt?.toISO() ?? null,
            updated_at: this.resource.updatedAt?.toISO() ?? null,
        };
    }
}
