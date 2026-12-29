import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { hashPassword } from "../src/lib/auth.ts";
import {
  closeMongoClient,
  getDb,
  type CategoryDoc,
  type CounterDoc,
  type FloorDoc,
  type InventoryItemDoc,
  type MenuItemDoc,
  type SettingsDoc,
  type SyncStateDoc,
  type TableDoc,
  type UserDoc,
} from "../src/lib/db.ts";

async function main(): Promise<void> {
  const db = await getDb();
  const now = new Date();
  try {
    // 1. Default settings
    await db.collection<SettingsDoc>("settings").updateOne(
      { _id: "default" },
      {
        $setOnInsert: {
          name: "Ember Kitchen",
          currency: "USD",
          taxBps: 1000,
          taxInclusive: false,
          taxRounding: "half_up",
          discountBeforeTax: true,
          serviceChargeBps: 0,
          timezone: "UTC",
          allowNegativeStock: false,
          receiptFooter: "Thank you for dining with us!",
          updatedAt: now,
        },
      },
      { upsert: true }
    );

    // 2. Order counter starting at 100 so first order is #101.
    await db.collection<CounterDoc>("counters").updateOne(
      { _id: "orderNumber" },
      { $setOnInsert: { seq: 100 } },
      { upsert: true }
    );

    // 3. Domain syncState documents (no tables rev doc; floor derives from orders).
    for (const domain of ["orders", "menu", "inventory"] as const) {
      await db.collection<SyncStateDoc>("syncState").updateOne(
        { _id: domain },
        { $setOnInsert: { rev: 1, updatedAt: now } },
        { upsert: true }
      );
    }

    // 4. Floor 1 and static table layout (T1-T8 matching web Floor Plan mockup).
    // ponytail: T1-T8 seeded by default; add T9+ from Tables screen if needed.
    const floorsCol = db.collection<FloorDoc>("floors");
    let floor1 = await floorsCol.findOne({ name: "Floor 1" });
    if (!floor1) {
      const floorId = new ObjectId();
      await floorsCol.insertOne({ _id: floorId, name: "Floor 1", sortOrder: 1 });
      floor1 = { _id: floorId, name: "Floor 1", sortOrder: 1 };
    }

    const tableDefs = [
      { code: "T1", seats: 2, sortOrder: 1 },
      { code: "T2", seats: 4, sortOrder: 2 },
      { code: "T3", seats: 4, sortOrder: 3 },
      { code: "T4", seats: 2, sortOrder: 4 },
      { code: "T5", seats: 6, sortOrder: 5 },
      { code: "T6", seats: 4, sortOrder: 6 },
      { code: "T7", seats: 2, sortOrder: 7 },
      { code: "T8", seats: 4, sortOrder: 8 },
    ];
    const tablesCol = db.collection<TableDoc>("tables");
    for (const def of tableDefs) {
      await tablesCol.updateOne(
        { code: def.code },
        {
          $setOnInsert: {
            floorId: floor1._id,
            seats: def.seats,
            sortOrder: def.sortOrder,
            active: true,
          },
        },
        { upsert: true }
      );
    }

    // 5. Categories matching mockup tabs.
    const catDefs = [
      { name: "Food", sortOrder: 1 },
      { name: "Drinks", sortOrder: 2 },
      { name: "Dessert", sortOrder: 3 },
      { name: "Others", sortOrder: 4 },
    ];
    const catCol = db.collection<CategoryDoc>("categories");
    const catIds = new Map<string, ObjectId>();
    for (const def of catDefs) {
      let existing = await catCol.findOne({ name: def.name });
      if (!existing) {
        const id = new ObjectId();
        await catCol.insertOne({
          _id: id,
          name: def.name,
          sortOrder: def.sortOrder,
          active: true,
        });
        existing = { _id: id, name: def.name, sortOrder: def.sortOrder, active: true };
      }
      catIds.set(def.name, existing._id);
    }

    // 6. Base-unit inventory items (g, ml, pcs).
    const invDefs: Array<Omit<InventoryItemDoc, "_id" | "updatedAt">> = [
      { sku: "ING-DOUGH", name: "Pizza Dough", unit: "g", qty: 10000, lowStockThreshold: 1500, costCents: 1 },
      { sku: "ING-MOZZ", name: "Mozzarella Cheese", unit: "g", qty: 5000, lowStockThreshold: 800, costCents: 2 },
      { sku: "ING-TOMATO", name: "Tomato Sauce", unit: "ml", qty: 4000, lowStockThreshold: 600, costCents: 1 },
      { sku: "ING-ROMAINE", name: "Romaine Lettuce", unit: "g", qty: 4000, lowStockThreshold: 600, costCents: 1 },
      { sku: "ING-CHICKEN", name: "Chicken Breast", unit: "g", qty: 6000, lowStockThreshold: 1000, costCents: 2 },
      { sku: "ING-BEEF", name: "Beef Patty", unit: "pcs", qty: 80, lowStockThreshold: 15, costCents: 220 },
      { sku: "ING-BUN", name: "Brioche Bun", unit: "pcs", qty: 100, lowStockThreshold: 20, costCents: 60 },
      { sku: "ING-POTATO", name: "Fries Potato", unit: "g", qty: 8000, lowStockThreshold: 1500, costCents: 1 },
      { sku: "ING-PASTA", name: "Spaghetti Pasta", unit: "g", qty: 6000, lowStockThreshold: 1000, costCents: 1 },
      { sku: "ING-COFFEE", name: "Espresso Extract", unit: "ml", qty: 3000, lowStockThreshold: 500, costCents: 2 },
      { sku: "ING-MILK", name: "Whole Milk", unit: "ml", qty: 6000, lowStockThreshold: 1000, costCents: 1 },
      { sku: "ING-ORANGE", name: "Fresh Orange Juice", unit: "ml", qty: 5000, lowStockThreshold: 800, costCents: 1 },
    ];
    const invCol = db.collection<InventoryItemDoc>("inventoryItems");
    const invIds = new Map<string, ObjectId>();
    for (const def of invDefs) {
      let existing = await invCol.findOne({ sku: def.sku });
      if (!existing) {
        const id = new ObjectId();
        await invCol.insertOne({ _id: id, ...def, updatedAt: now });
        existing = { _id: id, ...def, updatedAt: now };
      }
      invIds.set(def.sku!, existing._id);
    }

    // 7. 8 mockup menu items with base-unit recipes and optional modifiers.
    const menuDefs: Array<Omit<MenuItemDoc, "_id" | "updatedAt">> = [
      {
        categoryId: catIds.get("Food")!,
        sku: "MENU-PIZZA",
        name: "Margherita Pizza",
        priceCents: 1200,
        prepMinutes: 15,
        imageUrl: "/images/margherita-pizza.svg",
        modifiers: [
          { id: "extra-cheese", name: "Extra Cheese", priceDeltaCents: 200 },
          { id: "gluten-free", name: "Gluten-Free Crust", priceDeltaCents: 300 },
        ],
        recipe: [
          { inventoryItemId: invIds.get("ING-DOUGH")!, qty: 250 },
          { inventoryItemId: invIds.get("ING-MOZZ")!, qty: 120 },
          { inventoryItemId: invIds.get("ING-TOMATO")!, qty: 80 },
        ],
        isAvailable: true,
      },
      {
        categoryId: catIds.get("Food")!,
        sku: "MENU-SALAD",
        name: "Caesar Salad",
        priceCents: 1000,
        prepMinutes: 8,
        imageUrl: "/images/caesar-salad.svg",
        modifiers: [
          { id: "add-chicken", name: "Add Grilled Chicken", priceDeltaCents: 400 },
          { id: "dressing-side", name: "Dressing on Side", priceDeltaCents: 0 },
        ],
        recipe: [
          { inventoryItemId: invIds.get("ING-ROMAINE")!, qty: 180 },
          { inventoryItemId: invIds.get("ING-MOZZ")!, qty: 30 },
        ],
        isAvailable: true,
      },
      {
        categoryId: catIds.get("Food")!,
        sku: "MENU-BURGER",
        name: "Beef Burger",
        priceCents: 1400,
        prepMinutes: 14,
        imageUrl: "/images/beef-burger.svg",
        modifiers: [
          { id: "double-patty", name: "Double Patty", priceDeltaCents: 450 },
          { id: "no-onions", name: "No Onions", priceDeltaCents: 0 },
        ],
        recipe: [
          { inventoryItemId: invIds.get("ING-BEEF")!, qty: 1 },
          { inventoryItemId: invIds.get("ING-BUN")!, qty: 1 },
          { inventoryItemId: invIds.get("ING-MOZZ")!, qty: 40 },
        ],
        isAvailable: true,
      },
      {
        categoryId: catIds.get("Food")!,
        sku: "MENU-FRIES",
        name: "French Fries",
        priceCents: 500,
        prepMinutes: 7,
        imageUrl: "/images/french-fries.svg",
        modifiers: [
          { id: "large-size", name: "Large Portion", priceDeltaCents: 200 },
          { id: "truffle-salt", name: "Truffle Salt", priceDeltaCents: 150 },
        ],
        recipe: [{ inventoryItemId: invIds.get("ING-POTATO")!, qty: 200 }],
        isAvailable: true,
      },
      {
        categoryId: catIds.get("Food")!,
        sku: "MENU-PASTA",
        name: "Pasta Carbonara",
        priceCents: 1300,
        prepMinutes: 16,
        imageUrl: "/images/pasta-carbonara.svg",
        modifiers: [{ id: "extra-parmesan", name: "Extra Cheese", priceDeltaCents: 150 }],
        recipe: [
          { inventoryItemId: invIds.get("ING-PASTA")!, qty: 200 },
          { inventoryItemId: invIds.get("ING-MOZZ")!, qty: 60 },
        ],
        isAvailable: true,
      },
      {
        categoryId: catIds.get("Food")!,
        sku: "MENU-CHICKEN",
        name: "Grilled Chicken",
        priceCents: 1500,
        prepMinutes: 18,
        imageUrl: "/images/grilled-chicken.svg",
        modifiers: [{ id: "spicy-rub", name: "Spicy Herb Rub", priceDeltaCents: 0 }],
        recipe: [
          { inventoryItemId: invIds.get("ING-CHICKEN")!, qty: 250 },
          { inventoryItemId: invIds.get("ING-ROMAINE")!, qty: 80 },
        ],
        isAvailable: true,
      },
      {
        categoryId: catIds.get("Drinks")!,
        sku: "MENU-COFFEE",
        name: "Iced Coffee",
        priceCents: 400,
        prepMinutes: 3,
        imageUrl: "/images/iced-coffee.svg",
        modifiers: [
          { id: "oat-milk", name: "Oat Milk", priceDeltaCents: 100 },
          { id: "less-ice", name: "Less Ice", priceDeltaCents: 0 },
        ],
        recipe: [
          { inventoryItemId: invIds.get("ING-COFFEE")!, qty: 60 },
          { inventoryItemId: invIds.get("ING-MILK")!, qty: 180 },
        ],
        isAvailable: true,
      },
      {
        categoryId: catIds.get("Drinks")!,
        sku: "MENU-OJ",
        name: "Orange Juice",
        priceCents: 300,
        prepMinutes: 2,
        imageUrl: "/images/orange-juice.svg",
        modifiers: [{ id: "no-ice", name: "No Ice", priceDeltaCents: 0 }],
        recipe: [{ inventoryItemId: invIds.get("ING-ORANGE")!, qty: 250 }],
        isAvailable: true,
      },
    ];
    const menuCol = db.collection<MenuItemDoc>("menuItems");
    for (const def of menuDefs) {
      await menuCol.updateOne(
        { sku: def.sku },
        { $setOnInsert: { ...def, updatedAt: now } },
        { upsert: true }
      );
    }

    // 8. Initial admin user (generated random password if SEED_ADMIN_PASSWORD not set).
    const adminUsername = (process.env.SEED_ADMIN_USERNAME?.trim() || "admin").toLowerCase();
    const usersCol = db.collection<UserDoc>("users");
    const existingAdmin = await usersCol.findOne(
      { username: adminUsername },
      { collation: { locale: "en", strength: 2 } }
    );
    if (!existingAdmin) {
      const provided = process.env.SEED_ADMIN_PASSWORD?.trim();
      const rawPassword = provided || randomBytes(12).toString("base64url");
      const passwordHash = await hashPassword(rawPassword);
      await usersCol.insertOne({
        _id: new ObjectId(),
        username: adminUsername,
        passwordHash,
        role: "admin",
        name: "Admin",
        active: true,
        forcePasswordChange: !provided,
        createdAt: now,
      });
      console.log(`Seeded admin user "${adminUsername}".`);
      if (!provided) {
        console.log(`Generated one-time admin password (save now): ${rawPassword}`);
      }
    } else {
      console.log(`Admin user "${adminUsername}" already exists.`);
    }

    console.log("Seed complete (settings, counters, syncState, Floor 1 T1-T8, 4 categories, 12 inventory items, 8 menu items).");
  } finally {
    await closeMongoClient();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
