import { performance } from "node:perf_hooks";
import { closeMongoClient, getMongoClient, withTransaction } from "../src/lib/db.ts";
import { hashPassword, verifyPassword } from "../src/lib/auth.ts";

async function main(): Promise<void> {
  const client = await getMongoClient();
  try {
    const admin = client.db().admin();
    const buildInfo = await admin.command({ buildInfo: 1 });
    const hello = await admin.command({ hello: 1 });
    const serverStatus = await admin
      .command({ serverStatus: 1 })
      .catch(() => null as Record<string, unknown> | null);

    const txStart = performance.now();
    const dbName = process.env.MONGODB_DB?.trim() || client.db().databaseName || "restropos";
    const probeCollection = "__restropos_probe";
    let txOk = false;
    let txError: string | null = null;
    try {
      await withTransaction(async (session, db) => {
        const col = db.collection(probeCollection);
        await col.insertOne({ ok: true, at: new Date() }, { session });
        await col.deleteOne({ ok: true }, { session });
      });
      await client.db(dbName).collection(probeCollection).drop().catch(() => undefined);
      txOk = true;
    } catch (err) {
      txError = err instanceof Error ? err.message : String(err);
    }
    const txRttMs = Number((performance.now() - txStart).toFixed(2));

    const scryptStart = performance.now();
    const sampleHash = await hashPassword("probe-password-123");
    const hashMs = Number((performance.now() - scryptStart).toFixed(2));
    const verifyStart = performance.now();
    const verified = await verifyPassword("probe-password-123", sampleHash);
    const verifyMs = Number((performance.now() - verifyStart).toFixed(2));

    const connections = serverStatus?.connections as
      | { current?: number; available?: number }
      | undefined;

    console.log(
      JSON.stringify(
        {
          serverVersion: buildInfo.version,
          topology: hello.setName ? `replicaSet:${hello.setName}` : "standalone",
          isWritablePrimary: Boolean(hello.isWritablePrimary),
          maxPoolSizeConfigured: Number(process.env.MONGO_MAX_POOL_SIZE ?? "3"),
          connections: connections
            ? { current: connections.current, available: connections.available }
            : "unavailable",
          withTransaction: { ok: txOk, rttMs: txRttMs, error: txError },
          scrypt: {
            params: "N=16384,r=8,p=1",
            hashMs,
            verifyMs,
            verified,
          },
        },
        null,
        2
      )
    );

    if (!txOk) {
      process.exitCode = 1;
    }
  } finally {
    await closeMongoClient();
  }
}

main().catch((err) => {
  console.error("Atlas probe failed:", err);
  process.exit(1);
});
