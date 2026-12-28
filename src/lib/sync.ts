import type { ClientSession, Db } from "mongodb";
import type { SyncStateDoc } from "./db.ts";

export type SyncDomain = SyncStateDoc["_id"];

export interface SyncSnapshot {
  orders: number;
  menu: number;
  inventory: number;
  etag: string;
}

export function formatSyncEtag(revs: {
  orders: number;
  menu: number;
  inventory: number;
}): string {
  return `"o${revs.orders}-m${revs.menu}-i${revs.inventory}"`;
}

export async function bumpDomainRev(
  db: Db,
  domain: SyncDomain,
  session?: ClientSession
): Promise<number> {
  const res = await db.collection<SyncStateDoc>("syncState").findOneAndUpdate(
    { _id: domain },
    {
      $inc: { rev: 1 },
      $set: { updatedAt: new Date() },
    },
    { upsert: true, returnDocument: "after", session }
  );
  return res?.rev ?? 1;
}

export async function getSyncSnapshot(db: Db): Promise<SyncSnapshot> {
  const docs = await db
    .collection<SyncStateDoc>("syncState")
    .find({ _id: { $in: ["orders", "menu", "inventory"] } })
    .toArray();
  let orders = 0;
  let menu = 0;
  let inventory = 0;
  for (const doc of docs) {
    if (doc._id === "orders") orders = doc.rev;
    else if (doc._id === "menu") menu = doc.rev;
    else if (doc._id === "inventory") inventory = doc.rev;
  }
  return {
    orders,
    menu,
    inventory,
    etag: formatSyncEtag({ orders, menu, inventory }),
  };
}
