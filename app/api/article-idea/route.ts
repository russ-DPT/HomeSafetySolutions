// Receives article topic ideas from the discharge library (/resources/discharge)
// and emails them via Resend, using the same environment variables as the
// contractor application:
//   RESEND_API_KEY, NOTIFY_EMAIL, FROM_EMAIL
// Until those are set, it answers 503 with { fallback: "email" } and the page
// opens the clinician's own email app with the idea filled in instead.
// Ideas must not contain patient information; obvious identifiers are refused.

const ROLES = new Set([
  "",
  "Physical therapy",
  "Occupational therapy",
  "Social work",
  "Nursing",
  "Discharge planning or case management",
  "Physician or provider",
  "Other",
])

const clean = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/[<>]/g, "")
    .replace(/\r\n?/g, "\n")
    .slice(0, max)
    .trim()

const looksLikePHI = (s: string) =>
  /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(s) || /\b\d{6,}\b/.test(s) || /\b(mrn|dob|room\s*#?\s*\d+|bed\s*\d+)\b/i.test(s)

// Best-effort limit per server instance: 5 ideas per address per 10 minutes.
const recent = new Map<string, number[]>()
function tooMany(ip: string) {
  const now = Date.now()
  const list = (recent.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000)
  list.push(now)
  recent.set(ip, list)
  if (recent.size > 5000) recent.clear()
  return list.length > 5
}

export async function GET() {
  return Response.json({ error: "Use POST" }, { status: 405 })
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin")
  if (origin && new URL(origin).host !== new URL(req.url).host) {
    return Response.json({ error: "Not allowed" }, { status: 403 })
  }

  let b: Record<string, unknown> = {}
  try {
    b = (await req.json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: "Please try again." }, { status: 400 })
  }
  if (b.website_confirm) return Response.json({ ok: true }) // honeypot: silently accept bots

  const topic = clean(b.topic, 160)
  const details = clean(b.details, 1000)
  const role = clean(b.role, 60)
  const email = clean(b.email, 200)

  if (topic.length < 3) return Response.json({ error: "Please describe the topic in a few words." }, { status: 400 })
  if (!ROLES.has(role)) return Response.json({ error: "Please choose a discipline from the list." }, { status: 400 })
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return Response.json({ error: "That email address does not look right." }, { status: 400 })
  if (looksLikePHI(topic) || looksLikePHI(details))
    return Response.json({ error: "This looks like it may include patient details. Please describe the topic only." }, { status: 400 })

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown"
  if (tooMany(ip)) return Response.json({ error: "Thanks for all the ideas. Please wait a few minutes before sending more." }, { status: 429 })

  if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_EMAIL || !process.env.FROM_EMAIL) {
    return Response.json({ error: "The idea inbox is not set up yet.", fallback: "email" }, { status: 503 })
  }

  const text = [
    `Topic: ${topic}`,
    `What patients or families ask: ${details || "(not given)"}`,
    `Discipline: ${role || "(not given)"}`,
    `Email for a reply: ${email || "(not given)"}`,
    "",
    "Sent from the discharge article library, homesafety.solutions/resources/discharge",
  ].join("\n")

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.FROM_EMAIL,
        to: [process.env.NOTIFY_EMAIL],
        subject: `Article idea: ${topic.replace(/\n/g, " ").slice(0, 90)}`,
        text,
        ...(email ? { reply_to: email } : {}),
      }),
    })
    if (!r.ok) {
      console.error("article idea email failed", r.status, await r.text())
      return Response.json({ error: "The idea inbox is not available right now.", fallback: "email" }, { status: 503 })
    }
    return Response.json({ ok: true })
  } catch (error) {
    console.error("article idea email error", error)
    return Response.json({ error: "The idea inbox is not available right now.", fallback: "email" }, { status: 503 })
  }
}
