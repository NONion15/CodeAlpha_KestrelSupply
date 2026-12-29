import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../src/app.mjs";
import { migrate } from "../src/db/migrate.mjs";
import { seed } from "../src/db/seed.mjs";
import { pool, query } from "../src/db/pool.mjs";

process.env.NODE_ENV = "test";

const app = createApp();
const testEmail = `test.${Date.now()}@kestrel.local`;
let seededPenId = null;
let initialPenStock = null;

test.before(async () => {
  await migrate();
  await seed();
  const { rows } = await query(
    `SELECT id, stock_qty FROM products WHERE slug = 'monolith-pen'`
  );
  seededPenId = Number(rows[0].id);
  initialPenStock = rows[0].stock_qty;
});

test.after(async () => {
  const userRes = await query(`SELECT id FROM users WHERE email = $1`, [testEmail]);
  if (userRes.rows[0]) {
    const uid = userRes.rows[0].id;
    await query(`DELETE FROM orders WHERE user_id = $1`, [uid]);
    await query(`DELETE FROM users WHERE id = $1`, [uid]);
  }
  if (seededPenId && initialPenStock !== null) {
    await query(`UPDATE products SET stock_qty = $1 WHERE id = $2`, [
      initialPenStock,
      seededPenId,
    ]);
  }
  await pool.end();
});

test("GET /api/health confirms PostgreSQL connectivity", async () => {
  const res = await request(app).get("/api/health").expect(200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.database, "connected");
});

test("Catalog endpoints support listing, filtering, sorting, and detail lookup", async () => {
  const cats = await request(app).get("/api/categories").expect(200);
  assert.equal(cats.body.categories.length, 4);

  const all = await request(app).get("/api/products").expect(200);
  assert.equal(all.body.products.length, 8);

  const desk = await request(app)
    .get("/api/products?category=desk-tools&sort=price_asc")
    .expect(200);
  assert.ok(desk.body.products.length >= 2);
  assert.ok(
    desk.body.products[0].priceCents <= desk.body.products[1].priceCents
  );

  const search = await request(app).get("/api/products?q=titanium").expect(200);
  assert.equal(search.body.products[0].slug, "monolith-pen");

  const detail = await request(app)
    .get("/api/products/monolith-pen")
    .expect(200);
  assert.equal(detail.body.product.sku, "KS-DT-01");
  assert.equal(detail.body.related.length, 3);

  await request(app).get("/api/products/does-not-exist").expect(404);
});

test("Auth, guest cart merge, cart CRUD, and transactional checkout work end-to-end", async () => {
  const agent = request.agent(app);

  await agent.get("/api/cart").expect(401);

  const reg = await agent
    .post("/api/auth/register")
    .send({
      fullName: "Jordan Lee",
      email: testEmail,
      password: "strong-password-123",
      guestCart: [{ productId: seededPenId, quantity: 1 }],
    })
    .expect(201);
  assert.equal(reg.body.user.email, testEmail);

  await request(app)
    .post("/api/auth/register")
    .send({
      fullName: "Jordan Lee",
      email: testEmail,
      password: "strong-password-123",
    })
    .expect(409);

  const cart1 = await agent.get("/api/cart").expect(200);
  assert.equal(cart1.body.items.length, 1);
  assert.equal(cart1.body.items[0].quantity, 1);

  const cart2 = await agent
    .patch(`/api/cart/items/${seededPenId}`)
    .send({ quantity: 2 })
    .expect(200);
  assert.equal(cart2.body.summary.itemCount, 2);
  assert.equal(cart2.body.summary.subtotalCents, 13600);
  assert.equal(cart2.body.summary.shippingCents, 0);

  await agent
    .patch(`/api/cart/items/${seededPenId}`)
    .send({ quantity: 99 })
    .expect(409);

  const orderRes = await agent
    .post("/api/orders")
    .send({
      shippingName: "Jordan Lee",
      shippingAddress: "412 Mercer St",
      shippingCity: "Portland",
      shippingPostal: "97205",
      shippingCountry: "United States",
    })
    .expect(201);

  const order = orderRes.body.order;
  assert.match(order.orderNumber, /^KS-\d{4}-[0-9A-F]{6}$/);
  assert.equal(order.status, "confirmed");
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].quantity, 2);

  const afterProd = await request(app)
    .get("/api/products/monolith-pen")
    .expect(200);
  assert.equal(afterProd.body.product.stockQty, initialPenStock - 2);

  const emptyCart = await agent.get("/api/cart").expect(200);
  assert.equal(emptyCart.body.items.length, 0);

  const history = await agent.get("/api/orders").expect(200);
  assert.equal(history.body.orders.length, 1);
  assert.equal(history.body.orders[0].orderNumber, order.orderNumber);

  const lookup = await agent
    .get(`/api/orders/${order.orderNumber}`)
    .expect(200);
  assert.equal(lookup.body.order.totalCents, order.totalCents);

  await agent.post("/api/auth/logout").expect(200);
  const meAfter = await agent.get("/api/auth/me").expect(200);
  assert.equal(meAfter.body.user, null);
});
