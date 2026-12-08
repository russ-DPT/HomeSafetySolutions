// Builds public/resources-discharge.html (served at /resources/discharge): the article library clinicians use to
// pick articles for a patient going home and send them as a packet.
// Runs in "prebuild" after build-articles.mjs (it reads the PDF manifest).
//
//   content/discharge-library.json   roles, needs (with article slugs), starter packets
//   content/articles/articles.json   card text, thumbnails, categories
//
// Header, nav and footer are copied from public/for-professionals.html so the
// page always matches the rest of the site. Filtering, search and the packet
// run in public/assets/js/discharge-library.js; every card is in the HTML so
// the page still lists everything without JavaScript.

import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const PUB = join(ROOT, "public")
const CONTENT = join(ROOT, "content")
const SITE = "https://www.homesafety.solutions"
const SLUG = "resources/discharge"
const FILE = "resources-discharge"
const TITLE = "Discharge Article Library for Clinicians | Home Safety Solutions"
const DESC = "For PTs, OTs, social workers, nurses and discharge planners: find plain-language home safety articles by patient need and send a packet by text or email."

const lib = JSON.parse(readFileSync(join(CONTENT, "discharge-library.json"), "utf8"))
const data = JSON.parse(readFileSync(join(CONTENT, "articles", "articles.json"), "utf8"))
const PDF_MANIFEST = join(PUB, "assets", "pdf", "manifest.json")
const PDFS = existsSync(PDF_MANIFEST) ? JSON.parse(readFileSync(PDF_MANIFEST, "utf8")) : {}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const pad = (n) => String(n).padStart(2, "0")

const bySlug = new Map()
for (const a of data.articles) {
  const md = readFileSync(join(CONTENT, "articles", `${pad(a.n)}-${a.slug}.md`), "utf8")
  const title = md.split("\n")[0].replace(/^#\s*/, "").trim()
  const words = (md.match(/\w+/g) || []).length
  bySlug.set(a.slug, { ...a, title, minutes: Math.max(3, Math.ceil(words / 200)), image: a.thumbUrl || `/assets/img/articles/${a.slug}.webp` })
}

// ---- Validate the curation so a renamed or removed article fails loudly.
const needIds = new Set(lib.needs.map((n) => n.id))
const problems = []
for (const n of lib.needs) for (const s of n.slugs) if (!bySlug.has(s)) problems.push(`need "${n.id}" -> unknown article "${s}"`)
for (const p of lib.packets) for (const s of p.slugs) if (!bySlug.has(s)) problems.push(`packet "${p.id}" -> unknown article "${s}"`)
for (const s of lib.defaultPicks) if (!bySlug.has(s)) problems.push(`defaultPicks -> unknown article "${s}"`)
for (const r of lib.roles) for (const n of r.needs) if (!needIds.has(n)) problems.push(`role "${r.id}" -> unknown need "${n}"`)
if (problems.length) throw new Error("build-discharge-library:\n  " + problems.join("\n  "))

// Needs per article, in the order they are listed in the JSON.
const needsOf = new Map()
for (const n of lib.needs) n.slugs.forEach((s, rank) => {
  if (!needsOf.has(s)) needsOf.set(s, [])
  needsOf.get(s).push({ id: n.id, rank })
})
const curated = [...bySlug.values()].filter((a) => needsOf.has(a.slug)).sort((x, y) => x.title.localeCompare(y.title))
const uncurated = [...bySlug.values()].filter((a) => !needsOf.has(a.slug)).map((a) => a.slug)
if (uncurated.length) console.log(`build-discharge-library: not tagged with any need (left out): ${uncurated.join(", ")}`)

const icon = (id) => `<svg class="icon" aria-hidden="true" focusable="false"><use href="/assets/img/icons.svg#${id}"></use></svg>`
const needLabel = new Map(lib.needs.map((n) => [n.id, n.label]))

// ---- Article cards (all of them; the script shows and hides).
function card(a) {
  const needs = needsOf.get(a.slug).map((n) => n.id)
  const pdf = PDFS[a.slug]
  const haystack = [a.title, a.card, a.meta, a.kicker, a.category, ...needs.map((id) => needLabel.get(id))].join(" ").toLowerCase()
  return `      <li class="dl-card" data-slug="${a.slug}" data-needs="${needs.join(" ")}" data-text="${esc(haystack)}">
        <a class="dl-thumb" href="/${a.slug}" tabindex="-1" aria-hidden="true"><img src="${a.image}" alt="" width="320" height="180" loading="lazy" decoding="async"></a>
        <div class="dl-card-body">
          <p class="dl-kicker">${esc(a.category)}</p>
          <h3><a href="/${a.slug}" target="_blank" rel="noopener">${esc(a.title)}<span class="visually-hidden"> (opens in a new tab)</span></a></h3>
          <p class="dl-summary">${esc(a.card)}</p>
          <p class="dl-why" data-why hidden></p>
          <div class="dl-card-actions">
            <button type="button" class="btn btn-primary btn-small dl-add" data-add="${a.slug}" aria-pressed="false">${icon("i-check")}<span data-add-label>Add to packet</span><span class="visually-hidden">: ${esc(a.title)}</span></button>
            <span class="dl-meta">${a.minutes} min read${pdf ? ` &middot; <a href="/assets/pdf/${a.slug}.pdf" download>Printable PDF<span class="visually-hidden"> of ${esc(a.title)}</span></a>, ${pdf.pages} ${pdf.pages === 1 ? "page" : "pages"}` : ""}</span>
          </div>
        </div>
      </li>`
}

const roleRadios = lib.roles.map((r, i) => `          <label class="dl-role"><input type="radio" name="dl-role" value="${r.id}"${i === 0 ? " checked" : ""}><span>${esc(r.label)}</span></label>`).join("\n")

const groupsHtml = lib.groups.map((g) => {
  const chips = lib.needs.filter((n) => n.group === g.id)
  return `        <div class="dl-group" data-group="${g.id}">
          <p class="dl-group-label" id="dl-g-${g.id}">${esc(g.label)}</p>
          <ul class="dl-chips" aria-labelledby="dl-g-${g.id}">
${chips.map((n) => `            <li><button type="button" class="dl-chip" data-need="${n.id}" aria-pressed="false">${esc(n.label)} <span class="dl-chip-count">${n.slugs.length}</span><span class="visually-hidden"> articles</span></button></li>`).join("\n")}
          </ul>
        </div>`
}).join("\n")

const packetsHtml = lib.packets.map((p) => `      <li class="dl-starter" data-roles="${p.roles.join(" ")}">
        <h3>${esc(p.title)}</h3>
        <p>${esc(p.for)}</p>
        <ol>
${p.slugs.map((s) => `          <li><a href="/${s}" target="_blank" rel="noopener">${esc(bySlug.get(s).title)}</a></li>`).join("\n")}
        </ol>
        <button type="button" class="btn btn-secondary btn-small" data-starter="${p.slugs.join(" ")}">Add all ${p.slugs.length} to packet<span class="visually-hidden">: ${esc(p.title)}</span></button>
      </li>`).join("\n")

// Data the script needs that is not already in the cards.
const clientData = {
  roles: lib.roles.map(({ id, label, plural, needs }) => ({ id, label, plural, needs })),
  needs: Object.fromEntries(lib.needs.map((n) => [n.id, { label: n.label, terms: n.terms, slugs: n.slugs }])),
  titles: Object.fromEntries([...bySlug.values()].map((a) => [a.slug, a.title])),
  defaultPicks: lib.defaultPicks,
}

const main = `<main id="main" tabindex="-1">
<section class="page-head dl-head"><div class="wrap">
  <p class="breadcrumb"><a href="/">Home</a> / <a href="/for-professionals">For professionals</a> / Discharge article library</p>
  <div class="stripe-rule" aria-hidden="true"></div>
  <h1>Discharge article library</h1>
  <p class="lede">For physical and occupational therapists, social workers, nurses and discharge planners. Find plain-language articles for what your patient is going home to, build a packet, and send it by text or email in under a minute.</p>
  <ul class="dl-promises" aria-label="How the library works">
    <li>${icon("i-check")}${curated.length} articles, all written by a licensed physical therapist</li>
    <li>${icon("i-check")}No patient information is sent to or stored by this site</li>
    <li>${icon("i-check")}Every article has a printable PDF for patients without a phone</li>
  </ul>
</div></section>

<section class="page-body dl-body"><div class="wrap dl-layout">

  <div class="dl-finder no-narrate" data-dl>
    <section class="dl-panel" aria-labelledby="dl-find-h">
      <h2 id="dl-find-h">Find articles for your patient</h2>

      <fieldset class="dl-roles">
        <legend>Your discipline <span class="dl-optional">(sorts the needs you use most to the top)</span></legend>
        <div class="dl-role-row">
${roleRadios}
        </div>
      </fieldset>

      <form class="dl-search" role="search" action="/articles" method="get">
        <label for="dl-q">Search by diagnosis, equipment or concern</label>
        <div class="search-row">
          <input id="dl-q" name="q" type="search" autocomplete="off" spellcheck="false" maxlength="120" placeholder="For example: THR, rollator, COPD, lives alone" aria-describedby="dl-q-hint">
          <button type="submit" class="btn btn-primary"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>Search</button>
        </div>
        <p class="dl-hint" id="dl-q-hint">Clinical shorthand works too: CVA, BPPV, O2, FWW, polypharmacy.</p>
      </form>

      <div class="dl-needs" role="group" aria-labelledby="dl-needs-h">
        <div class="dl-needs-head">
          <p id="dl-needs-h" class="dl-needs-title">What does the patient need? <span class="dl-optional">Pick one or more.</span></p>
          <button type="button" class="link-button" data-clear-needs hidden>Clear choices</button>
        </div>
${groupsHtml}
      </div>
    </section>

    <section class="dl-results-wrap" aria-labelledby="dl-results-h">
      <div class="dl-results-head">
        <h2 id="dl-results-h" data-results-title>Often shared at discharge</h2>
        <button type="button" class="btn btn-secondary btn-small" data-show-all>Show all ${curated.length} articles</button>
      </div>
      <p class="dl-status" id="dl-status" role="status" aria-live="polite"></p>
      <ol class="dl-results" data-results>
${curated.map(card).join("\n")}
      </ol>
      <div class="dl-empty" data-empty hidden>
        <h3>We do not have an article on that yet</h3>
        <p>Tell us what your patients need and we will consider writing it. It takes about 30 seconds.</p>
        <a class="btn btn-secondary btn-small" href="#suggest" data-suggest-from-search>Suggest this topic</a>
      </div>
      <details class="dl-more" data-more hidden>
        <summary data-more-summary>Other articles that mention this</summary>
        <ol class="dl-more-list" data-more-list></ol>
      </details>
    </section>

    <section class="dl-starters-wrap" aria-labelledby="dl-starters-h">
      <h2 id="dl-starters-h">Starter packets</h2>
      <p class="section-note">Ready-made sets for the discharges you see most. Add one, then remove or add articles to fit your patient.</p>
      <ul class="dl-starters">
${packetsHtml}
      </ul>
    </section>
  </div>

  <aside class="dl-packet no-narrate" id="packet" aria-labelledby="dl-packet-h" data-packet>
    <div class="dl-packet-inner">
      <p class="dl-packet-eyebrow">Discharge packet</p>
      <h2 id="dl-packet-h" tabindex="-1" data-packet-count>No articles yet</h2>
      <p class="dl-packet-empty" data-packet-empty>Choose <strong>Add to packet</strong> on any article, or add a starter packet.</p>
      <ol class="dl-packet-list" data-packet-list></ol>
      <div class="dl-packet-actions" data-packet-actions hidden>
        <button type="button" class="btn btn-primary" data-packet-send>${icon("i-share")}Send by text or email</button>
        <button type="button" class="btn btn-secondary btn-small" data-packet-print>${icon("i-print")}Print the list</button>
        <button type="button" class="link-button" data-packet-clear>Clear packet</button>
      </div>
      <span class="visually-hidden" aria-live="polite" data-packet-live></span>
      <p class="dl-packet-privacy">Your own messaging or email app sends the packet. We never see the patient's number, address or name. The packet is kept only in this browser tab.</p>
    </div>
  </aside>

  <div class="dl-mini no-print no-narrate" data-packet-mini hidden>
    <a href="#packet" data-mini-count>Packet: 0 articles</a>
    <button type="button" class="btn btn-primary btn-small" data-packet-send>Send</button>
  </div>

</div></section>

<section class="section section-tint dl-suggest" id="suggest" aria-labelledby="dl-suggest-h"><div class="wrap dl-suggest-grid">
  <div>
    <h2 id="dl-suggest-h">Missing a topic your patients need?</h2>
    <p>If you keep explaining the same thing at discharge and we do not have an article for it, tell us. Dr. Russ L'HommeDieu reviews every suggestion, and the ideas clinicians send shape what we write next.</p>
    <div class="panel-callout"><p><strong>Please do not include patient information.</strong> Describe the topic, not the person: no names, dates of birth, room numbers or record numbers.</p></div>
  </div>
  <form class="dl-suggest-form panel" data-suggest novalidate>
    <div class="dl-field">
      <label for="idea-topic">Article topic <span class="dl-req">(required)</span></label>
      <input id="idea-topic" name="topic" type="text" maxlength="160" required autocomplete="off" placeholder="For example: Using a bedside commode safely" aria-describedby="idea-topic-err">
      <p class="dl-err" id="idea-topic-err" role="alert"></p>
    </div>
    <div class="dl-field">
      <label for="idea-details">What do patients or families usually ask about it? <span class="dl-optional">(optional)</span></label>
      <textarea id="idea-details" name="details" rows="4" maxlength="1000" aria-describedby="idea-details-err"></textarea>
      <p class="dl-err" id="idea-details-err" role="alert"></p>
    </div>
    <div class="dl-field-row">
      <div class="dl-field">
        <label for="idea-role">Your discipline <span class="dl-optional">(optional)</span></label>
        <select id="idea-role" name="role">
          <option value="">Choose one</option>
          <option>Physical therapy</option>
          <option>Occupational therapy</option>
          <option>Social work</option>
          <option>Nursing</option>
          <option>Discharge planning or case management</option>
          <option>Physician or provider</option>
          <option>Other</option>
        </select>
      </div>
      <div class="dl-field">
        <label for="idea-email">Your email <span class="dl-optional">(optional, if you would like to hear when it is published)</span></label>
        <input id="idea-email" name="email" type="email" maxlength="200" autocomplete="email" aria-describedby="idea-email-err">
        <p class="dl-err" id="idea-email-err" role="alert"></p>
      </div>
    </div>
    <div class="dl-hp" aria-hidden="true"><label for="idea-website">Leave this empty</label><input id="idea-website" name="website_confirm" type="text" tabindex="-1" autocomplete="off"></div>
    <button type="submit" class="btn btn-primary">${icon("i-mail")}Send the idea</button>
    <p class="dl-suggest-status" role="status" aria-live="polite" data-suggest-status></p>
  </form>
</div></section>

<script type="application/json" id="dl-data">${JSON.stringify(clientData).replace(/</g, "\\u003c")}</script>
`

// ---- Head and foot from the professionals page.
const tplPath = join(PUB, "for-professionals.html")
const tpl = readFileSync(tplPath, "utf8")
const headEnd = tpl.indexOf('<main id="main" tabindex="-1">')
const footStart = tpl.indexOf("</main>")
if (headEnd < 0 || footStart < 0) throw new Error("build-discharge-library: markers not found in for-professionals.html")
const T_TITLE = "For Referral Sources | Home Safety Solutions, Tampa Bay"
const T_DESC = "How physicians, PTs, OTs, and discharge planners refer patients for clinician-led home safety and discharge readiness assessments."
let head = tpl.slice(0, headEnd)
  .split(T_TITLE).join(TITLE)
  .split(T_DESC).join(DESC)
  .split(`${SITE}/for-professionals`).join(`${SITE}/${SLUG}`)
  .replace('"name": "For referral sources",', '"name": "Discharge article library",')
let foot = tpl.slice(footStart)
foot = foot.replace('<script src="/assets/js/narrate.js" defer></script>', '<script src="/assets/js/narrate.js" defer></script>\n<script src="/assets/js/share.js" defer></script>\n<script src="/assets/js/discharge-library.js" defer></script>')
writeFileSync(join(PUB, `${FILE}.html`), head + main + foot)

// ---- sitemap.xml
const smPath = join(PUB, "sitemap.xml")
let sm = readFileSync(smPath, "utf8")
const loc = `${SITE}/${SLUG}`
const today = new Date().toISOString().slice(0, 10)
if (!sm.includes(`<loc>${loc}</loc>`)) {
  sm = sm.replace("</urlset>", `  <url><loc>${loc}</loc><lastmod>${today}</lastmod></url>\n</urlset>`)
  writeFileSync(smPath, sm)
}

console.log(`build-discharge-library: ${curated.length} articles, ${lib.needs.length} needs, ${lib.packets.length} starter packets`)
