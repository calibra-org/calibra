import { test } from "@japa/runner";

import { ADDRESS_BOOK_LIMIT } from "#controllers/account/addresses_controller";
import Customer from "#models/customer";
import CustomerAddress from "#models/customer_address";
import Region from "#models/region";
import User from "#models/user";
import { truncatePhase03Tables } from "#tests/helpers/db";

async function createShopper(email: string, phone = "+989121112233") {
    const user = await User.create({ email, passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
    const customer = await Customer.create({
        userId: user.id,
        firstName: "مریم",
        lastName: "رضایی",
        phone,
        countryDefault: "IR",
    });
    return { user, customer };
}

/** Tehran province + one of its seeded cities (the system seed loads Iran's cities). */
async function tehranWithCity(): Promise<{ province: Region; city: Region }> {
    const province = await Region.findByOrFail("code", "IR-24");
    const city = await Region.query().where("parent_id", Number(province.id)).firstOrFail();
    return { province, city };
}

function homeAddress(regionId: number, overrides: Record<string, unknown> = {}) {
    return {
        label_kind: "home",
        address_line_1: "خیابان ولیعصر، کوچه یاس",
        city: "تهران",
        region_id: regionId,
        postcode: "1965843311",
        plaque: "۱۲",
        unit: "3",
        country: "IR",
        ...overrides,
    };
}

test.group("Address book — fields, defaults and limits", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("unauthenticated requests are 401", async ({ client }) => {
        (await client.get("/api/v1/account/addresses")).assertStatus(401);
        (await client.post("/api/v1/account/addresses").json({})).assertStatus(401);
        (await client.post("/api/v1/account/addresses/1/default")).assertStatus(401);
    });

    test("saves label, plaque, unit, city and map seam; recipient defaults to the owner", async ({ client, assert }) => {
        const { user } = await createShopper("book-fields@calibra.dev");
        const { province, city } = await tehranWithCity();

        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { city: null, city_id: Number(city.id), latitude: 35.7, longitude: 51.4 }));

        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.equal(data.kind, "shipping");
        assert.equal(data.label_kind, "home");
        assert.equal(data.plaque, "12");
        assert.equal(data.unit, "3");
        assert.equal(data.city_id, Number(city.id));
        assert.isString(data.city);
        assert.isAbove(data.city.length, 0);
        assert.equal(data.latitude, 35.7);
        assert.equal(data.first_name, "مریم");
        assert.equal(data.last_name, "رضایی");
        assert.equal(data.phone, "+989121112233");
        assert.isTrue(data.is_default, "the first address becomes the default");
    });

    test("a different recipient can be given", async ({ client, assert }) => {
        const { user } = await createShopper("book-recipient@calibra.dev");
        const { province } = await tehranWithCity();
        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { first_name: "علی", last_name: "کریمی", phone: "۰۹۳۵۱۲۳۴۵۶۷" }));
        response.assertStatus(201);
        assert.equal(response.body().data.first_name, "علی");
        assert.equal(response.body().data.phone, "+989351234567");
    });

    test("a city outside the chosen province is refused", async ({ client, assert }) => {
        const { user } = await createShopper("book-city@calibra.dev");
        const { province } = await tehranWithCity();
        const isfahan = await Region.findByOrFail("code", "IR-10");
        const elsewhere = await Region.query().where("parent_id", Number(isfahan.id)).firstOrFail();
        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { city_id: Number(elsewhere.id) }));
        response.assertStatus(422);
        assert.equal(response.body().errors[0].field, "city_id");
    });

    test("postcode and phone errors come back in the request's language", async ({ client, assert }) => {
        const { user } = await createShopper("book-errors@calibra.dev");
        const { province } = await tehranWithCity();

        const fa = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .header("Accept-Language", "fa")
            .json(homeAddress(Number(province.id), { postcode: "12345" }));
        fa.assertStatus(422);
        const faPostcode = fa.body().errors.find((e: { field: string }) => e.field === "postcode");
        assert.include(faPostcode.message, "کد پستی");

        const en = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .header("Accept-Language", "en")
            .json(homeAddress(Number(province.id), { postcode: "12345" }));
        assert.include(en.body().errors.find((e: { field: string }) => e.field === "postcode").message, "postal code");

        const phone = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .header("Accept-Language", "en")
            .json(homeAddress(Number(province.id), { phone: "02188776655" }));
        phone.assertStatus(422);
        assert.equal(phone.body().errors[0].field, "phone");
        assert.include(phone.body().errors[0].message, "mobile");
    });

    test("saving an exact duplicate returns the existing address with 200", async ({ client, assert }) => {
        const { user } = await createShopper("book-dupe@calibra.dev");
        const { province } = await tehranWithCity();
        const first = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id)));
        first.assertStatus(201);
        const again = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id)));
        again.assertStatus(200);
        again.assertAgainstApiSpec();
        assert.equal(Number(again.body().data.id), Number(first.body().data.id));
        assert.lengthOf(await CustomerAddress.all(), 1);
    });

    test(`refuses a ${ADDRESS_BOOK_LIMIT + 1}th address`, async ({ client, assert }) => {
        const { user, customer } = await createShopper("book-limit@calibra.dev");
        const { province } = await tehranWithCity();
        await CustomerAddress.createMany(
            Array.from({ length: ADDRESS_BOOK_LIMIT }, (_, i) => ({
                customerId: customer.id,
                kind: "shipping",
                firstName: "A",
                lastName: "B",
                addressLine1: `خیابان ${i}`,
                city: "تهران",
                regionId: province.id,
                postcode: "1965843311",
                country: "IR",
                phone: "+989121112233",
                isDefault: i === 0,
            })),
        );
        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .header("Accept-Language", "en")
            .json(homeAddress(Number(province.id)));
        response.assertStatus(422);
        assert.equal(response.body().errors[0].code, "E_ADDRESS_LIMIT_REACHED");
    });

    test("set-default moves the default and lists it first; another shopper gets 404", async ({ client, assert }) => {
        const { user } = await createShopper("book-default@calibra.dev");
        const { user: other } = await createShopper("book-default-other@calibra.dev", "+989129998877");
        const { province } = await tehranWithCity();
        const home = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id)));
        const work = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { label_kind: "work", address_line_1: "میدان ونک، برج" }));
        assert.isFalse(work.body().data.is_default);

        const forbidden = await client
            .post(`/api/v1/account/addresses/${work.body().data.id}/default`)
            .withGuard("api")
            .loginAs(other);
        forbidden.assertStatus(404);

        const response = await client
            .post(`/api/v1/account/addresses/${work.body().data.id}/default`)
            .withGuard("api")
            .loginAs(user);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.isTrue(response.body().data.is_default);

        const list = await client.get("/api/v1/account/addresses").withGuard("api").loginAs(user);
        list.assertAgainstApiSpec();
        const rows = list.body().data as Array<{ id: number; is_default: boolean }>;
        assert.equal(Number(rows[0]!.id), Number(work.body().data.id));
        assert.isFalse(rows.find((r) => Number(r.id) === Number(home.body().data.id))!.is_default);
    });

    test("another shopper cannot update or delete my address", async ({ client }) => {
        const { user } = await createShopper("book-owner@calibra.dev");
        const { user: other } = await createShopper("book-intruder@calibra.dev", "+989120001122");
        const { province } = await tehranWithCity();
        const created = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id)));
        const id = created.body().data.id;
        (
            await client
                .patch(`/api/v1/account/addresses/${id}`)
                .withGuard("api")
                .loginAs(other)
                .json({ country: "IR", plaque: "1" })
        ).assertStatus(404);
        (await client.delete(`/api/v1/account/addresses/${id}`).withGuard("api").loginAs(other)).assertStatus(404);
    });

    test("patch updates plaque, unit and label", async ({ client, assert }) => {
        const { user } = await createShopper("book-patch@calibra.dev");
        const { province } = await tehranWithCity();
        const created = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id)));
        const response = await client
            .patch(`/api/v1/account/addresses/${created.body().data.id}`)
            .withGuard("api")
            .loginAs(user)
            .json({ country: "IR", plaque: "40", unit: "۷", label_kind: "other", label: "خانهٔ مادر" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.plaque, "40");
        assert.equal(response.body().data.unit, "7");
        assert.equal(response.body().data.label, "خانهٔ مادر");
    });
});

test.group("Address book — 'I'm the recipient' and optional plaque", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("saves an address without a plaque or unit", async ({ client, assert }) => {
        const { user } = await createShopper("no-plaque@calibra.dev");
        const { province } = await tehranWithCity();
        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { plaque: null, unit: null }));
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        assert.isNull(response.body().data.plaque);
        assert.isNull(response.body().data.unit);

        const {
            plaque: _plaque,
            unit: _unit,
            ...omitted
        } = homeAddress(Number(province.id), {
            address_line_1: "خیابان انقلاب، کوچه دوم",
        });
        const second = await client.post("/api/v1/account/addresses").withGuard("api").loginAs(user).json(omitted);
        second.assertStatus(201);
        assert.isNull(second.body().data.plaque);
    });

    test("recipient_is_self fills the recipient from the profile, ignoring a different supplied name", async ({
        client,
        assert,
    }) => {
        const { user } = await createShopper("self@calibra.dev");
        const { province } = await tehranWithCity();
        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { recipient_is_self: true, first_name: "دیگری", phone: "09350000000" }));
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.equal(data.first_name, "مریم");
        assert.equal(data.last_name, "رضایی");
        assert.equal(data.phone, "+989121112233");
    });

    test("a nameless profile takes the supplied name once and stores it on the customer", async ({ client, assert }) => {
        const { user, customer } = await createShopper("nameless@calibra.dev");
        customer.firstName = "";
        customer.lastName = "";
        await customer.save();
        const { province } = await tehranWithCity();

        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { recipient_is_self: true, first_name: "سارا", last_name: "کاظمی" }));
        response.assertStatus(201);
        assert.equal(response.body().data.first_name, "سارا");
        assert.equal(response.body().data.phone, "+989121112233");

        await customer.refresh();
        assert.equal(customer.firstName, "سارا");
        assert.equal(customer.lastName, "کاظمی");

        /** From now on the profile name wins; nothing has to be asked again. */
        const next = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { recipient_is_self: true, address_line_1: "خیابان آزادی، کوچه دوم" }));
        next.assertStatus(201);
        assert.equal(next.body().data.first_name, "سارا");
        assert.equal(next.body().data.last_name, "کاظمی");
    });

    test("a nameless profile with no name supplied is refused with a translated error", async ({ client, assert }) => {
        const { user, customer } = await createShopper("nameless-refused@calibra.dev");
        customer.firstName = "";
        customer.lastName = "";
        await customer.save();
        const { province } = await tehranWithCity();

        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .header("Accept-Language", "fa")
            .json(homeAddress(Number(province.id), { recipient_is_self: true }));
        response.assertStatus(422);
        response.assertAgainstApiSpec();
        const errors = response.body().errors as Array<{ field: string; rule: string; message: string }>;
        const first = errors.filter((error) => error.field === "first_name");
        assert.lengthOf(first, 1);
        assert.equal(first[0].rule, "self_required");
        assert.include(first[0].message, "نام خودتان");
        await customer.refresh();
        assert.equal(customer.firstName, "");
    });

    test("another recipient still needs a name and mobile", async ({ client, assert }) => {
        const { user } = await createShopper("other-recipient@calibra.dev");
        const { province } = await tehranWithCity();
        const response = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { recipient_is_self: false, first_name: "علی", last_name: "", phone: "" }));
        response.assertStatus(422);
        const fields = (response.body().errors as Array<{ field: string }>).map((error) => error.field);
        assert.include(fields, "last_name");
        assert.include(fields, "phone");

        const ok = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(
                homeAddress(Number(province.id), {
                    recipient_is_self: false,
                    first_name: "علی",
                    last_name: "کریمی",
                    phone: "09351234567",
                }),
            );
        ok.assertStatus(201);
        assert.equal(ok.body().data.first_name, "علی");
        assert.equal(ok.body().data.phone, "+989351234567");
    });

    test("patch with recipient_is_self switches the recipient back to the owner", async ({ client, assert }) => {
        const { user } = await createShopper("patch-self@calibra.dev");
        const { province } = await tehranWithCity();
        const created = await client
            .post("/api/v1/account/addresses")
            .withGuard("api")
            .loginAs(user)
            .json(homeAddress(Number(province.id), { first_name: "علی", last_name: "کریمی", phone: "09351234567" }));
        const id = created.body().data.id;
        const response = await client
            .patch(`/api/v1/account/addresses/${id}`)
            .withGuard("api")
            .loginAs(user)
            .json({ country: "IR", recipient_is_self: true });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.first_name, "مریم");
        assert.equal(response.body().data.phone, "+989121112233");
    });
});
