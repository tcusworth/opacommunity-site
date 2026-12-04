// opacommunity.com Worker
//
// Static pages are served from ./public by Workers static assets.
// Only /api/* reaches this script (see run_worker_first in wrangler.jsonc).
//
// POST /api/subscribe  — newsletter sign-up from the footer form.
//   Accepts form-encoded or JSON: { email, "bot-field" }.
//   Adds the email to Resend as a contact in RESEND_SEGMENT_ID.
//   Replies with JSON when the browser asks for it (the page's fetch call),
//   otherwise redirects back to the page (works with JavaScript off).
//
// Needs:  env.RESEND_API_KEY (secret), env.RESEND_SEGMENT_ID (var)

const RESEND_API = "https://api.resend.com";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_BODY_BYTES = 4096;

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cache-Control": "no-store",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/subscribe") {
      if (request.method !== "POST") {
        return reply(request, url, 405, { ok: false, error: "Method not allowed" }, { Allow: "POST" });
      }
      return handleSubscribe(request, env, url);
    }

    return reply(request, url, 404, { ok: false, error: "Not found" });
  },
};

async function handleSubscribe(request, env, url) {
  // Only accept posts from this site's own pages.
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) {
    return reply(request, url, 403, { ok: false, error: "Forbidden" });
  }

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY_BYTES) {
    return reply(request, url, 413, { ok: false, error: "Request too large" });
  }

  let fields;
  try {
    fields = await readFields(request);
  } catch {
    return reply(request, url, 400, { ok: false, error: "Could not read the form" });
  }

  // Honeypot: real people never fill this hidden field. Pretend it worked.
  if (fields["bot-field"]) {
    return reply(request, url, 200, { ok: true });
  }

  const email = String(fields.email || "").trim().toLowerCase();
  if (!email || email.length > 320 || !EMAIL_RE.test(email)) {
    return reply(request, url, 400, { ok: false, error: "Please enter a valid email address." });
  }

  if (!env.RESEND_API_KEY || !env.RESEND_SEGMENT_ID || env.RESEND_SEGMENT_ID.startsWith("REPLACE_")) {
    console.error("subscribe: RESEND_API_KEY or RESEND_SEGMENT_ID is not configured");
    return reply(request, url, 500, { ok: false, error: "Sign-up is not available right now." });
  }

  const added = await addToResend(email, env);
  if (!added) {
    return reply(request, url, 502, { ok: false, error: "Something went wrong. Please try again later." });
  }
  return reply(request, url, 200, { ok: true });
}

// Create the contact inside the segment. If Resend refuses because the
// contact already exists, add the existing contact to the segment instead.
async function addToResend(email, env) {
  // RESEND_API_BASE is only for local testing against a stand-in server.
  const api = env.RESEND_API_BASE || RESEND_API;
  const headers = {
    Authorization: `Bearer ${env.RESEND_API_KEY}`,
    "Content-Type": "application/json",
  };

  const create = await fetch(`${api}/contacts`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      email,
      unsubscribed: false,
      segments: [{ id: env.RESEND_SEGMENT_ID }],
    }),
  });
  if (create.ok) return true;

  const createError = await create.text();
  const segment = await fetch(
    `${api}/contacts/${encodeURIComponent(email)}/segments/${encodeURIComponent(env.RESEND_SEGMENT_ID)}`,
    { method: "POST", headers },
  );
  if (segment.ok) return true;

  console.error(
    "subscribe: Resend failed",
    JSON.stringify({
      create: { status: create.status, body: createError.slice(0, 500) },
      segment: { status: segment.status, body: (await segment.text()).slice(0, 500) },
    }),
  );
  return false;
}

async function readFields(request) {
  const type = request.headers.get("Content-Type") || "";
  if (type.includes("application/json")) {
    const body = await request.json();
    return body && typeof body === "object" ? body : {};
  }
  const form = await request.formData();
  return Object.fromEntries(form.entries());
}

function wantsJson(request) {
  return (request.headers.get("Accept") || "").includes("application/json");
}

// JSON for fetch() callers; a redirect back to the footer for plain form posts.
function reply(request, url, status, body, extraHeaders = {}) {
  if (wantsJson(request) || request.method !== "POST" || status === 405 || status === 413) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { ...SECURITY_HEADERS, "Content-Type": "application/json", ...extraHeaders },
    });
  }
  const back = new URL("/", url.origin);
  back.searchParams.set("subscribed", body.ok ? "1" : "0");
  back.hash = "contact";
  return new Response(null, {
    status: 303,
    headers: { ...SECURITY_HEADERS, Location: back.toString(), ...extraHeaders },
  });
}
