import {
  REQUIRED_INDEXES,
  checkMissingIndexes,
  closeMongoClient,
  getDb,
} from "../src/lib/db.ts";

async function main(): Promise<void> {
  const db = await getDb();
  try {
    for (const spec of REQUIRED_INDEXES) {
      const col = db.collection(spec.collection);
      await col.createIndexes(spec.indexes);
      console.log(
        `Synced ${spec.indexes.length} index(es) on ${spec.collection}`
      );
    }

    const missing = await checkMissingIndexes(db);
    if (missing.length > 0) {
      console.error("Missing required indexes after migration:", missing);
      process.exitCode = 1;
      return;
    }
    console.log("All required indexes verified present.");
  } finally {
    await closeMongoClient();
  }
}

main().catch((err) => {
  console.error("Index migration failed:", err);
  process.exit(1);
});
