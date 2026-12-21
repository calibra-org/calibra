/** An address as the admin's order and sales-invoice forms edit it: plain strings, `""` when blank. */
export interface NewOrderAddress {
    first_name: string;
    last_name: string;
    phone: string;
    address_line_1: string;
    address_line_2: string;
    city: string;
    postcode: string;
    country: string;
}

export const EMPTY_ADDRESS: NewOrderAddress = {
    first_name: "",
    last_name: "",
    phone: "",
    address_line_1: "",
    address_line_2: "",
    city: "",
    postcode: "",
    country: "IR",
};
