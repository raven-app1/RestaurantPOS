import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { after, before, test } from "node:test";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { hashPassword } from "../src/lib/auth.ts";
import { REQUIRED_INDEXES } from "../src/lib/db.ts";

const BASE_URI =
  process.env.MONGODB_URI ||
  "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const TEST_DB_NAME = `restropos_test_${Date.now()}`;
const TEST_PORT = 3199;
const TEST_ORIGIN = `http://127.0.0.1:${TEST_PORT}`;

let mongoClient: MongoClient;
let db: Db;
let serverProc: ChildProcess;

let adminCookie = "";
let waiterCookie = "";

let tableId = "";
let pizzaId = "";
let coffeeId = "";
let disabledId = "";
let doughId = "";
let cheeseId = "";
let coffeeIngId = "";

async function apiFetch(
  path: string,
  options: {
    method?: string;
    cookie?: string;
    origin?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<Response> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.cookie) headers.Cookie = options.cookie;
  if ((options.method ?? "GET") !== "GET") {
    headers.Origin = options.origin ?? TEST_ORIGIN;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  return fetch(`${TEST_ORIGIN}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function extractCookie(res: Response): string {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  return raw.split(";")[0]!;
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${TEST_ORIGIN}/api/health`);
      if (res.status === 200 || res.status === 503) return;
    } catch {
      // Server still booting.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Timed out waiting for Next.js test server");
}

before(async () => {
  mongoClient = new MongoClient(BASE_URI);
  await mongoClient.connect();
  db = mongoClient.db(TEST_DB_NAME);

  const dbUri = new URL(BASE_URI);
  dbUri.pathname = `/${TEST_DB_NAME}`;

  serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(TEST_PORT)], {
    env: {
      ...process.env,
      MONGODB_URI: dbUri.toString(),
      MONGODB_DB: TEST_DB_NAME,
      APP_ORIGIN: TEST_ORIGIN,
      MONGO_MAX_POOL_SIZE: "3",
      NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await waitForServer();
});

after(async () => {
  if (serverProc && !serverProc.killed) {
    serverProc.kill("SIGTERM");
    await new Promise((r) => serverProc.once("exit", r));
  }
  if (db) {
    await db.dropDatabase();
  }
  if (mongoClient) {
    await mongoClient.close();
  }
});

test("health detects missing indexes read-only before migration, passes after", async () => {
  const beforeRes = await apiFetch("/api/health");
  assert.equal(beforeRes.status, 503);
  const beforeBody = (await beforeRes.json()) as {
    ok: boolean;
    missingIndexes: string[];
  };
  assert.equal(beforeBody.ok, false);
  assert.ok(beforeBody.missingIndexes.includes("orders.orders_clientOrderId_unique_sparse"));
  // Confirm /api/health did not create indexes on orders.
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  assert.equal(
    collections.some((c) => c.name === "orders"),
    false
  );

  for (const spec of REQUIRED_INDEXES) {
    await db.collection(spec.collection).createIndexes(spec.indexes);
  }

  const afterRes = await apiFetch("/api/health");
  assert.equal(afterRes.status, 200);
  const afterBody = (await afterRes.json()) as { ok: boolean; missingIndexes: string[] };
  assert.equal(afterBody.ok, true);
  assert.equal(afterBody.missingIndexes.length, 0);

  // Seed test fixtures directly inside isolated ephemeral DB.
  const now = new Date();
  await db.collection("settings").insertOne({
    _id: "default" as unknown as ObjectId,
    name: "TestPOS",
    currency: "USD",
    taxBps: 1000,
    taxInclusive: false,
    taxRounding: "half_up",
    discountBeforeTax: true,
    serviceChargeBps: 0,
    timezone: "UTC",
    allowNegativeStock: false,
    receiptFooter: "Thanks",
    updatedAt: now,
  });
  await db.collection("counters").insertOne({
    _id: "orderNumber" as unknown as ObjectId,
    seq: 100,
  });
  for (const id of ["orders", "menu", "inventory"]) {
    await db.collection("syncState").insertOne({
      _id: id as unknown as ObjectId,
      rev: 1,
      updatedAt: now,
    });
  }

  const floorId = new ObjectId();
  await db.collection("floors").insertOne({ _id: floorId, name: "Floor 1", sortOrder: 1 });
  const t1 = new ObjectId();
  tableId = t1.toHexString();
  await db.collection("tables").insertOne({
    _id: t1,
    floorId,
    code: "T1",
    seats: 4,
    sortOrder: 1,
    active: true,
  });

  const catId = new ObjectId();
  await db.collection("categories").insertOne({
    _id: catId,
    name: "Food",
    sortOrder: 1,
    active: true,
  });

  const doughOid = new ObjectId();
  const cheeseOid = new ObjectId();
  const coffeeIngOid = new ObjectId();
  doughId = doughOid.toHexString();
  cheeseId = cheeseOid.toHexString();
  coffeeIngId = coffeeIngOid.toHexString();
  await db.collection("inventoryItems").insertMany([
    { _id: doughOid, name: "Dough", unit: "g", qty: 1000, lowStockThreshold: 100, costCents: 1, updatedAt: now },
    { _id: cheeseOid, name: "Cheese", unit: "g", qty: 500, lowStockThreshold: 50, costCents: 2, updatedAt: now },
    { _id: coffeeIngOid, name: "Coffee", unit: "ml", qty: 100, lowStockThreshold: 10, costCents: 1, updatedAt: now },
  ]);

  const pizzaOid = new ObjectId();
  const coffeeOid = new ObjectId();
  const disabledOid = new ObjectId();
  pizzaId = pizzaOid.toHexString();
  coffeeId = coffeeOid.toHexString();
  disabledId = disabledOid.toHexString();
  await db.collection("menuItems").insertMany([
    {
      _id: pizzaOid,
      categoryId: catId,
      name: "Pizza",
      priceCents: 1200,
      prepMinutes: 15,
      modifiers: [],
      recipe: [
        { inventoryItemId: doughOid, qty: 200 },
        { inventoryItemId: cheeseOid, qty: 100 },
      ],
      isAvailable: true,
      updatedAt: now,
    },
    {
      _id: coffeeOid,
      categoryId: catId,
      name: "Coffee",
      priceCents: 400,
      prepMinutes: 3,
      modifiers: [],
      recipe: [{ inventoryItemId: coffeeIngOid, qty: 50 }],
      isAvailable: true,
      updatedAt: now,
    },
    {
      _id: disabledOid,
      categoryId: catId,
      name: "Sold Out Special",
      priceCents: 900,
      prepMinutes: 10,
      modifiers: [],
      recipe: [],
      isAvailable: false,
      updatedAt: now,
    },
  ]);

  await db.collection("users").insertMany([
    {
      _id: new ObjectId(),
      username: "admin",
      name: "Admin",
      role: "admin",
      passwordHash: await hashPassword("AdminPass!123"),
      active: true,
      forcePasswordChange: false,
      createdAt: now,
    },
    {
      _id: new ObjectId(),
      username: "waiter",
      name: "Waiter",
      role: "waiter",
      passwordHash: await hashPassword("WaiterPass!123"),
      active: true,
      forcePasswordChange: false,
      createdAt: now,
    },
  ]);
});

test("security: auth, Origin CSRF check, RBAC, and secret-free audit logs", async () => {
  const unauth = await apiFetch("/api/orders");
  assert.equal(unauth.status, 401);

  const badOrigin = await apiFetch("/api/auth/login", {
    method: "POST",
    origin: "https://evil.example",
    body: { username: "admin", password: "AdminPass!123" },
  });
  assert.equal(badOrigin.status, 403);

  const adminLogin = await apiFetch("/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "AdminPass!123" },
  });
  assert.equal(adminLogin.status, 200);
  adminCookie = extractCookie(adminLogin);

  const waiterLogin = await apiFetch("/api/auth/login", {
    method: "POST",
    body: { username: "waiter", password: "WaiterPass!123" },
  });
  assert.equal(waiterLogin.status, 200);
  waiterCookie = extractCookie(waiterLogin);

  const waiterReports = await apiFetch("/api/reports", { cookie: waiterCookie });
  assert.equal(waiterReports.status, 403);

  const waiterRefund = await apiFetch(`/api/orders/${new ObjectId().toHexString()}/refund`, {
    method: "POST",
    cookie: waiterCookie,
    body: { paymentId: new ObjectId().toHexString(), amountCents: 100, reason: "test" },
  });
  assert.equal(waiterRefund.status, 403);

  const auditDocs = await db.collection("auditEvents").find({}).toArray();
  assert.ok(auditDocs.length >= 2);
  const serialized = JSON.stringify(auditDocs);
  assert.equal(serialized.includes("AdminPass!123"), false);
  assert.equal(serialized.includes("WaiterPass!123"), false);
});

test("concurrent orders, idempotency, repricing, 86'd guard, and zero tables mutation", async () => {
  const tableBefore = await db.collection("tables").findOne({ _id: new ObjectId(tableId) });

  const [r1, r2] = await Promise.all([
    apiFetch("/api/orders", {
      method: "POST",
      cookie: adminCookie,
      body: {
        clientOrderId: "idem-order-1",
        type: "dine_in",
        tableId,
        items: [{ menuItemId: pizzaId, qty: 1, unitPriceCents: 1 }], // tampered price ignored
      },
    }),
    apiFetch("/api/orders", {
      method: "POST",
      cookie: adminCookie,
      body: {
        clientOrderId: "idem-order-2",
        type: "dine_in",
        tableId,
        items: [{ menuItemId: coffeeId, qty: 1 }],
      },
    }),
  ]);
  assert.equal(r1.status, 201);
  assert.equal(r2.status, 201);
  const b1 = (await r1.json()) as { order: { orderNumber: number; subtotalCents: number; totalCents: number } };
  const b2 = (await r2.json()) as { order: { orderNumber: number } };
  assert.deepEqual([b1.order.orderNumber, b2.order.orderNumber].sort((a, b) => a - b), [101, 102]);
  assert.equal(b1.order.subtotalCents, 1200);
  assert.equal(b1.order.totalCents, 1320);

  // Duplicate clientOrderId returns existing order with no duplicate.
  const dup = await apiFetch("/api/orders", {
    method: "POST",
    cookie: adminCookie,
    body: {
      clientOrderId: "idem-order-1",
      type: "dine_in",
      tableId,
      items: [{ menuItemId: pizzaId, qty: 1 }],
    },
  });
  assert.equal(dup.status, 200);
  const dupBody = (await dup.json()) as { deduplicated: boolean; order: { orderNumber: number } };
  assert.equal(dupBody.deduplicated, true);
  assert.equal(dupBody.order.orderNumber, b1.order.orderNumber);

  // 86'd item returns 409.
  const oos = await apiFetch("/api/orders", {
    method: "POST",
    cookie: adminCookie,
    body: {
      type: "takeaway",
      items: [{ menuItemId: disabledId, qty: 1 }],
    },
  });
  assert.equal(oos.status, 409);

  // Verify tables document was never mutated.
  const tableAfter = await db.collection("tables").findOne({ _id: new ObjectId(tableId) });
  assert.deepEqual(tableAfter, tableBefore);
  assert.equal("status" in tableAfter!, false);
  assert.equal("activeOrderIds" in tableAfter!, false);
});

test("inventory rules: held zero deduct, fire once, atomic shortage rollback, batch-2, cancel restock vs waste", async () => {
  const doughBeforeHeld = (await db.collection("inventoryItems").findOne({ _id: new ObjectId(doughId) }))!.qty as number;
  const cheeseBeforeHeld = (await db.collection("inventoryItems").findOne({ _id: new ObjectId(cheeseId) }))!.qty as number;

  // Held order deducts zero stock.
  const heldRes = await apiFetch("/api/orders", {
    method: "POST",
    cookie: adminCookie,
    body: {
      type: "dine_in",
      tableId,
      hold: true,
      items: [{ menuItemId: pizzaId, qty: 1 }],
    },
  });
  assert.equal(heldRes.status, 201);
  const heldOrder = ((await heldRes.json()) as { order: { id: string } }).order;
  assert.equal((await db.collection("inventoryItems").findOne({ _id: new ObjectId(doughId) }))!.qty, doughBeforeHeld);

  // Held -> new deducts once.
  const fireRes = await apiFetch(`/api/orders/${heldOrder.id}/status`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "new" },
  });
  assert.equal(fireRes.status, 200);
  assert.equal(
    (await db.collection("inventoryItems").findOne({ _id: new ObjectId(doughId) }))!.qty,
    doughBeforeHeld - 200
  );
  assert.equal(
    (await db.collection("inventoryItems").findOne({ _id: new ObjectId(cheeseId) }))!.qty,
    cheeseBeforeHeld - 100
  );

  // Round-2 add-on deducts only batch 2 keyed by `${orderId}:batch:2:${invId}`.
  const addRes = await apiFetch(`/api/orders/${heldOrder.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { items: [{ menuItemId: coffeeId, qty: 1 }] },
  });
  assert.equal(addRes.status, 200);
  const batch2Mov = await db.collection("inventoryMovements").findOne({
    idempotencyKey: `${heldOrder.id}:batch:2:${coffeeIngId}`,
  });
  assert.ok(batch2Mov);
  assert.equal(batch2Mov!.delta, -50);

  // Coffee now has 0ml left (100 - 50 from order #2 - 50 from batch 2).
  assert.equal((await db.collection("inventoryItems").findOne({ _id: new ObjectId(coffeeIngId) }))!.qty, 0);

  // Payment succeeds even when remaining ingredient stock is 0!
  const payZeroRes = await apiFetch(`/api/orders/${heldOrder.id}/pay`, {
    method: "POST",
    cookie: adminCookie,
    body: {
      clientPaymentId: "pay-zero-stock",
      method: "cash",
      amountCents: 1760,
      tenderedCents: 2000,
    },
  });
  assert.equal(payZeroRes.status, 201);
  const payZeroBody = (await payZeroRes.json()) as {
    payment: { amountCents: number; changeCents: number };
  };
  assert.equal(payZeroBody.payment.amountCents, 1760);
  assert.equal(payZeroBody.payment.changeCents, 240);

  // Multi-ingredient atomic shortage rollback: dough has 600g (enough for 2 pizzas = 400g),
  // cheese has 300g (enough for 2 pizzas = 200g), request 4 pizzas -> 409 and zero partial deduction.
  const doughNow = (await db.collection("inventoryItems").findOne({ _id: new ObjectId(doughId) }))!.qty as number;
  const orderCountBefore = await db.collection("orders").countDocuments({});
  const shortRes = await apiFetch("/api/orders", {
    method: "POST",
    cookie: adminCookie,
    body: {
      type: "takeaway",
      items: [{ menuItemId: pizzaId, qty: 4 }],
    },
  });
  assert.equal(shortRes.status, 409);
  assert.equal((await db.collection("inventoryItems").findOne({ _id: new ObjectId(doughId) }))!.qty, doughNow);
  assert.equal(await db.collection("orders").countDocuments({}), orderCountBefore);

  // Cancel from new auto-restocks.
  const newOrderRes = await apiFetch("/api/orders", {
    method: "POST",
    cookie: adminCookie,
    body: { type: "takeaway", items: [{ menuItemId: pizzaId, qty: 1 }] },
  });
  assert.equal(newOrderRes.status, 201);
  const newOrderId = ((await newOrderRes.json()) as { order: { id: string } }).order.id;
  assert.equal((await db.collection("inventoryItems").findOne({ _id: new ObjectId(doughId) }))!.qty, doughNow - 200);
  const cancelNew = await apiFetch(`/api/orders/${newOrderId}/status`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "cancelled", reason: "Customer changed mind" },
  });
  assert.equal(cancelNew.status, 200);
  assert.equal((await db.collection("inventoryItems").findOne({ _id: new ObjectId(doughId) }))!.qty, doughNow);

  // Cancel from preparing logs waste (delta: 0) by default.
  const prepOrderRes = await apiFetch("/api/orders", {
    method: "POST",
    cookie: adminCookie,
    body: { type: "takeaway", items: [{ menuItemId: pizzaId, qty: 1 }] },
  });
  const prepOrderId = ((await prepOrderRes.json()) as { order: { id: string } }).order.id;
  await apiFetch(`/api/orders/${prepOrderId}/status`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "preparing" },
  });
  await apiFetch(`/api/orders/${prepOrderId}/status`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "cancelled", reason: "Burnt" },
  });
  assert.equal((await db.collection("inventoryItems").findOne({ _id: new ObjectId(doughId) }))!.qty, doughNow - 200);
  const wasteMov = await db.collection("inventoryMovements").findOne({
    orderId: new ObjectId(prepOrderId),
    reason: "waste",
  });
  assert.ok(wasteMov);
  assert.equal(wasteMov!.delta, 0);
});

test("split tender, concurrent overpay guard, non-cash over-tender 400, capped refund, reports, and 304 ETag sync", async () => {
  const createRes = await apiFetch("/api/orders", {
    method: "POST",
    cookie: adminCookie,
    body: { type: "takeaway", items: [{ menuItemId: pizzaId, qty: 1 }] },
  });
  const order = ((await createRes.json()) as { order: { id: string; totalCents: number } }).order;
  assert.equal(order.totalCents, 1320);

  // Non-cash over-tender rejected with 400.
  const overCard = await apiFetch(`/api/orders/${order.id}/pay`, {
    method: "POST",
    cookie: adminCookie,
    body: { method: "card", amountCents: 2000 },
  });
  assert.equal(overCard.status, 400);

  // Partial cash $5.00
  const partCash = await apiFetch(`/api/orders/${order.id}/pay`, {
    method: "POST",
    cookie: adminCookie,
    body: { clientPaymentId: "split-cash-1", method: "cash", amountCents: 500 },
  });
  assert.equal(partCash.status, 201);
  assert.equal(((await partCash.json()) as { order: { paymentStatus: string } }).order.paymentStatus, "partially_paid");

  // Duplicate clientPaymentId creates no second charge.
  const dupPay = await apiFetch(`/api/orders/${order.id}/pay`, {
    method: "POST",
    cookie: adminCookie,
    body: { clientPaymentId: "split-cash-1", method: "cash", amountCents: 500 },
  });
  assert.equal(dupPay.status, 200);
  assert.equal(((await dupPay.json()) as { deduplicated: boolean }).deduplicated, true);

  // Two concurrent closing Card requests for remaining $8.20: exactly one succeeds, one returns 409.
  const [c1, c2] = await Promise.all([
    apiFetch(`/api/orders/${order.id}/pay`, {
      method: "POST",
      cookie: adminCookie,
      body: { clientPaymentId: "close-card-a", method: "card", amountCents: 820 },
    }),
    apiFetch(`/api/orders/${order.id}/pay`, {
      method: "POST",
      cookie: adminCookie,
      body: { clientPaymentId: "close-card-b", method: "card", amountCents: 820 },
    }),
  ]);
  const statuses = [c1.status, c2.status].sort();
  assert.deepEqual(statuses, [201, 409]);

  const winnerBody = (c1.status === 201 ? await c1.json() : await c2.json()) as {
    payment: { id: string };
  };

  // Partial refund $3.00, then attempted second refund $6.00 (exceeds $5.20 left) returns 409.
  const ref1 = await apiFetch(`/api/orders/${order.id}/refund`, {
    method: "POST",
    cookie: adminCookie,
    body: { paymentId: winnerBody.payment.id, amountCents: 300, reason: "Partial comp" },
  });
  assert.equal(ref1.status, 201);
  const ref2 = await apiFetch(`/api/orders/${order.id}/refund`, {
    method: "POST",
    cookie: adminCookie,
    body: { paymentId: winnerBody.payment.id, amountCents: 600, reason: "Over refund" },
  });
  assert.equal(ref2.status, 409);

  // Reports net sales equals total charges minus refunds (1760 + 500 + 820 - 300 = 2780).
  const repRes = await apiFetch("/api/reports?days=7", { cookie: adminCookie });
  assert.equal(repRes.status, 200);
  const repBody = (await repRes.json()) as {
    summary: { grossSalesCents: number; refundsCents: number; netSalesCents: number };
  };
  assert.equal(repBody.summary.grossSalesCents, 3080);
  assert.equal(repBody.summary.refundsCents, 300);
  assert.equal(repBody.summary.netSalesCents, 2780);

  // Unchanged /api/sync returns 304 with matching ETag and empty body.
  const s1 = await apiFetch("/api/sync", { cookie: adminCookie });
  assert.equal(s1.status, 200);
  const etag = s1.headers.get("etag");
  assert.ok(etag);
  const s2 = await apiFetch("/api/sync", {
    cookie: adminCookie,
    headers: { "If-None-Match": etag },
  });
  assert.equal(s2.status, 304);
  assert.equal(s2.headers.get("etag"), etag);
  assert.equal(await s2.text(), "");
});
