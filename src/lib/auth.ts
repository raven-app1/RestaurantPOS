import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Db, ObjectId } from "mongodb";
import type { RateLimitDoc, SessionDoc, UserDoc, UserRole } from "./db.ts";

export type Capability =
  | "orders:create"
  | "orders:void"
  | "kds:update"
  | "payments:capture"
  | "payments:refund"
  | "menu:write"
  | "inventory:adjust"
  | "reports:read"
  | "settings:write"
  | "users:manage"
  | "audit:read";

export const ROLE_CAPABILITIES: Record<UserRole, readonly Capability[]> = {
  admin: [
    "orders:create",
    "orders:void",
    "kds:update",
    "payments:capture",
    "payments:refund",
    "menu:write",
    "inventory:adjust",
    "reports:read",
    "settings:write",
    "users:manage",
    "audit:read",
  ],
  manager: [
    "orders:create",
    "orders:void",
    "kds:update",
    "payments:capture",
    "payments:refund",
    "menu:write",
    "inventory:adjust",
    "reports:read",
    "settings:write",
    "audit:read",
  ],
  cashier: [
    "orders:create",
    "orders:void",
    "kds:update",
    "payments:capture",
    "payments:refund",
  ],
  waiter: ["orders:create", "kds:update"],
  kitchen: ["kds:update"],
};

export function hasCapability(role: UserRole, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role].includes(capability);
}

export const SESSION_COOKIE_NAME = "restropos_session";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

function deriveScrypt(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await deriveScrypt(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  encodedHash: string
): Promise<boolean> {
  const parts = encodedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const hashHex = parts[5];
  if (!n || !r || !p || !saltHex || !hashHex) return false;
  if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) return false;

  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  const derived = await deriveScrypt(password, salt, expected.length, {
    N: n,
    r: r,
    p: p,
    maxmem: 64 * 1024 * 1024,
  });
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function generateTemporaryPassword(): string {
  // Produces a readable single-use temporary password with high entropy.
  return randomBytes(12).toString("base64url");
}

export async function createSession(
  db: Db,
  user: Pick<UserDoc, "_id" | "role">
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.collection<Omit<SessionDoc, "_id">>("sessions").insertOne({
    tokenHash: hashSessionToken(rawToken),
    userId: user._id,
    role: user.role,
    expiresAt,
  });
  return { rawToken, expiresAt };
}

export interface AuthenticatedSession {
  userId: ObjectId;
  username: string;
  name: string;
  role: UserRole;
  forcePasswordChange: boolean;
  sessionId: ObjectId;
}

export async function getSessionByToken(
  db: Db,
  rawToken: string | undefined
): Promise<AuthenticatedSession | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const session = await db
    .collection<SessionDoc>("sessions")
    .findOne({ tokenHash, expiresAt: { $gt: now } });
  if (!session) return null;

  const user = await db.collection<UserDoc>("users").findOne(
    { _id: session.userId, active: true },
    { projection: { username: 1, name: 1, role: 1, forcePasswordChange: 1 } }
  );
  if (!user) return null;

  return {
    userId: user._id,
    username: user.username,
    name: user.name,
    role: user.role,
    forcePasswordChange: Boolean(user.forcePasswordChange),
    sessionId: session._id,
  };
}

export function parseCookieValue(
  cookieHeader: string | null,
  name: string
): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export function getSessionCookieHeader(
  rawToken: string,
  expiresAt: Date,
  req: Request
): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  const isLocalHttp = proto === "http" && /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host);
  const secureFlag = proto === "https" || (process.env.NODE_ENV === "production" && !isLocalHttp);
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    `Path=/`,
    `HttpOnly`,
    `SameSite=Lax`,
    `Max-Age=${maxAge}`,
    `Expires=${expiresAt.toUTCString()}`,
    ...(secureFlag ? ["Secure"] : []),
  ].join("; ");
}

export function clearSessionCookieHeader(req: Request): string {
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  const isLocalHttp = proto === "http" && /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host);
  const secureFlag = proto === "https" || (process.env.NODE_ENV === "production" && !isLocalHttp);
  return [
    `${SESSION_COOKIE_NAME}=`,
    `Path=/`,
    `HttpOnly`,
    `SameSite=Lax`,
    `Max-Age=0`,
    `Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
    ...(secureFlag ? ["Secure"] : []),
  ].join("; ");
}

/**
 * Validates Origin header against APP_ORIGIN or request host for CSRF defense on mutations.
 */
export function verifySameOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;

  const origin = req.headers.get("origin");
  if (!origin) return false;

  const configuredOrigin = process.env.APP_ORIGIN?.trim();
  if (configuredOrigin) {
    try {
      if (new URL(origin).origin === new URL(configuredOrigin).origin) {
        return true;
      }
    } catch {
      return false;
    }
  }

  const forwardedHost = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const forwardedProto = req.headers.get("x-forwarded-proto");
  try {
    const reqUrl = new URL(req.url);
    const originUrl = new URL(origin);
    if (originUrl.origin === reqUrl.origin) return true;
    if (forwardedHost && originUrl.host === forwardedHost) {
      if (!forwardedProto || originUrl.protocol === `${forwardedProto}:`) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function consumeRateLimit(
  db: Db,
  key: string,
  maxAttempts: number,
  windowSeconds: number
): Promise<{ allowed: boolean; remaining: number }> {
  const now = Date.now();
  const bucket = Math.floor(now / (windowSeconds * 1000));
  const docId = `${key}:${bucket}`;
  const expiresAt = new Date((bucket + 2) * windowSeconds * 1000);

  const doc = await db.collection<RateLimitDoc>("rateLimits").findOneAndUpdate(
    { _id: docId },
    {
      $inc: { count: 1 },
      $setOnInsert: { expiresAt },
    },
    { upsert: true, returnDocument: "after" }
  );

  const count = doc?.count ?? 1;
  return {
    allowed: count <= maxAttempts,
    remaining: Math.max(0, maxAttempts - count),
  };
}
