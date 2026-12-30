// Vercel serverless function: GET all synced values, PUT one value (last write wins by updated_at).
// Every request must carry a Google ID token for the owner account.
import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";

const sql = neon(process.env.DATABASE_URL);
const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const ALLOWED_KEYS = new Set(["pantry", "week", "settings"]);

async function requireOwner(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) throw new Error("missing token");
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: ["accounts.google.com", "https://accounts.google.com"],
    audience: process.env.GOOGLE_CLIENT_ID,
  });
  if (!payload.email_verified || payload.email !== process.env.OWNER_EMAIL) {
    throw new Error("not the owner account");
  }
}

export default async function handler(req, res) {
  try {
    await requireOwner(req);
  } catch {
    return res.status(401).json({ error: "unauthorized" });
  }

  if (req.method === "GET") {
    const rows = await sql`
      SELECT key, value, (EXTRACT(EPOCH FROM updated_at) * 1000)::bigint AS updated_at
      FROM app_state`;
    return res.status(200).json(rows.map(r => ({ ...r, updated_at: Number(r.updated_at) })));
  }

  if (req.method === "PUT") {
    const { key, value, updated_at } = req.body || {};
    if (!ALLOWED_KEYS.has(key) || typeof updated_at !== "number" || value === undefined) {
      return res.status(400).json({ error: "bad request" });
    }
    // Only overwrite when the incoming copy is newer than what is stored.
    await sql`
      INSERT INTO app_state (key, value, updated_at)
      VALUES (${key}, ${JSON.stringify(value)}::jsonb, to_timestamp(${updated_at} / 1000.0))
      ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
        WHERE app_state.updated_at < EXCLUDED.updated_at`;
    return res.status(200).json({ ok: true });
  }

  res.setHeader("Allow", "GET, PUT");
  return res.status(405).json({ error: "method not allowed" });
}
