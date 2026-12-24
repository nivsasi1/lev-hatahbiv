/**
 * Cloudflare Worker — lev-hatahbiv dynamic API.
 *
 * The SAME Cloudflare project serves the static storefront (Frontend/dist via the
 * ASSETS binding) AND these /api/* endpoints. /api/* runs here; everything else
 * falls through to the static assets (with SPA fallback).
 *
 * Storage = D1 (see worker/schema.sql). Queries go through Drizzle ORM
 * (worker/db/schema.ts) — type-safe and parameterized.
 *
 * Public:  POST /api/validate-coupon, GET /api/welcome, POST /api/subscribe
 * Admin (JWT): GET/POST /api/admin/coupons, DELETE /api/admin/coupons/:code,
 *              GET /api/admin/subscribers, DELETE /api/admin/subscribers/:email,
 *              GET/POST /api/admin/settings
 * Payments (PayMe): POST /api/checkout -> generate-sale (hosted page, agorot),
 *              POST /api/payme-callback -> verify (amount + get-transactions
 *              re-query) + mark the order paid in D1 and CONSUME the single-use
 *              coupon (bump used_count). Invoice URL arrives IN the callback.
 *              POST /api/admin/orders/:id/refund -> refund-sale (full/partial,
 *              refunded_total ledger blocks double refunds).
 */
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { coupons, subscribers, settings, rateLimits, orders, refunds } from "./db/schema";
import { seoResponse } from "./seo";

// Minimal structural shape of the send_email binding's object API — the repo
// declares Env by hand (no generated worker-configuration.d.ts), so keep this
// narrow: exactly the fields notifyPaidOrder() uses.
type EmailSender = {
  send(msg: {
    to: string;
    from: { email: string; name?: string };
    replyTo?: string;
    subject: string;
    text: string;
  }): Promise<unknown>;
};

export interface Env {
  ASSETS: Fetcher; // the static storefront (Frontend/dist)
  DB: D1Database; // coupons / orders / subscribers / rate_limits / settings
  EMAIL?: EmailSender; // send_email binding — "new paid order" emails (wrangler.jsonc)
  ORDER_NOTIFY_EMAIL?: string; // comma-separated manager addresses; each must be a verified destination address
  ORDER_NOTIFY_WHATSAPP?: string; // secret: comma-separated "9725XXXXXXXX:callmebot-apikey" pairs
  ORDER_NOTIFY_TELEGRAM?: string; // secret: comma-separated "<botToken>@<chatId>" pairs (one group is enough)
  // secret: JSON for Meta's official WhatsApp Cloud API (dev-mode test number,
  // free for ≤5 verified recipients):
  // {"token":"...","phoneId":"...","to":["9725XXXXXXXX",...],"template":"order_notification","lang":"he","v":"v22.0"}
  ORDER_NOTIFY_METAWA?: string;
  ADMIN_JWT_SECRET: string; // must equal the backend's JWT SECRET (HS256)
  // ── PayMe (set via `wrangler secret put`) ──
  PAYME_SELLER_ID: string; // "MPL..." — the seller private key (sandbox/prod differ)
  PAYME_WEBHOOK_KEY: string; // our secret, embedded in sale_callback_url to auth callbacks
  PAYME_BASE_URL?: string; // sandbox default in wrangler.jsonc vars; prod = https://live.payme.io/api
  // OPTIONAL — refund-sale's docs mark a "payme_client_key" (partner key) as
  // required, but merchant accounts don't have one and generate-sale's docs
  // over-marked requirements the same way. If PayMe ever insists, set this
  // secret and it rides along on refund calls — no code change needed.
  PAYME_CLIENT_KEY?: string;
  CANONICAL_HOST?: string; // e.g. "www.lev-hatahbiv.com" — empty until the domain cutover (see worker/seo.ts)
}

type DB = DrizzleD1Database<Record<string, never>>;

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });

// ---------- security headers for the storefront (HTML + assets) ----------
// Added to every non-API response. The CSP is deliberately compatible with what
// the site already loads (Google Fonts, GA4/gtag, an optional Meta pixel, and
// product images from S3 or arbitrary manager-supplied https URLs) so it hardens
// without breaking the live shop. frame-ancestors 'none' stops clickjacking of
// /cart and /manage; 'unsafe-inline' is kept for script/style so the bundled app
// and inline styles keep working — the win here is the external-origin allowlist,
// object-src 'none', base-uri and form-action locks.
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://www.googleadservices.com https://connect.facebook.net https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  // connect-src MUST include the Render Express API — the /manage dashboard fetches
  // it cross-origin (login, products, publish, uploads). Omitting it breaks /manage.
  // The google.com/doubleclick hosts are for Google Ads conversion/remarketing
  // beacons (only fire once VITE_GADS_ID is set) — allowlisted now so enabling ads
  // later is config-only, no CSP edit.
  "connect-src 'self' https://lev-hatahbiv-api.onrender.com https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com https://www.googletagmanager.com https://connect.facebook.net https://www.facebook.com https://www.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://td.doubleclick.net https://stats.g.doubleclick.net https://cloudflareinsights.com",
  "frame-src https://googleads.g.doubleclick.net https://td.doubleclick.net https://bid.g.doubleclick.net https://www.facebook.com",
].join("; ");

function secureHeaders(resp: Response): Response {
  const h = new Headers(resp.headers);
  h.set("content-security-policy", CSP);
  h.set("x-frame-options", "DENY");
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "strict-origin-when-cross-origin");
  // HSTS on the shop domain only — deliberately NO includeSubDomains/preload so
  // the mail subdomain (mail.lev-hatahbiv.com) is never force-upgraded, and the
  // commitment stays reversible.
  h.set("strict-transport-security", "max-age=15552000");
  // camera=(self): the /manage barcode scanner needs getUserMedia, and the policy
  // is per-document — a manager who reaches /manage by clicking through the SPA
  // carries the home page's document with them, so scoping this to the /manage
  // path would silently break the scanner. "self" still means first-party code
  // only (no iframe is delegated the camera) and the browser's own permission
  // prompt is unchanged. Mic and geolocation stay fully off.
  h.set("permissions-policy", "geolocation=(), microphone=(), camera=(self), payment=()");
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
}

// ---------- admin auth: verify an HS256 JWT with Web Crypto (no libs) ----------
function b64urlToBytes(s: string): Uint8Array {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  s += "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function verifyJwt(
  token: string,
  secret: string
): Promise<Record<string, unknown> | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      b64urlToBytes(sig),
      new TextEncoder().encode(`${header}.${payload}`)
    );
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)));
    // require an expiry AND enforce it — a validly-signed token with no `exp`
    // must not live forever.
    if (typeof claims.exp !== "number" || Date.now() / 1000 > claims.exp) return null;
    return claims;
  } catch {
    return null;
  }
}

async function requireAdmin(request: Request, env: Env): Promise<boolean> {
  // Deny-all if the shared secret isn't configured — never accept a token
  // verified against an empty/undefined key.
  if (!env.ADMIN_JWT_SECRET) return false;
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const claims = await verifyJwt(auth.slice(7), env.ADMIN_JWT_SECRET);
  // require the manager role explicitly, not merely a valid signature.
  return claims !== null && claims.role === "manager";
}

// ---------- best-effort per-IP rate limit (D1 fixed window) ----------
async function isRateLimited(
  db: DB,
  ip: string,
  route: string,
  max = 20,
  windowSec = 60
): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const bucket = `${route}:${ip}`;
  const row = await db
    .select({ count: rateLimits.count, resetAt: rateLimits.resetAt })
    .from(rateLimits)
    .where(eq(rateLimits.bucket, bucket))
    .get();

  if (!row || now >= row.resetAt) {
    await db
      .insert(rateLimits)
      .values({ bucket, count: 1, resetAt: now + windowSec })
      .onConflictDoUpdate({
        target: rateLimits.bucket,
        set: { count: 1, resetAt: now + windowSec },
      })
      .run();
    return false;
  }
  if (row.count >= max) return true;
  await db
    .update(rateLimits)
    .set({ count: sql`${rateLimits.count} + 1` })
    .where(eq(rateLimits.bucket, bucket))
    .run();
  return false;
}

const normCode = (raw: unknown) => String(raw ?? "").trim().toUpperCase();
const clampPct = (n: unknown) => Math.min(Math.max(Math.round(Number(n) || 0), 1), 100);
const isEmail = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
// decodeURIComponent throws on malformed escapes (e.g. a lone "%") — never let
// that crash the route; return null and the caller answers 400.
const safeDecode = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

// constant-time string compare (for the webhook key) — avoids timing leaks
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- key/value settings (welcome-offer toggle + percent) ----------
async function getSetting(db: DB, key: string, fallback: string): Promise<string> {
  const row = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .get();
  return row?.value ?? fallback;
}
async function setSetting(db: DB, key: string, value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}

// Unambiguous alphabet (no 0/O/1/I/L) so a code is easy to read out / type.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function randomCode(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return `LEV-${s}`;
}

// ---------- POST /api/validate-coupon  { code } -> { valid, code?, percent? } ----------
async function validateCoupon(request: Request, db: DB): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "0.0.0.0";
  if (await isRateLimited(db, ip, "coupon")) {
    return json({ error: "יותר מדי ניסיונות — נסו שוב בעוד דקה" }, 429);
  }

  let body: { code?: string };
  try {
    body = (await request.json()) as { code?: string };
  } catch {
    return json({ error: "bad request" }, 400);
  }
  const code = normCode(body.code);
  if (!code) return json({ valid: false, error: "missing code" }, 400);

  const c = await db.select().from(coupons).where(eq(coupons.code, code)).get();

  // Never reveal which codes exist — any failure is just { valid:false }.
  if (!c || !c.active) return json({ valid: false });
  if (c.expiresAt && Date.now() > Date.parse(c.expiresAt)) return json({ valid: false });
  if (c.maxUses != null && c.usedCount >= c.maxUses) return json({ valid: false });

  return json({ valid: true, code: c.code, percent: c.percent });
}

// ---------- GET /api/welcome -> { enabled, percent } (for the signup dialog copy) ----------
async function welcomeInfo(db: DB): Promise<Response> {
  const enabled = (await getSetting(db, "welcome_enabled", "1")) === "1";
  const percent = clampPct(await getSetting(db, "welcome_percent", "10"));
  return json({ enabled, percent });
}

// ---------- POST /api/subscribe { email } -> { subscribed, code?, percent? } ----------
// Stores the subscriber and mints ONE single-use welcome coupon tied to the
// email. Idempotent: the same email always gets back its existing code.
async function subscribe(request: Request, db: DB): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "0.0.0.0";
  if (await isRateLimited(db, ip, "subscribe", 10, 60)) {
    return json({ error: "יותר מדי ניסיונות — נסו שוב בעוד דקה" }, 429);
  }

  let body: { email?: string };
  try {
    body = (await request.json()) as { email?: string };
  } catch {
    return json({ error: "bad request" }, 400);
  }
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!isEmail(email)) return json({ error: "אימייל לא תקין" }, 400);

  const now = new Date().toISOString();

  // Atomic gate: claim the subscriber row FIRST. The email is the PK, so only
  // ONE concurrent request creates it — that's the one allowed to mint. This
  // closes the check-then-act race that used to mint two codes for one email.
  const claim = await db
    .insert(subscribers)
    .values({ email, couponCode: null, createdAt: now })
    .onConflictDoNothing()
    .run();
  const weCreated = (claim.meta?.changes ?? 0) > 0;

  if (!weCreated) {
    // already subscribed — hand back the existing code (idempotent).
    const row = await db
      .select({ couponCode: subscribers.couponCode })
      .from(subscribers)
      .where(eq(subscribers.email, email))
      .get();
    if (row?.couponCode) {
      const c = await db
        .select({ percent: coupons.percent })
        .from(coupons)
        .where(and(eq(coupons.code, row.couponCode), eq(coupons.active, 1)))
        .get();
      if (c) return json({ subscribed: true, code: row.couponCode, percent: c.percent });
    }
    return json({ subscribed: true });
  }

  // We own a brand-new subscriber row. Mint a welcome coupon if the offer is on.
  const enabled = (await getSetting(db, "welcome_enabled", "1")) === "1";
  if (!enabled) return json({ subscribed: true });

  // Brake against mass email-farming (a real fix needs email verification —
  // see CLOUDFLARE.md). Cap total welcome mints/day; over the cap we still
  // subscribe but skip the code (the shopper falls back to a manual ask).
  if (await isRateLimited(db, "global", "welcome-mint", 500, 86400)) {
    return json({ subscribed: true });
  }

  const percent = clampPct(await getSetting(db, "welcome_percent", "10"));
  // mint a unique single-use code (retry on the rare PK collision)
  let code = "";
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = randomCode();
    try {
      await db
        .insert(coupons)
        .values({
          code: candidate,
          percent,
          kind: "welcome",
          email,
          maxUses: 1,
          usedCount: 0,
          active: 1,
          createdAt: now,
        })
        .run();
      code = candidate;
      break;
    } catch {
      /* code already exists — try another */
    }
  }
  if (!code) return json({ subscribed: true }); // subscriber saved; no code this time

  await db
    .update(subscribers)
    .set({ couponCode: code })
    .where(eq(subscribers.email, email))
    .run();
  return json({ subscribed: true, code, percent });
}

// ---------- newsletter unsubscribe (public, token-authenticated) ----------
// One-click opt-out for marketing email (חוק הספאם / תיקון 40). The link a
// future campaign email must carry is /api/unsubscribe?e=<email>&t=<token>,
// where token = HMAC-SHA256(email, ADMIN_JWT_SECRET) — unguessable and
// non-enumerable, so one subscriber can't remove another. Generate the matching
// token with unsubToken() when the campaign is built. NOTE: needs the
// `unsubscribed_at` column (see worker/schema.sql migration) — until that's run
// the update no-ops gracefully.
async function unsubToken(email: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(email.toLowerCase()));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

async function unsubscribe(request: Request, env: Env, db: DB): Promise<Response> {
  const url = new URL(request.url);
  const email = String(url.searchParams.get("e") || "").trim().toLowerCase();
  const token = String(url.searchParams.get("t") || "");
  const page = (inner: string, status = 200) =>
    new Response(
      `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">` +
        `<meta name="viewport" content="width=device-width, initial-scale=1">` +
        `<title>הסרה מרשימת התפוצה — לב התחביב</title>` +
        `<style>body{font-family:system-ui,Arial,sans-serif;background:#faf5ec;color:#2b2440;` +
        `display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px}` +
        `.card{background:#fff;border:2.5px solid #2b2440;border-radius:16px;padding:32px;max-width:460px;text-align:center}` +
        `a{color:#5b2d8e;font-weight:600}h1{margin:.2em 0}` +
        `button{background:#5b2d8e;color:#fff;border:none;border-radius:10px;padding:.7em 1.4em;` +
        `font-size:1rem;font-weight:700;cursor:pointer}</style></head>` +
        `<body><div class="card"><h1>לב התחביב</h1>${inner}` +
        `<p><a href="https://lev-hatahbiv.com/">חזרה לחנות ←</a></p></div></body></html>`,
      {
        status,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "x-content-type-options": "nosniff",
          "x-frame-options": "DENY",
          "referrer-policy": "strict-origin-when-cross-origin",
          "cache-control": "no-store",
        },
      }
    );

  if (!email || !token || !env.ADMIN_JWT_SECRET) return page("<p>הקישור אינו תקין.</p>", 400);
  const expected = await unsubToken(email, env.ADMIN_JWT_SECRET);
  if (!safeEqual(token, expected)) return page("<p>הקישור אינו תקין או שפג תוקפו.</p>", 400);

  // GET only shows a confirmation — mail scanners (Outlook SafeLinks, Proofpoint
  // and friends) prefetch every campaign link with the valid token, so the
  // actual opt-out must require the human's POST. The form posts back to this
  // same URL, query string included.
  if (request.method === "GET") {
    return page(
      `<p>להסרת <b>${escapeHtml(email)}</b> מרשימת התפוצה שלנו, לחצו על הכפתור:</p>` +
        `<form method="post"><button type="submit">הסירו אותי מהרשימה</button></form>`
    );
  }

  try {
    // raw SQL (not the Drizzle schema) so this is the ONLY write that references
    // unsubscribed_at — see the note in worker/db/schema.ts.
    await db.run(
      sql`UPDATE subscribers SET unsubscribed_at = ${new Date().toISOString()} WHERE email = ${email}`
    );
  } catch (err) {
    // Most likely the unsubscribed_at migration hasn't run — don't 500 the
    // shopper, but LOUDLY log it: a silently dropped opt-out is a spam-law
    // violation waiting for the next campaign.
    console.error("[unsubscribe] UPDATE failed — is the unsubscribed_at column migrated?", err);
    return page("<p>בקשת ההסרה התקבלה ותטופל. תודה.</p>");
  }
  return page(
    "<p>הוסרתם מרשימת התפוצה שלנו. לא יישלח אליכם עוד דיוור פרסומי. אפשר תמיד להצטרף מחדש מהאתר.</p>"
  );
}

// ---------- admin coupon CRUD (manager dashboard, JWT-protected) ----------
// Only manager coupons here — per-subscriber welcome codes are managed via the
// subscribers list, so they don't flood the editor. Output keeps the snake_case
// shape the dashboard already consumes.
async function listCoupons(db: DB): Promise<Response> {
  const rows = await db
    .select()
    .from(coupons)
    .where(eq(coupons.kind, "manager"))
    .orderBy(desc(coupons.createdAt))
    .all();
  return json({
    coupons: rows.map((r) => ({
      code: r.code,
      percent: r.percent,
      kind: r.kind,
      email: r.email,
      max_uses: r.maxUses,
      used_count: r.usedCount,
      active: r.active,
      created_at: r.createdAt,
      expires_at: r.expiresAt,
    })),
  });
}

async function createCoupon(request: Request, db: DB): Promise<Response> {
  let body: { code?: string; percent?: number; maxUses?: number | null };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "bad request" }, 400);
  }
  const code = normCode(body.code);
  if (!code) return json({ error: "missing code" }, 400);
  const percent = clampPct(body.percent);
  // manager coupons: maxUses null => unlimited, or a positive cap
  const maxUses =
    body.maxUses === null || body.maxUses === undefined
      ? null
      : Math.max(1, Math.round(Number(body.maxUses)));

  await db
    .insert(coupons)
    .values({
      code,
      percent,
      kind: "manager",
      maxUses,
      usedCount: 0,
      active: 1,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: coupons.code,
      set: { percent, maxUses, active: 1, kind: "manager" },
    })
    .run();

  return json({ ok: true, code, percent, maxUses });
}

async function deleteCoupon(db: DB, code: string): Promise<Response> {
  await db.delete(coupons).where(eq(coupons.code, normCode(code))).run();
  return json({ ok: true });
}

// ---------- admin subscribers (JWT) ----------
async function listSubscribers(db: DB): Promise<Response> {
  // unsubscribed_at is deliberately absent from the Drizzle schema (see the note
  // in worker/db/schema.ts), so read it with raw SQL — the dashboard MUST see
  // opt-outs or the next campaign mails people who unsubscribed. On a D1 that
  // predates the migration the raw query fails; fall back to the schema query.
  try {
    const rows = (await db.all(
      sql`SELECT email, coupon_code, created_at, unsubscribed_at FROM subscribers ORDER BY created_at DESC`
    )) as { email: string; coupon_code: string | null; created_at: string; unsubscribed_at: string | null }[];
    return json({
      subscribers: rows.map((r) => ({
        email: r.email,
        coupon_code: r.coupon_code,
        created_at: r.created_at,
        unsubscribed_at: r.unsubscribed_at ?? null,
      })),
    });
  } catch {
    const rows = await db
      .select()
      .from(subscribers)
      .orderBy(desc(subscribers.createdAt))
      .all();
    return json({
      subscribers: rows.map((r) => ({
        email: r.email,
        coupon_code: r.couponCode,
        created_at: r.createdAt,
        unsubscribed_at: null,
      })),
    });
  }
}

async function deleteSubscriber(db: DB, email: string): Promise<Response> {
  await db
    .delete(subscribers)
    .where(eq(subscribers.email, String(email).trim().toLowerCase()))
    .run();
  return json({ ok: true });
}

// ---------- admin settings: welcome-offer toggle + percent (JWT) ----------
async function getAdminSettings(db: DB): Promise<Response> {
  return json({
    welcomeEnabled: (await getSetting(db, "welcome_enabled", "1")) === "1",
    welcomePercent: clampPct(await getSetting(db, "welcome_percent", "10")),
  });
}

async function saveAdminSettings(request: Request, db: DB): Promise<Response> {
  let body: { welcomeEnabled?: boolean; welcomePercent?: number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "bad request" }, 400);
  }
  if (typeof body.welcomeEnabled === "boolean") {
    await setSetting(db, "welcome_enabled", body.welcomeEnabled ? "1" : "0");
  }
  if (body.welcomePercent !== undefined) {
    await setSetting(db, "welcome_percent", String(clampPct(body.welcomePercent)));
  }
  return getAdminSettings(db);
}

// ---------- PayMe checkout (generate-sale) + callback ----------
// Authoritative prices AND product names live in the generated
// /checkout-pricing.json asset, so we recompute totals server-side and never
// trust anything the client sends about money or item identity.
// MONEY RULE: agorot (integer) EVERYWHERE — D1 and PayMe both use agorot, so
// there is NO unit conversion anywhere in the payment path. Requests are JSON.
const paymeBase = (env: Env) =>
  (env.PAYME_BASE_URL || "https://sandbox.payme.io/api").replace(/\/$/, "");
type Pricing = {
  freeShippingFrom: number;
  // between `from` and freeShippingFrom every method costs `price` (agorot)
  reducedShipping?: { from: number; price: number };
  delivery: Record<string, number>;
  prices: Record<string, number>;
  names?: Record<string, string>; // server-authoritative product names
  soldOut?: string[]; // ids out of stock — rejected at checkout (server-authoritative)
  pickupOnly?: string[]; // ids that can't ship — courier rejected, pickup only
  variants?: Record<string, Record<string, number>>; // id -> variant key -> unit agorot
  variantSoldOut?: Record<string, string[]>; // id -> sold-out variant keys
  couponExcluded?: string[]; // ids that never get coupon discounts
};
let pricingCache: Pricing | null = null;
async function loadPricing(request: Request, env: Env): Promise<Pricing | null> {
  if (pricingCache) return pricingCache;
  try {
    const url = new URL("/checkout-pricing.json", new URL(request.url).origin);
    const res = await env.ASSETS.fetch(new Request(url.toString()));
    if (!res.ok) return null;
    pricingCache = (await res.json()) as Pricing;
    return pricingCache;
  } catch {
    return null;
  }
}

// payer validation — MUST stay identical to the cart form's client-side rules
// (a full name + Israeli mobile go on the PayMe sale and the invoice).
type Payer = { name: string; phone: string; email: string };
function validatePayer(
  raw: { name?: string; phone?: string; email?: string } | undefined
): { ok: true; payer: Payer } | { ok: false; error: string } {
  const name = String(raw?.name ?? "").trim().replace(/\s+/g, " ");
  const words = name ? name.split(" ") : [];
  if (words.length < 2 || words.some((w) => w.length < 2)) {
    return { ok: false, error: "נא למלא שם מלא (פרטי ומשפחה)" };
  }
  const phone = String(raw?.phone ?? "").replace(/[\s-]/g, "");
  if (!/^05\d{8}$/.test(phone)) {
    return { ok: false, error: "מספר נייד לא תקין (05XXXXXXXX)" };
  }
  // required: PayMe sends the payment confirmation + invoice to it (sale_email)
  const email = String(raw?.email ?? "").trim();
  if (!email) return { ok: false, error: "נא למלא אימייל לקבלת החשבונית" };
  if (!isEmail(email)) return { ok: false, error: "אימייל לא תקין" };
  return { ok: true, payer: { name, phone, email } };
}

// shipping address — required only when the order ships (courier), never for
// pickup. MUST stay identical to the cart form's client-side rules. A pickup
// order may still carry a note ("אגיע ביום חמישי", "לארוז כמתנה"): it is kept in
// the same JSON with an empty address, which every reader already skips.
type Shipping = { street: string; city: string; apt: string; zip: string; notes: string };
function validateShipping(
  deliveryKey: string,
  raw: { street?: string; city?: string; apt?: string; zip?: string; notes?: string } | undefined
): { ok: true; shipping: Shipping | null } | { ok: false; error: string } {
  if (deliveryKey === "pickup") {
    const notes = String(raw?.notes ?? "").trim().slice(0, 200);
    return { ok: true, shipping: notes ? { street: "", city: "", apt: "", zip: "", notes } : null };
  }
  const street = String(raw?.street ?? "").trim();
  const city = String(raw?.city ?? "").trim();
  if (street.length < 2 || city.length < 2) {
    return { ok: false, error: "נא למלא כתובת למשלוח (רחוב ומספר, ועיר)" };
  }
  return {
    ok: true,
    shipping: {
      street: street.slice(0, 120),
      city: city.slice(0, 60),
      apt: String(raw?.apt ?? "").trim().slice(0, 60),
      zip: String(raw?.zip ?? "").trim().slice(0, 12),
      notes: String(raw?.notes ?? "").trim().slice(0, 200),
    },
  };
}

// server-side coupon check (mirrors validate-coupon); returns the percent or null
async function couponPercent(db: DB, rawCode: string): Promise<number | null> {
  const code = normCode(rawCode);
  if (!code) return null;
  const c = await db.select().from(coupons).where(eq(coupons.code, code)).get();
  if (!c || !c.active) return null;
  if (c.expiresAt && Date.now() > Date.parse(c.expiresAt)) return null;
  if (c.maxUses != null && c.usedCount >= c.maxUses) return null;
  return c.percent;
}

// shared cart math (used by card checkout AND the WhatsApp order log) so both
// record identical, server-authoritative totals in agorot.
type CartResult =
  | {
      ok: true;
      lines: { id: string; name: string; qty: number; price: number; variant?: string }[];
      subtotal: number;
      discount: number;
      shipping: number;
      total: number;
      couponCode: string | null;
      deliveryKey: string;
    }
  | { ok: false; error: string };

async function computeCart(
  pricing: Pricing,
  db: DB,
  rawItems: { id?: string; name?: string; qty?: number; variant?: string }[],
  rawDelivery: string | undefined,
  rawCoupon: string | undefined
): Promise<CartResult> {
  // server-authoritative availability — a sold-out or pickup-only id can never
  // be charged/shipped just because it lingered in a client's saved cart.
  const soldOut = new Set(pricing.soldOut ?? []);
  const pickupOnly = new Set(pricing.pickupOnly ?? []);
  const couponExcluded = new Set(pricing.couponExcluded ?? []);

  let subtotal = 0;
  let discountable = 0; // coupon base: subtotal minus coupon-excluded lines
  let hasPickupOnly = false;
  const lines: { id: string; name: string; qty: number; price: number; variant?: string }[] = [];
  for (const it of rawItems) {
    const id = String(it.id ?? "");
    let unit = pricing.prices[id];
    const qty = Math.max(1, Math.floor(Number(it.qty) || 0));
    if (!(unit > 0)) return { ok: false, error: "מוצר לא תקין בעגלה" };
    if (soldOut.has(id)) {
      const n = pricing.names?.[id] ?? "אחד המוצרים";
      return { ok: false, error: `${n} אזל מהמלאי — הסירו אותו מהעגלה כדי להמשיך` };
    }
    if (pickupOnly.has(id)) hasPickupOnly = true;
    // the name is resolved SERVER-side from the same asset as the price — the
    // owner must ship the product we actually charged for, so a client-sent
    // name can never decide what appears on the order.
    let name = pricing.names?.[id] ?? String(it.name ?? "").slice(0, 120);
    // variant-aware pricing: a line that names a variant is priced by it (and
    // its stock checked); a line without one keeps the base price — that base
    // is the CHEAPEST variant, so a stale client can never be overcharged.
    const variantKey = typeof it.variant === "string" ? it.variant.slice(0, 120) : "";
    const productVariants = pricing.variants?.[id];
    let variant: string | undefined;
    if (productVariants && variantKey) {
      const vUnit = productVariants[variantKey];
      if (!(vUnit > 0)) {
        return { ok: false, error: `${name}: האפשרות שנבחרה כבר לא קיימת — הסירו והוסיפו מחדש` };
      }
      if ((pricing.variantSoldOut?.[id] ?? []).includes(variantKey)) {
        return { ok: false, error: `${name} (${variantKey}) אזל מהמלאי — הסירו אותו מהעגלה כדי להמשיך` };
      }
      unit = vUnit;
      variant = variantKey;
      name = `${name} — ${variantKey}`.slice(0, 160);
    }
    subtotal += unit * qty;
    if (!couponExcluded.has(id)) discountable += unit * qty;
    lines.push({ id, name, qty, price: unit, ...(variant ? { variant } : {}) });
  }
  if (!lines.length) return { ok: false, error: "העגלה ריקה" };

  let discount = 0;
  let couponCode: string | null = null;
  if (rawCoupon) {
    const pct = await couponPercent(db, rawCoupon);
    if (pct) {
      // coupon applies only to non-excluded lines; 10-agorot grid (matches cart)
      discount = Math.round((discountable * pct) / 100 / 10) * 10;
      couponCode = normCode(rawCoupon);
    }
  }

  // registered mail ("mail") was dropped 2026-10: a cart tab opened before that
  // may still send it — refuse rather than silently turning it into free pickup
  if (String(rawDelivery) === "mail") {
    return { ok: false, error: "דואר רשום כבר לא זמין — בחרו משלוח עד הבית או איסוף מהחנות" };
  }
  const deliveryKey = ["pickup", "courier"].includes(String(rawDelivery))
    ? String(rawDelivery)
    : "pickup";
  // a pickup-only item can't be shipped — force the shopper to choose pickup
  if (hasPickupOnly && deliveryKey !== "pickup") {
    return { ok: false, error: "אחד המוצרים בעגלה זמין לאיסוף עצמי בלבד — בחרו איסוף מהחנות" };
  }
  // shipping tiers (mirrored in CartPage): free above freeShippingFrom, the
  // reduced flat price above reducedShipping.from, full method price below
  const freeShip = subtotal >= pricing.freeShippingFrom;
  let shipping = 0;
  if (deliveryKey !== "pickup" && !freeShip) {
    const base = pricing.delivery[deliveryKey] ?? 0;
    const red = pricing.reducedShipping;
    shipping = red && subtotal >= red.from ? Math.min(red.price, base) : base;
  }
  const total = subtotal - discount + shipping;
  return { ok: true, lines, subtotal, discount, shipping, total, couponCode, deliveryKey };
}

// PayMe's `installments`: 102–112 = the buyer picks, up to the last two digits.
// Cards only — Bit / Apple Pay / Google Pay stay a single payment.
const UP_TO_3_INSTALLMENTS = "103";
const SINGLE_PAYMENT = "1";
const INSTALLMENTS_REFUSED = 351;

type PaymeSale = {
  status_code?: number;
  status_error_code?: number;
  sale_url?: string;
  payme_sale_id?: string;
};

// POST /api/checkout { items:[{id,name?,qty}], delivery, couponCode?, payer }
// -> creates a D1 order + a PayMe sale, returns { url } (the hosted payment page).
async function checkout(request: Request, env: Env, db: DB): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "0.0.0.0";
  if (await isRateLimited(db, ip, "checkout", 20, 60)) {
    return json({ error: "יותר מדי ניסיונות — נסו שוב בעוד דקה" }, 429);
  }

  let body: {
    items?: { id?: string; name?: string; qty?: number; variant?: string }[];
    delivery?: string;
    couponCode?: string;
    payer?: { name?: string; email?: string; phone?: string };
    shipping?: { street?: string; city?: string; apt?: string; zip?: string; notes?: string };
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "bad request" }, 400);
  }

  const p = validatePayer(body.payer);
  if (!p.ok) return json({ error: p.error }, 400);
  const payer = p.payer;

  const pricing = await loadPricing(request, env);
  if (!pricing) return json({ error: "שגיאה זמנית, נסו שוב" }, 500);

  const c = await computeCart(
    pricing,
    db,
    Array.isArray(body.items) ? body.items : [],
    body.delivery,
    body.couponCode
  );
  if (!c.ok) return json({ error: c.error }, 400);
  const { lines, subtotal, discount, total, couponCode, deliveryKey } = c;
  if (total < 500) return json({ error: "סכום מינימלי לתשלום באתר הוא ₪5" }, 400);

  // a shipping address is required once the order actually ships (courier)
  const ship = validateShipping(deliveryKey, body.shipping);
  if (!ship.ok) return json({ error: ship.error }, 400);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .insert(orders)
    .values({
      id,
      createdAt: now,
      items: JSON.stringify(lines),
      subtotal,
      couponCode,
      discount,
      delivery: deliveryKey,
      shipping: ship.shipping ? JSON.stringify(ship.shipping) : null,
      total,
      status: "new",
      payerName: payer.name,
      payerEmail: payer.email || null,
      payerPhone: payer.phone,
    })
    .run();

  // create the PayMe sale (server-side, with the secret seller id). PayMe is
  // agorot-native like our D1 — no unit conversion anywhere.
  const origin = new URL(request.url).origin;
  const payload: Record<string, unknown> = {
    seller_payme_id: env.PAYME_SELLER_ID,
    sale_price: total, // agorot, integer (min 500 enforced above)
    currency: "ILS",
    product_name: `הזמנה מאתר לב התחביב - ${lines.length} פריטים`,
    transaction_id: id, // echoed in the callback -> locates the order
    sale_callback_url: `${origin}/api/payme-callback?key=${encodeURIComponent(env.PAYME_WEBHOOK_KEY)}`,
    sale_return_url: `${origin}/thank-you?order=${id}`,
    // without a cancel target a shopper who abandons / fails 3DS is left on
    // PayMe's page instead of coming back to their cart
    cancel_url: `${origin}/cart`,
    sale_payment_method: "multi", // card + Bit + Apple/Google Pay (per enabled services)
    language: "he",
    sale_name: payer.name,
    sale_mobile: payer.phone,
    ...(payer.email ? { sale_email: payer.email } : {}),
  };

  const generateSale = async (installments: string) => {
    try {
      const res = await fetch(`${paymeBase(env)}/generate-sale`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ ...payload, installments }),
      });
      return await res.json<PaymeSale>();
    } catch {
      return null;
    }
  };

  let sale = await generateSale(UP_TO_3_INSTALLMENTS);
  // 351 = PayMe refused the installments value: sell in one payment rather than
  // lose the order.
  if (sale?.status_error_code === INSTALLMENTS_REFUSED) {
    sale = await generateSale(SINGLE_PAYMENT);
  }

  // payme_sale_id is REQUIRED, not optional: the whole paid-gate (callback match
  // + get-transactions re-query + self-heal) keys off it, so a sale without one
  // could never be settled — fail here rather than send the shopper to pay into
  // an order we can never confirm.
  const saleId = String(sale?.payme_sale_id ?? "");
  if (!sale || sale.status_code !== 0 || !sale.sale_url || !saleId) {
    await db.update(orders).set({ status: "failed" }).where(eq(orders.id, id)).run();
    return json({ error: "לא ניתן לפתוח עמוד תשלום כרגע, נסו שוב" }, 502);
  }

  // remember the sale id — the callback must reference it AND the re-query uses it
  await db.update(orders).set({ paymeSaleId: saleId }).where(eq(orders.id, id)).run();

  return json({ url: sale.sale_url, orderId: id }); // PayMe hosted payment page
}

// Re-query PayMe for the authoritative sale state (get-transactions, per PayMe
// support this is THE recommended confirmation). Merchant accounts get NO
// payme_signature on callbacks (partner/marketplace accounts only — confirmed by
// PayMe support 2026-08), so this authenticated round-trip — it uses our secret
// seller key and can't be spoofed — is the ONLY trustworthy "money moved" gate.
// Returns a TRI-STATE: "paid" / "unpaid" / "unknown" (unreachable or a shape we
// don't recognise — never a false "paid").
// TODO(sandbox): confirm get-transactions' exact request/response shape on the
// first sandbox run; we read a few plausible paths and fail to "unknown".
type PaidCheck = "paid" | "unpaid" | "unknown";
// `detail` is a short, secret-free trace of what PayMe answered — surfaced via
// /api/order-status?debug=1 so a stuck order can be diagnosed without log access.
type PaidProbe = { verdict: PaidCheck; detail: string };

// An installment sale is reported as a first payment + N-1 equal ones. PayMe
// doesn't document whether transaction_price is then the full amount, so the
// paid-gate also accepts a schedule that adds up to the exact order total.
function installmentsTotal(tx: Record<string, unknown>): number | null {
  const count = Number(tx.sale_installments);
  if (!(count > 1)) return null;
  return (
    Number(tx.transaction_first_payment) +
    Number(tx.transaction_periodical_payment) * (count - 1)
  );
}

// PayMe's public v1.0 reference documents NO sale-status endpoint; the name
// `get-transactions` comes from PayMe support. So we try the plausible shapes and
// report which one answered — never inventing a "paid" we didn't see.
async function probePayMeSale(
  order: typeof orders.$inferSelect,
  env: Env
): Promise<PaidProbe> {
  const saleId = order.paymeSaleId;
  if (!saleId) return { verdict: "unknown", detail: "no-sale-id" };
  const candidates = [
    { path: "get-transactions", body: { payme_sale_id: saleId } },
    { path: "get-sales", body: { payme_sale_id: saleId } },
    { path: "get-transactions", body: { payme_transaction_id: saleId } },
  ];
  const notes: string[] = [];
  for (const c of candidates) {
    try {
      const res = await fetch(`${paymeBase(env)}/${c.path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ seller_payme_id: env.PAYME_SELLER_ID, ...c.body }),
      });
      const text = await res.text();
      let j: any = null;
      try {
        j = JSON.parse(text);
      } catch {
        notes.push(`${c.path}:${res.status}:non-json`);
        continue;
      }
      if (j?.status_code !== 0) {
        notes.push(`${c.path}:${res.status}:sc=${j?.status_code}`);
        continue;
      }
      // locate OUR sale: a list, or a single object echoed back
      const list: any[] = Array.isArray(j.items)
        ? j.items
        : Array.isArray(j.sales)
        ? j.sales
        : [j];
      // an EXACT sale-id match is the strong binding; a lone unmatched row is a
      // weak fallback and is held to a stricter bar below.
      // NOTE: generate-sale returns `payme_sale_id`, but get-transactions returns
      // the SAME id under `sale_payme_id` (names transposed) — accept both.
      const exact = list.find(
        (s) => String(s?.sale_payme_id ?? s?.payme_sale_id ?? "") === saleId
      );
      const tx = exact ?? (list.length === 1 ? list[0] : null);
      if (!tx) {
        notes.push(`${c.path}:no-match`);
        continue;
      }
      const status = String(tx.sale_status ?? tx.status ?? "").toLowerCase();
      if (!status) {
        notes.push(`${c.path}:no-status`);
        continue;
      }
      if (status !== "completed") {
        return { verdict: "unpaid", detail: `${c.path}:status=${status}` };
      }
      // `transaction_price` is THE documented amount on a get-transactions row,
      // in integer agorot (same unit we send). NOT transaction_price_after_fees
      // (a string, net of PayMe's cut). The rest are legacy/defensive fallbacks.
      const priceRaw =
        tx.transaction_price ?? tx.price ?? tx.sale_price ?? tx.amount ?? tx.total;
      const price = Number(priceRaw);
      if (!Number.isFinite(price)) {
        // We can't read the amount under any known key. If the sale matched by
        // its unique sale id — which WE created server-side with a fixed price —
        // "completed" is already proof enough; the amount was never in the
        // shopper's control. Report the field names so this can be tightened.
        const keys = Object.keys(tx).join(",").slice(0, 400);
        if (exact) return { verdict: "paid", detail: `${c.path}:completed:no-price:${keys}` };
        return { verdict: "unknown", detail: `${c.path}:no-price:${keys}` };
      }
      if (price !== order.total && installmentsTotal(tx) !== order.total) {
        return { verdict: "unpaid", detail: `${c.path}:price=${price}!=${order.total}` };
      }
      return { verdict: "paid", detail: `${c.path}:completed` };
    } catch {
      notes.push(`${c.path}:threw`);
    }
  }
  return { verdict: "unknown", detail: notes.join("|").slice(0, 160) || "no-answer" };
}

// ---------- "new paid order" email to the manager ----------
// Cloudflare Email Sending to a VERIFIED destination address — free on every
// plan. Best-effort by design: the order is already paid when this runs, so the
// caller wraps it in try/catch and a failure only leaves a log line.
const agorotIls = (agorot: number): string => {
  const n = Math.round(agorot) / 100; // integer agorot -> ₪50 / ₪119.90 (as the site)
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
};

// The human-readable order summary both notification channels send (email +
// WhatsApp). Item lines are capped so a giant cart can't blow WhatsApp's
// GET-URL length; the email loses nothing that matters either.
function paidOrderText(order: typeof orders.$inferSelect): string {
  let items: { name?: string; qty?: number; price?: number }[] = [];
  try {
    items = JSON.parse(order.items) ?? [];
  } catch {
    /* malformed items JSON — still send the totals */
  }
  const MAX_LINES = 25;
  const lines = items
    .slice(0, MAX_LINES)
    .map((i) => `• ${i.name ?? "?"} ×${i.qty ?? 1} — ₪${agorotIls((i.price ?? 0) * (i.qty ?? 1))}`);
  if (items.length > MAX_LINES) lines.push(`… ועוד ${items.length - MAX_LINES} פריטים`);
  let shipLine = "";
  let noteLine = "";
  if (order.shipping) {
    try {
      const s = JSON.parse(order.shipping) as Record<string, string>;
      shipLine = [s.street, s.apt, s.city, s.zip].filter(Boolean).join(", ");
      noteLine = s.notes || "";
    } catch {
      /* ignore */
    }
  }
  const deliveryLabel =
    order.delivery === "courier" ? "משלוח שליח" : order.delivery === "mail" ? "דואר רשום" : "איסוף עצמי";
  return [
    `הזמנה חדשה שולמה באתר לב התחביב! 🎨`,
    ``,
    ...lines,
    ``,
    `אספקה: ${deliveryLabel}`,
    shipLine ? `כתובת: ${shipLine}` : null,
    noteLine ? `הערה: ${noteLine}` : null,
    order.couponCode ? `קופון: ${order.couponCode} (הנחה ₪${agorotIls(order.discount)})` : null,
    `סה"כ ששולם: ₪${agorotIls(order.total)}`,
    ``,
    `לקוח: ${[order.payerName, order.payerPhone, order.payerEmail].filter(Boolean).join(" · ")}`,
    `מזהה הזמנה: ${order.id}`,
    `ניהול הזמנות: https://lev-hatahbiv.com/manage`,
  ]
    .filter((l): l is string => l !== null)
    .join("\n");
}

async function notifyPaidOrder(order: typeof orders.$inferSelect, env: Env): Promise<void> {
  const recipients = (env.ORDER_NOTIFY_EMAIL || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!env.EMAIL || recipients.length === 0) return; // not configured — skip silently
  const text = paidOrderText(order);
  // one send per recipient — an address that is still unverified (or bounced)
  // must never block the others from getting the order
  for (const to of recipients) {
    try {
      await env.EMAIL.send({
        to,
        from: { email: "orders@lev-hatahbiv.com", name: "לב התחביב — אתר" },
        ...(order.payerEmail ? { replyTo: order.payerEmail } : {}), // reply goes straight to the shopper
        subject: `🎨 הזמנה חדשה — ₪${agorotIls(order.total)}${order.payerName ? ` (${order.payerName})` : ""}`,
        text,
      });
    } catch (err) {
      console.error(`[notify] paid-order email to ${to} failed:`, err);
    }
  }
}

// ---------- "new paid order" WhatsApp via CallMeBot (free) ----------
// One-time setup PER MANAGER, on their own phone: save +34 644 51 95 23 as a
// contact, WhatsApp it the message "I allow callmebot to send me messages",
// and it replies with a personal apikey. The ORDER_NOTIFY_WHATSAPP secret is
// comma-separated "9725XXXXXXXX:apikey" pairs. Best-effort like the email —
// a dead key or a CallMeBot hiccup never blocks the order or other recipients.
async function notifyPaidOrderWhatsApp(
  order: typeof orders.$inferSelect,
  env: Env
): Promise<void> {
  const pairs = (env.ORDER_NOTIFY_WHATSAPP || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (pairs.length === 0) return; // not configured — skip silently
  const text = paidOrderText(order);
  for (const pair of pairs) {
    const sep = pair.indexOf(":");
    if (sep < 1) continue; // malformed entry — skip, don't block the rest
    const phone = pair.slice(0, sep).trim();
    const key = pair.slice(sep + 1).trim();
    try {
      const url =
        `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}` +
        `&apikey=${encodeURIComponent(key)}&text=${encodeURIComponent(text)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) {
        console.error(`[notify] whatsapp to …${phone.slice(-3)} failed: ${res.status}`);
      }
    } catch (err) {
      console.error(`[notify] whatsapp to …${phone.slice(-3)} failed:`, err);
    }
  }
}

// ---------- "new paid order" Telegram ----------
// Uses the same bot the watchdog alerts through (or any bot): add the bot to a
// managers' group, and the secret is "<botToken>@<chatId>" (comma-separated for
// several chats — a token contains ":" so "@" is the separator; group ids are
// negative numbers). Best-effort like the other channels.
async function notifyPaidOrderTelegram(
  order: typeof orders.$inferSelect,
  env: Env
): Promise<void> {
  const pairs = (env.ORDER_NOTIFY_TELEGRAM || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (pairs.length === 0) return; // not configured — skip silently
  const text = paidOrderText(order);
  for (const pair of pairs) {
    const at = pair.lastIndexOf("@");
    if (at < 1) continue; // malformed entry — skip, don't block the rest
    const token = pair.slice(0, at).trim();
    const chatId = pair.slice(at + 1).trim();
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        console.error(`[notify] telegram to chat ${chatId} failed: ${res.status}`);
      }
    } catch (err) {
      console.error(`[notify] telegram to chat ${chatId} failed:`, err);
    }
  }
}

// ---------- "new paid order" WhatsApp via Meta's Cloud API (official) ----------
// Business-initiated messages outside a 24h session MUST be an approved
// template, and template parameters may not contain newlines/tabs — so the
// order is flattened into 5 single-line params matching the
// "order_notification" template (body text documented in DEPLOY.md).
// Free on a dev-mode app: the Meta test number + up to 5 verified recipients.

// a Cloud-API-safe template parameter: single line, bounded, never empty
const waParam = (s: string, max = 900): string =>
  s.replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, max) || "-";

async function notifyPaidOrderMetaWA(
  order: typeof orders.$inferSelect,
  env: Env
): Promise<void> {
  if (!env.ORDER_NOTIFY_METAWA) return; // not configured — skip silently
  let cfg: {
    token?: string;
    phoneId?: string;
    to?: string[];
    template?: string;
    lang?: string;
    v?: string;
  };
  try {
    cfg = JSON.parse(env.ORDER_NOTIFY_METAWA);
  } catch {
    console.error("[notify] ORDER_NOTIFY_METAWA is not valid JSON — skipping");
    return;
  }
  const recipients = (cfg.to ?? []).map((s) => String(s).trim()).filter(Boolean);
  if (!cfg.token || !cfg.phoneId || recipients.length === 0) return;

  let items: { name?: string; qty?: number; price?: number }[] = [];
  try {
    items = JSON.parse(order.items) ?? [];
  } catch {
    /* malformed items JSON — still send the totals */
  }
  // items as one bounded line: "name ×qty (₪total) | ..." — stop before the cap
  // rather than cutting a product name in half
  const itemParts = items.map(
    (i) => `${i.name ?? "?"} ×${i.qty ?? 1} (₪${agorotIls((i.price ?? 0) * (i.qty ?? 1))})`
  );
  const kept: string[] = [];
  let used = 0;
  for (let i = 0; i < itemParts.length; i++) {
    if (used + itemParts[i].length > 800) {
      kept.push(`… ועוד ${itemParts.length - i} פריטים`);
      break;
    }
    kept.push(itemParts[i]);
    used += itemParts[i].length + 3;
  }
  let shipLine = "";
  let noteLine = "";
  if (order.shipping) {
    try {
      const s = JSON.parse(order.shipping) as Record<string, string>;
      shipLine = [s.street, s.apt, s.city, s.zip].filter(Boolean).join(", ");
      noteLine = s.notes || "";
    } catch {
      /* ignore */
    }
  }
  const deliveryLabel =
    order.delivery === "courier" ? "משלוח שליח" : order.delivery === "mail" ? "דואר רשום" : "איסוף עצמי";
  const params = [
    waParam(kept.join(" | ")),
    waParam(
      `₪${agorotIls(order.total)}` +
        (order.couponCode ? ` (קופון ${order.couponCode}, הנחה ₪${agorotIls(order.discount)})` : "")
    ),
    waParam(deliveryLabel + (shipLine ? ` — ${shipLine}` : "") + (noteLine ? ` · הערה: ${noteLine}` : "")),
    waParam([order.payerName, order.payerPhone, order.payerEmail].filter(Boolean).join(" · ")),
    waParam(order.id),
  ];

  const api = `https://graph.facebook.com/${cfg.v || "v22.0"}/${cfg.phoneId}/messages`;
  for (const to of recipients) {
    try {
      const res = await fetch(api, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: cfg.template || "order_notification",
            language: { code: cfg.lang || "he" },
            components: [
              {
                type: "body",
                parameters: params.map((text) => ({ type: "text", text })),
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        // Meta's error JSON is the only way to debug template/window issues —
        // log a bounded slice (it never echoes the token)
        const body = await res.text().catch(() => "");
        console.error(
          `[notify] meta-wa to …${to.slice(-3)} failed: ${res.status} ${body.slice(0, 300)}`
        );
      }
    } catch (err) {
      console.error(`[notify] meta-wa to …${to.slice(-3)} failed:`, err);
    }
  }
}

// shared by the callback AND the order-status self-heal: re-query PayMe, and only
// if the money really moved, atomically flip the order to paid + consume the
// coupon. The WHERE status IN ('new','failed') makes the flip idempotent —
// duplicate callbacks can't double-consume. An affirmative "paid" from the
// re-query is ALWAYS required — the callback alone is only key-authenticated
// (no signature on merchant accounts), so it is a trigger, never proof.
// Returns the re-query verdict so the CALLER can react correctly:
//   "paid"    -> settled (or already settled by a racing path)
//   "unpaid"  -> PayMe positively says no; ack it, retrying will never help
//   "unknown" -> couldn't tell (transient); the caller should ask PayMe to retry
async function settleOrderIfPaid(
  order: typeof orders.$inferSelect,
  env: Env,
  db: DB,
  extra: {
    paymentRef?: string;
    invoiceUrl?: string;
    payerName?: string;
    payerEmail?: string;
    payerPhone?: string;
  } = {}
): Promise<PaidCheck> {
  // An affirmative "paid" from the server-side re-query is ALWAYS required — the
  // callback is only a trigger, never proof (merchant accounts get no usable
  // signature). Verified against a real production sale 2026-08-03:
  // get-transactions returns sale_status "completed" + transaction_price, so an
  // "unknown" here is a genuine anomaly, not our unproven parsing. A transient
  // failure is safe: the callback answers 500 → PayMe retries, and the 15-min
  // cron sweeps anything still unsettled.
  const verdict = (await probePayMeSale(order, env)).verdict;
  if (verdict !== "paid") return verdict;

  const res = await db
    .update(orders)
    .set({
      status: "paid",
      paymentRef: extra?.paymentRef || order.paymentRef || null,
      invoiceUrl: extra?.invoiceUrl || order.invoiceUrl || null,
      payerName: extra?.payerName || order.payerName || null,
      payerEmail: extra?.payerEmail || order.payerEmail || null,
      payerPhone: extra?.payerPhone || order.payerPhone || null,
    })
    .where(and(eq(orders.id, order.id), inArray(orders.status, ["new", "failed"])))
    .run();

  if ((res.meta?.changes ?? 0) > 0) {
    // consume a single-use / capped coupon on payment success — atomically, only
    // when WE did the flip and only while under the cap. A shopper could in
    // theory open several un-paid checkouts with one single-use code — accepted
    // for a small shop (each is still a real charged order) rather than burning
    // a welcome code on an abandoned checkout.
    if (order.couponCode) {
      await db
        .update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1` })
        .where(
          and(
            eq(coupons.code, order.couponCode),
            or(isNull(coupons.maxUses), lt(coupons.usedCount, coupons.maxUses))
          )
        )
        .run();
    }
    // notify the managers exactly once — only the path that actually flipped
    // the row gets here. The in-memory row predates the flip, so merge the
    // payer fields the callback carried (same precedence as the UPDATE above).
    // Email and WhatsApp are independent: one channel failing never mutes the other.
    const paidOrder = {
      ...order,
      status: "paid",
      payerName: extra?.payerName || order.payerName || null,
      payerEmail: extra?.payerEmail || order.payerEmail || null,
      payerPhone: extra?.payerPhone || order.payerPhone || null,
    };
    try {
      await notifyPaidOrder(paidOrder, env);
    } catch (err) {
      console.error("[notify] paid-order email failed (order still settled):", err);
    }
    try {
      await notifyPaidOrderWhatsApp(paidOrder, env);
    } catch (err) {
      console.error("[notify] paid-order whatsapp failed (order still settled):", err);
    }
    try {
      await notifyPaidOrderTelegram(paidOrder, env);
    } catch (err) {
      console.error("[notify] paid-order telegram failed (order still settled):", err);
    }
    try {
      await notifyPaidOrderMetaWA(paidOrder, env);
    } catch (err) {
      console.error("[notify] paid-order meta-wa failed (order still settled):", err);
    }
  } else {
    // We lost the race — the /thank-you self-heal already flipped this order,
    // but ONLY the callback carries the invoice URL + payment reference. Backfill
    // the still-empty columns (each guarded by its own IS NULL, so a later
    // duplicate callback can never overwrite a value we already stored).
    if (extra.paymentRef) {
      await db
        .update(orders)
        .set({ paymentRef: extra.paymentRef })
        .where(and(eq(orders.id, order.id), isNull(orders.paymentRef)))
        .run();
    }
    if (extra.invoiceUrl) {
      await db
        .update(orders)
        .set({ invoiceUrl: extra.invoiceUrl })
        .where(and(eq(orders.id, order.id), isNull(orders.invoiceUrl)))
        .run();
    }
  }
  return "paid";
}

// POST /api/payme-callback?key=...  (PayMe server-to-server, x-www-form-urlencoded)
// Merchant accounts get NO payme_signature (partner accounts only), so the
// callback is authenticated by the secret key in the URL and treated as a
// TRIGGER only — settleOrderIfPaid's get-transactions re-query is the proof.
// PayMe retries the callback until it gets a 2xx, so on a transient re-query
// failure we answer 500 and let the retry loop (+ the order-status self-heal)
// finish the job.
async function paymeCallback(request: Request, env: Env, db: DB): Promise<Response> {
  // deny-all when the secret isn't configured; compare in constant time.
  const key = new URL(request.url).searchParams.get("key") || "";
  if (!env.PAYME_WEBHOOK_KEY || !safeEqual(key, env.PAYME_WEBHOOK_KEY)) {
    return new Response("forbidden", { status: 403 });
  }

  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await request.text());
  } catch {
    return new Response("bad request", { status: 400 });
  }
  const f = (k: string) => form.get(k) ?? "";

  const orderId = f("transaction_id");
  if (!orderId) return new Response("OK");
  const order = await db.select().from(orders).where(eq(orders.id, orderId)).get();
  if (!order) return new Response("OK"); // unknown order — just ack

  const notify = f("notify_type");

  // EVERY state-changing path requires the callback to reference the sale WE
  // created for this order. Without it, anyone holding the webhook key + an order
  // uuid (uuids ride in /thank-you URLs) could flip orders at will.
  if (f("payme_sale_id") !== (order.paymeSaleId ?? "")) {
    return new Response("OK"); // mismatch — ack, don't hand a probe an oracle
  }

  // refund / chargeback can arrive AFTER payment — handle BEFORE the paid path so
  // a returned order doesn't stay "paid". Only a settled order can be refunded,
  // and a PARTIAL refund (price < total) leaves the order paid — the owner sees
  // the refund in PayMe; flipping the whole order would drop it from fulfilment.
  if (notify === "refund" || notify === "sale-chargeback") {
    // sale_status distinguishes full from partial: refunded / partial-refund,
    // chargeback / partial-chargeback. A PARTIAL refund leaves the order paid —
    // the owner still ships it; the refund is visible in PayMe.
    const saleStatus = f("sale_status");
    const refunded = Number(f("price"));
    const partial =
      saleStatus.startsWith("partial") ||
      (Number.isFinite(refunded) && refunded > 0 && refunded < order.total);
    if (!partial && notify === "refund") {
      // full refund (possibly issued straight from PayMe's own dashboard) —
      // sync the ledger too, so our dashboard agrees. 'cancelled' is included:
      // a paid order the owner cancelled is exactly the one that gets refunded.
      // Partial refunds made in PayMe's dashboard are NOT ledgered (their
      // callback doesn't carry a trustworthy amount) — issue partials from OUR
      // dashboard, which records them from the API response.
      await db
        .update(orders)
        .set({ status: "refunded", refundedTotal: sql`${orders.total}` })
        .where(
          and(eq(orders.id, orderId), inArray(orders.status, ["paid", "handled", "cancelled"]))
        )
        .run();
    } else if (!partial) {
      // chargeback: the money was pulled by the bank, not returned by us — flip
      // the status so fulfilment stops, but don't touch the refund ledger.
      await db
        .update(orders)
        .set({ status: "refunded" })
        .where(and(eq(orders.id, orderId), inArray(orders.status, ["paid", "handled"])))
        .run();
    }
    return new Response("OK");
  }
  // a reverted chargeback means the money is ours again — restore the order so it
  // doesn't sit "refunded" and drop out of fulfilment.
  if (notify === "sale-chargeback-refund") {
    await db
      .update(orders)
      .set({ status: "paid" })
      .where(and(eq(orders.id, orderId), eq(orders.status, "refunded")))
      .run();
    return new Response("OK");
  }
  if (notify === "sale-failure") {
    // only a pending order flips to failed (never un-pay a paid order)
    await db
      .update(orders)
      .set({ status: "failed" })
      .where(and(eq(orders.id, orderId), eq(orders.status, "new")))
      .run();
    return new Response("OK");
  }

  // paid path: cheap gates first (they cost nothing and drop junk), then the
  // authoritative re-query inside settleOrderIfPaid.
  const paid = notify === "sale-complete" || f("sale_status") === "completed";
  if (!paid) return new Response("OK"); // sale-authorized etc. — ack + ignore
  if (Number(f("price")) !== order.total) return new Response("OK"); // agorot exact
  const currency = f("currency");
  if (currency && currency !== "ILS") return new Response("OK");

  const invoiceUrl = f("sale_invoice_url");
  const outcome = await settleOrderIfPaid(order, env, db, {
    paymentRef: f("payme_transaction_id"),
    invoiceUrl: /^https:\/\//i.test(invoiceUrl) ? invoiceUrl : undefined,
    payerName: f("buyer_name"),
    payerEmail: f("buyer_email"),
    payerPhone: f("buyer_phone"),
  });
  // "unknown" = transient (PayMe unreachable / unrecognised shape) -> 500 so PayMe
  // retries. "unpaid" = a definitive no -> ack, because retrying can't change it
  // (an endless 500 loop would burn API calls forever). This must NOT depend on
  // the order's current status: a 'failed' order (declined first attempt) that is
  // later paid on retry needs the retry loop just as much as a 'new' one.
  if (outcome === "unknown") return new Response("retry", { status: 500 });
  return new Response("OK");
}

// GET /api/order-status?id=...  (the /thank-you page polls this; id is an unguessable uuid)
async function orderStatus(request: Request, env: Env, db: DB): Promise<Response> {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!id) return json({ error: "missing id" }, 400);
  const o = await db.select().from(orders).where(eq(orders.id, id)).get();
  if (!o) return json({ status: "unknown" });

  // self-heal: if the callback got lost, ask PayMe ourselves — for any unsettled
  // order that actually started a sale. 'failed' counts: a declined first attempt
  // that the shopper then retried successfully must still be recoverable.
  // Rate-limited because each run costs an outbound PayMe API call, and abuse of
  // the seller key upstream would break real settlements.
  if (
    (o.status === "new" || o.status === "failed") &&
    o.paymeSaleId &&
    Date.now() - Date.parse(o.createdAt) < 24 * 3600 * 1000
  ) {
    const ip = request.headers.get("CF-Connecting-IP") ?? "0.0.0.0";
    if (!(await isRateLimited(db, ip, "order-status", 30, 60))) {
      if ((await settleOrderIfPaid(o, env, db)) === "paid") return json({ status: "paid" });
    }
  }

  // return ONLY status (the id travels in the return URL; don't leak the amount).
  // NOTE: the ?debug=1 probe (which echoed payme_sale_id — the callback-binding
  // value) was removed for launch; diagnose stuck orders from the dashboard/logs.
  return json({ status: o.status });
}

// ---------- admin orders (JWT) — dashboard reads orders from D1 ----------
const safeJson = (s: string): any => {
  try {
    return JSON.parse(s);
  } catch {
    return [];
  }
};
function mapOrder(o: typeof orders.$inferSelect) {
  const items = safeJson(o.items);
  return {
    _id: o.id,
    createdAt: o.createdAt,
    status: o.status,
    total: o.total / 100, // agorot -> shekels for the dashboard
    subtotal: o.subtotal / 100,
    discount: o.discount / 100,
    refundedTotal: o.refundedTotal / 100,
    delivery: o.delivery,
    shipping: o.shipping ? safeJson(o.shipping) : null,
    couponCode: o.couponCode,
    // item unit prices are stored in agorot like every other money column —
    // convert so the whole payload speaks shekels (the refund dialog does math
    // on these).
    items: Array.isArray(items)
      ? items.map((i: any) =>
          typeof i?.price === "number" ? { ...i, price: i.price / 100 } : i
        )
      : items,
    paymentRef: o.paymentRef,
    invoiceUrl: o.invoiceUrl,
    payerName: o.payerName,
    payerEmail: o.payerEmail,
    payerPhone: o.payerPhone,
  };
}

async function listAdminOrders(db: DB): Promise<Response> {
  const rows = await db.select().from(orders).orderBy(desc(orders.createdAt)).all();
  return json({ orders: rows.map(mapOrder) });
}

// Permanently delete an order row — the data-subject "delete my data" path (the
// order carries name/phone/email/address). Manager-only (JWT). Irreversible.
async function deleteAdminOrder(db: DB, id: string): Promise<Response> {
  await db.delete(orders).where(eq(orders.id, id)).run();
  return json({ ok: true, deleted: id });
}

// ---------- scheduled reconciliation (cron) ----------
// Safety net for the money path. A shopper who pays and immediately closes the
// tab never triggers the /thank-you poll, and PayMe's callback delivery is not
// something we control — so without this an order could stay 'new' forever
// despite being paid, and the owner would simply never see it. Every run asks
// PayMe about each unsettled sale and settles the ones that really paid.
async function reconcilePendingOrders(env: Env, db: DB): Promise<number> {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const pending = await db
    .select()
    .from(orders)
    .where(and(inArray(orders.status, ["new", "failed"]), gt(orders.createdAt, cutoff)))
    .limit(50)
    .all();

  let settled = 0;
  for (const o of pending) {
    if (!o.paymeSaleId) continue;
    // a sale created seconds ago is still mid-checkout — leave it alone
    if (Date.now() - Date.parse(o.createdAt) < 120_000) continue;
    if ((await settleOrderIfPaid(o, env, db)) === "paid") settled++;
  }
  return settled;
}

async function updateOrderStatus(request: Request, db: DB, id: string): Promise<Response> {
  let body: { status?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "bad request" }, 400);
  }
  // A manager may only set FULFILMENT states by hand. Money states
  // (paid/refunded/failed) come exclusively from the verified PayMe path — never
  // from a dashboard click — so they can't be forged into the ledger here.
  //
  // ...and only from states where they mean something. "handled" = shipped /
  // picked up, so only a paid order can become handled. Neither may overwrite
  // "refunded": a fully refunded order marked handled used to lose its refund
  // status and show up as a partial refund.
  const from: Record<string, string[]> = {
    handled: ["paid", "handled"],
    cancelled: ["new", "failed", "paid", "handled", "cancelled"],
  };
  const status = String(body.status || "");
  if (!from[status]) return json({ error: "bad status" }, 400);
  const res = await db
    .update(orders)
    .set({ status })
    .where(and(eq(orders.id, id), inArray(orders.status, from[status])))
    .run();
  const o = await db.select().from(orders).where(eq(orders.id, id)).get();
  if (!o) return json({ error: "not found" }, 404);
  if ((res.meta?.changes ?? 0) === 0) {
    const he: Record<string, string> = {
      new: "ממתינה לתשלום", failed: "תשלום נכשל", paid: "שולמה",
      handled: "טופלה", cancelled: "בוטלה", refunded: "זוכתה",
    };
    const why =
      o.status === "refunded"
        ? "ההזמנה זוכתה במלואה — הסטטוס שלה נשאר \"זוכה\""
        : `אי אפשר לסמן הזמנה ש${he[o.status] || o.status} כ"${he[status]}"`;
    return json({ error: why, order: mapOrder(o) }, 409);
  }
  return json({ order: mapOrder(o) });
}

// POST /api/admin/orders/:id/refund  { amount, fee?, items? }  (amounts in agorot)
// The dashboard never SETS money state by hand — it asks PayMe to move the money
// (refund-sale) and D1 records what PayMe confirmed. `amount` is what the buyer
// gets back, already net of any cancellation fee; `fee`/`items` are bookkeeping
// for the refund ledger only.
//
// No-double-refund: orders.refunded_total is reserved with a compare-and-swap
// BEFORE calling PayMe, so two racing clicks can't both pass the cap, and a
// PayMe failure releases the reservation. (A crash between reserve and the
// PayMe call leaves the ledger over-reserved — conservative: it blocks further
// refunds, never doubles one. PayMe's own refund buffer is the second net.)
async function refundOrder(request: Request, env: Env, db: DB, id: string): Promise<Response> {
  let body: { amount?: number; fee?: number; items?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "bad request" }, 400);
  }

  const order = await db.select().from(orders).where(eq(orders.id, id)).get();
  if (!order) return json({ error: "הזמנה לא נמצאה" }, 404);
  if (!order.paymeSaleId) return json({ error: "להזמנה הזו אין עסקת אשראי לזכות" }, 400);
  // post-payment states only. 'cancelled' is allowed because a paid order the
  // owner cancelled is exactly the one that needs a refund — if it was never
  // actually paid, PayMe rejects the refund and we release the reservation.
  if (!["paid", "handled", "cancelled"].includes(order.status)) {
    return json({ error: "אפשר לזכות רק הזמנה ששולמה" }, 400);
  }

  const amount = Number(body.amount);
  const fee = Math.min(Math.max(0, Math.floor(Number(body.fee) || 0)), order.total);
  const remaining = order.total - order.refundedTotal;
  if (!Number.isInteger(amount) || amount < 500) {
    // PayMe's refund minimum equals the sale minimum — 500 agorot
    return json({ error: "סכום זיכוי מינימלי הוא ₪5" }, 400);
  }
  if (amount > remaining) {
    const left = Math.round(remaining / 10) / 10; // agorot -> shekels, one decimal
    return json({ error: `נותרו רק ₪${left} לזיכוי בהזמנה הזו` }, 409);
  }

  // reserve the amount on the ledger (CAS on the value we just read)
  const cas = await db
    .update(orders)
    .set({ refundedTotal: order.refundedTotal + amount })
    .where(and(eq(orders.id, id), eq(orders.refundedTotal, order.refundedTotal)))
    .run();
  if ((cas.meta?.changes ?? 0) === 0) {
    return json({ error: "ההזמנה השתנתה בינתיים — רעננו ונסו שוב" }, 409);
  }

  // ask PayMe to move the money. Always an explicit sale_refund_amount — one
  // code path; PayMe treats amount == the sale total as a full refund.
  let res: any = null;
  try {
    const r = await fetch(`${paymeBase(env)}/refund-sale`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        seller_payme_id: env.PAYME_SELLER_ID,
        payme_sale_id: order.paymeSaleId,
        sale_refund_amount: amount,
        language: "he",
        ...(env.PAYME_CLIENT_KEY ? { payme_client_key: env.PAYME_CLIENT_KEY } : {}),
      }),
    });
    res = await r.json().catch(() => null);
  } catch {
    res = null;
  }

  if (!res || res.status_code !== 0) {
    // the money did not move — release the reservation
    await db
      .update(orders)
      .set({ refundedTotal: sql`${orders.refundedTotal} - ${amount}` })
      .where(eq(orders.id, id))
      .run();
    const detail = res?.status_error_details ?? res?.payme_status ?? "אין תשובה מ-PayMe";
    return json({ error: `PayMe דחה את הזיכוי: ${String(detail).slice(0, 200)}` }, 502);
  }

  // the money moved — write the ledger row; a fully-refunded order leaves
  // fulfilment. (PayMe also fires a `refund` callback for this — by then the
  // ledger already agrees, so it no-ops.)
  await db
    .insert(refunds)
    .values({
      id: crypto.randomUUID(),
      orderId: id,
      createdAt: new Date().toISOString(),
      amount,
      fee,
      items: body.items ? JSON.stringify(body.items).slice(0, 4000) : null,
      paymentRef: res.payme_transaction_id ? String(res.payme_transaction_id) : null,
      source: "dashboard",
    })
    .run();
  // Fully refunded = nothing left to give back. Cancellation fees count as
  // settled: "full refund minus ₪X fee" returns everything the shop is going to
  // return, so the order leaves fulfilment instead of sitting "paid" with a
  // "partial refund" chip and turning red as unhandled. Every fee on this order
  // counts (the ledger row above included), the same rule as ops-d1's
  // repair-refunded-status.
  const fees = await db
    .select({ total: sql<number>`COALESCE(SUM(${refunds.fee}), 0)` })
    .from(refunds)
    .where(eq(refunds.orderId, id))
    .get();
  if (order.refundedTotal + amount + Number(fees?.total ?? 0) >= order.total) {
    await db.update(orders).set({ status: "refunded" }).where(eq(orders.id, id)).run();
  }
  const fresh = await db.select().from(orders).where(eq(orders.id, id)).get();
  return json({ order: fresh ? mapOrder(fresh) : null });
}

export default {
  // cron (see wrangler.jsonc "triggers"): catch paid-but-unsettled orders that
  // neither the callback nor the /thank-you poll managed to settle.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(reconcilePendingOrders(env, drizzle(env.DB)));
  },

  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname.startsWith("/api/")) {
      const db = drizzle(env.DB);

      // public
      if (pathname === "/api/validate-coupon" && request.method === "POST") {
        return validateCoupon(request, db);
      }
      if (pathname === "/api/welcome" && request.method === "GET") {
        return welcomeInfo(db);
      }
      if (pathname === "/api/subscribe" && request.method === "POST") {
        return subscribe(request, db);
      }
      if (pathname === "/api/checkout" && request.method === "POST") {
        return checkout(request, env, db);
      }
      if (pathname === "/api/payme-callback" && request.method === "POST") {
        return paymeCallback(request, env, db);
      }
      if (pathname === "/api/order-status" && request.method === "GET") {
        return orderStatus(request, env, db);
      }
      if (
        pathname === "/api/unsubscribe" &&
        (request.method === "GET" || request.method === "POST")
      ) {
        return unsubscribe(request, env, db);
      }

      // admin (JWT)
      if (pathname.startsWith("/api/admin/")) {
        if (!(await requireAdmin(request, env))) return json({ error: "unauthorized" }, 401);

        if (pathname === "/api/admin/coupons" && request.method === "GET") {
          return listCoupons(db);
        }
        if (pathname === "/api/admin/coupons" && request.method === "POST") {
          return createCoupon(request, db);
        }
        if (pathname.startsWith("/api/admin/coupons/") && request.method === "DELETE") {
          const code = safeDecode(pathname.split("/").pop() || "");
          if (code === null) return json({ error: "bad request" }, 400);
          return deleteCoupon(db, code);
        }
        if (pathname === "/api/admin/subscribers" && request.method === "GET") {
          return listSubscribers(db);
        }
        if (pathname.startsWith("/api/admin/subscribers/") && request.method === "DELETE") {
          const email = safeDecode(pathname.split("/").pop() || "");
          if (email === null) return json({ error: "bad request" }, 400);
          return deleteSubscriber(db, email);
        }
        if (pathname === "/api/admin/settings" && request.method === "GET") {
          return getAdminSettings(db);
        }
        if (pathname === "/api/admin/settings" && request.method === "POST") {
          return saveAdminSettings(request, db);
        }
        if (pathname === "/api/admin/orders" && request.method === "GET") {
          return listAdminOrders(db);
        }
        if (
          pathname.startsWith("/api/admin/orders/") &&
          pathname.endsWith("/refund") &&
          request.method === "POST"
        ) {
          const oid = safeDecode(
            pathname.slice("/api/admin/orders/".length, -"/refund".length)
          );
          if (!oid) return json({ error: "bad request" }, 400);
          return refundOrder(request, env, db, oid);
        }
        if (pathname.startsWith("/api/admin/orders/") && request.method === "PATCH") {
          const oid = safeDecode(pathname.split("/").pop() || "");
          if (oid === null) return json({ error: "bad request" }, 400);
          return updateOrderStatus(request, db, oid);
        }
        if (pathname.startsWith("/api/admin/orders/") && request.method === "DELETE") {
          const oid = safeDecode(pathname.split("/").pop() || "");
          if (oid === null) return json({ error: "bad request" }, 400);
          return deleteAdminOrder(db, oid);
        }
      }

      return json({ error: "not found" }, 404);
    }

    // Old Wix URLs -> 301, junk -> 410, non-routes -> 404, canonical host (worker/seo.ts)
    const seo = await seoResponse(request, env, async (id) => {
      const pricing = await loadPricing(request, env);
      return !pricing || id in pricing.prices; // fail open if the pricing asset is unreadable
    });
    if (seo) return secureHeaders(seo);

    // Not an API route -> static storefront (SPA fallback included).
    return secureHeaders(await env.ASSETS.fetch(request));
  },
};
