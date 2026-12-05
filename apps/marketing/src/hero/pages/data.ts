import { customers as shopCustomers, products as shopProducts } from "#/mocks/demo-shop";

/**
 * «ولتا»'s catalogue and customers as the hero's pages list them. The first five products and the
 * customers are the dashboard's (`demo-shop.ts`), so a name seen on the dashboard reads the same on
 * every page; the rest fill the lists out to a real shop's first screen. Prices are whole Toman.
 */

export type ProductStatus = "publish" | "draft" | "pending";

export interface CatalogItem {
    name: string;
    sku: string;
    price: number;
    /** The pre-sale price when on sale. */
    compareAt?: number;
    /** Units in stock; 0 is out of stock. */
    stock: number;
    status: ProductStatus;
    created: string;
    updated: string;
    brand: string;
    /** The product photo (`public/art/products/`). */
    art: string;
    favorite?: boolean;
}

const toToman = (rial: number) => rial / 10;

export const catalog: readonly CatalogItem[] = [
    {
        name: shopProducts.phone.name,
        sku: "VLT-IP17P-256-ORG",
        price: toToman(shopProducts.phone.price),
        stock: 24,
        status: "publish",
        created: "امروز",
        updated: "۲ ساعت پیش",
        brand: "اپل",
        art: "/art/products/phone.svg",
        favorite: true,
    },
    {
        name: shopProducts.earbuds.name,
        sku: "VLT-AP4-WHT",
        price: toToman(shopProducts.earbuds.price),
        stock: 12,
        status: "publish",
        created: "دیروز",
        updated: "دیروز",
        brand: "اپل",
        art: "/art/products/earbuds.svg",
        favorite: true,
    },
    {
        name: shopProducts.laptop.name,
        sku: "VLT-ASUS-X1504",
        price: toToman(shopProducts.laptop.price),
        stock: 7,
        status: "publish",
        created: "۳ روز پیش",
        updated: "۵ ساعت پیش",
        brand: "ایسوس",
        art: "/art/products/laptop.svg",
    },
    {
        name: shopProducts.watch.name,
        sku: "VLT-MI-WATCH-S3",
        price: toToman(shopProducts.watch.price),
        stock: shopProducts.watch.stockLeft ?? 3,
        status: "publish",
        created: "۴ روز پیش",
        updated: "دیروز",
        brand: "شیائومی",
        art: "/art/products/watch.svg",
    },
    {
        name: shopProducts.charger.name,
        sku: "VLT-ANK-45W",
        price: toToman(shopProducts.charger.price),
        stock: 46,
        status: "publish",
        created: "۵ روز پیش",
        updated: "۳ روز پیش",
        brand: "انکر",
        art: "/art/products/charger.svg",
    },
    {
        name: "تبلت سامسونگ Tab S9 FE",
        sku: "VLT-SM-X510",
        price: 129_000_000,
        compareAt: 139_000_000,
        stock: 9,
        status: "publish",
        created: "۶ روز پیش",
        updated: "امروز",
        brand: "سامسونگ",
        art: "/art/products/tablet.svg",
    },
    {
        name: "گوشی آیفون ۱۶ ۱۲۸ گیگ",
        sku: "VLT-IP16-128",
        price: 369_000_000,
        stock: 0,
        status: "publish",
        created: "۷ آذر",
        updated: "دیروز",
        brand: "اپل",
        art: "/art/products/iphone.svg",
    },
    {
        name: "پاوربانک ۲۰ هزار شیائومی",
        sku: "VLT-MI-PB20K",
        price: 4_900_000,
        stock: 31,
        status: "publish",
        created: "۵ آذر",
        updated: "۵ آذر",
        brand: "شیائومی",
        art: "/art/products/powerbank.svg",
    },
    {
        name: "ماوس بی‌سیم لاجیتک MX Master 3S",
        sku: "VLT-LOG-MX3S",
        price: 29_500_000,
        stock: 14,
        status: "publish",
        created: "۲ آذر",
        updated: "۴ روز پیش",
        brand: "لاجیتک",
        art: "/art/products/mouse.svg",
    },
    {
        name: "مانیتور ال‌جی ۲۷ اینچ UltraGear",
        sku: "VLT-LG-27GR",
        price: 79_000_000,
        stock: 4,
        status: "draft",
        created: "۲۸ آبان",
        updated: "امروز",
        brand: "ال‌جی",
        art: "/art/products/monitor.svg",
    },
    {
        name: "کیبورد مکانیکی کیکرون K2",
        sku: "VLT-KEY-K2",
        price: 27_900_000,
        stock: 0,
        status: "pending",
        created: "۲۵ آبان",
        updated: "۲ روز پیش",
        brand: "کیکرون",
        art: "/art/products/keyboard.svg",
    },
    {
        name: "کابل USB-C انکر ۱٫۸ متری",
        sku: "VLT-ANK-C18",
        price: 1_850_000,
        stock: 120,
        status: "publish",
        created: "۲۰ آبان",
        updated: "۲۰ آبان",
        brand: "انکر",
        art: "/art/products/cable.svg",
    },
];

export interface Person {
    name: string;
    phone: string;
    city: string;
}

/** The dashboard's customers with their numbers, then a few more. */
export const people = {
    sara: { ...shopCustomers.sara, phone: "0912 345 6789" },
    reza: { ...shopCustomers.reza, phone: "0913 228 4410" },
    negar: { ...shopCustomers.negar, phone: "0917 604 1182" },
    amir: { ...shopCustomers.amir, phone: "0915 770 3361" },
    maryam: { ...shopCustomers.maryam, phone: "0914 512 9087" },
    ali: { ...shopCustomers.ali, phone: "0911 930 2245" },
    zahra: { ...shopCustomers.zahra, phone: "0912 881 0456" },
    hossein: { ...shopCustomers.hossein, phone: "0935 214 7793" },
    kian: { name: "کیان صادقی", phone: "0919 402 3318", city: "تهران" },
    parisa: { name: "پریسا یزدانی", phone: "0938 615 2270", city: "یزد" },
    omid: { name: "امید فرهادی", phone: "0921 337 5841", city: "اهواز" },
    elham: { name: "الهام قاسمی", phone: "0930 118 6624", city: "کرمان" },
} as const satisfies Record<string, Person>;
