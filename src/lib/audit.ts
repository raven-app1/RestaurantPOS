import type { ClientSession, Db, ObjectId } from "mongodb";
import type { AuditEventDoc, UserRole } from "./db.ts";

const SECRET_KEY_PATTERN = /pass(word)?|token|secret|hash|cookie|authorization/i;

export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, depth + 1));

  // Preserve ObjectId strings without recursively expanding internal buffers.
  if (typeof (value as { toHexString?: unknown }).toHexString === "function") {
    return (value as { toHexString: () => string }).toHexString();
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_PATTERN.test(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = redactSecrets(v, depth + 1);
    }
  }
  return out;
}

export interface AuditInput {
  actorId: ObjectId;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
}

export async function recordAudit(
  db: Db,
  input: AuditInput,
  session?: ClientSession
): Promise<void> {
  const doc: Omit<AuditEventDoc, "_id"> = {
    actorId: input.actorId,
    actorRole: input.actorRole,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    reason: input.reason,
    before: redactSecrets(input.before),
    after: redactSecrets(input.after),
    createdAt: new Date(),
  };
  await db.collection<Omit<AuditEventDoc, "_id">>("auditEvents").insertOne(doc, { session });
}
