// Full-text search over the Home Safety Solutions articles.
// Reads content/articles/articles.json and the Markdown files directly, so the
// index always matches the published articles (no generated file to go stale).
// Used by app/api/article-search/route.ts.
//
// Ranking: BM25F-style scoring across weighted fields (title, kicker, topic,
// section headings, summaries, body, sources), plus plain-language synonyms
// ("dizzy" finds "vertigo" and "BPPV"), typo tolerance, prefix matching on the
// word being typed, quoted "exact phrases" and a bonus for articles that match
// every word. Each result carries a snippet and the section it came from, so
// a result can link straight to the relevant part of the article.

import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

const CONTENT = join(process.cwd(), "content", "articles")
const SITE_PATH_PRICING = "https://www.homesafety.solutions/pricing"

const FIELD_WEIGHTS = { title: 9, kicker: 5, category: 3, headings: 4, summary: 3, body: 1, sources: 0.4 }
const K1 = 1.2
const B = 0.6
const SYNONYM_WEIGHT = 0.55
const FUZZY_WEIGHT = 0.6
const PREFIX_WEIGHT = 0.75

const STOPWORDS = new Set(("a an and are as at be been but by can could do does for from had has have how i if in into is it its me my "
  + "of on or our so than that the their them then there these they this to too us was we were what when where which who why "
  + "will with you your yours about after before should would also just more most not no some any all one "
  + "keep keeps keeping get gets getting really thing things need needs want wants know like actually best way ways tip tips").split(" "))

// Groups of words people use for the same thing. Patients tend to search in
// everyday words, professionals in clinical ones; each group bridges both.
const SYNONYM_GROUPS = [
  ["fall", "falls", "falling", "fell", "trip", "tripping", "slip", "slipping"],
  ["bathroom", "shower", "tub", "bathtub", "toilet", "bath"],
  ["grab", "grabbar", "handrail", "railing", "rail", "rails"],
  ["walker", "rollator", "cane", "mobility"],
  ["wheelchair", "scooter", "powerchair"],
  ["medicare", "medicaid", "insurance", "coverage", "covered", "pay", "paying", "cost", "costs", "afford", "funding", "reimbursement"],
  ["dementia", "alzheimer", "alzheimers", "memory", "cognitive", "confusion"],
  ["stroke", "cva", "hemiparesis"],
  ["parkinson", "parkinsons"],
  ["dizzy", "dizziness", "vertigo", "bppv", "lightheaded", "orthostatic", "spinning"],
  ["oxygen", "o2", "concentrator", "copd", "tubing"],
  ["fracture", "broken", "break"],
  ["vision", "eyesight", "sight", "glasses", "bifocal", "bifocals", "lowvision", "macular", "blind"],
  ["hearing", "deaf", "deafness", "hearingaid"],
  ["bladder", "incontinence", "urinary", "urgency", "nocturia", "peeing"],
  ["bone", "bones", "osteoporosis"],
  ["pt", "physiotherapy", "therapist", "therapy", "rehab", "rehabilitation"],
  ["ot", "occupational"],
  ["hurricane", "storm", "outage", "generator", "evacuation", "emergency"],
  ["discharge", "hospital", "hospitalization", "rehab"],
  ["ramp", "threshold", "lift", "stairlift", "entry", "entrance", "step"],
  ["camera", "cameras", "monitoring", "monitor", "video"],
  ["alert", "pendant", "pers", "detection", "button"],
  ["parent", "parents", "mom", "dad", "mother", "father", "elderly", "senior", "seniors", "older", "aging"],
  ["veteran", "veterans", "va", "military"],
  ["fear", "afraid", "scared", "anxiety", "worry", "confidence"],
  ["exercise", "exercises", "strength", "strengthening", "taichi", "workout"],
  ["balance", "unsteady", "steadiness", "wobbly"],
  ["medicine", "medicines", "medication", "medications", "drug", "drugs", "pill", "pills", "prescription", "polypharmacy"],
  ["night", "nighttime", "nightlight", "dark", "lighting", "light"],
  ["rug", "rugs", "carpet", "floor", "floors", "flooring", "tile"],
  ["stair", "stairs", "staircase", "steps"],
  ["kitchen", "reaching", "stool", "cabinet"],
  ["pet", "pets", "dog", "dogs", "cat", "cats"],
  ["caregiver", "caregivers", "caregiving", "family", "families"],
  ["shoe", "shoes", "footwear", "slipper", "slippers", "feet", "foot"],
  ["age", "aging", "independent", "independence", "inplace"],
  ["assessment", "evaluation", "visit", "inspection", "check"],
  ["contractor", "contractors", "builder", "remodel", "renovation", "modification", "modifications"],
  ["smart", "technology", "tech", "device", "devices", "sensor", "sensors"],
]

// Multi-word phrases folded into one token before tokenizing.
const PHRASES = [
  ["grab bars", "grabbar"], ["grab bar", "grabbar"], ["tai chi", "taichi"], ["low vision", "lowvision"],
  ["hearing aid", "hearingaid"], ["hearing aids", "hearingaid"], ["power chair", "powerchair"], ["power wheelchair", "powerchair"],
  ["night light", "nightlight"], ["night lights", "nightlight"], ["in place", "inplace"], ["stair lift", "stairlift"],
  ["physical therapy", "pt physiotherapy"], ["physical therapist", "pt therapist"], ["occupational therapy", "ot occupational"],
  ["occupational therapist", "ot occupational"], ["blood pressure", "bloodpressure"], ["step stool", "stool"],
]

export function normalize(s) {
  let t = String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  t = t.replace(/[\u2019']/g, "").replace(/[^a-z0-9]+/g, " ")
  for (const [p, r] of PHRASES) t = t.replace(new RegExp(`\\b${p}\\b`, "g"), r)
  return t.trim()
}

// Light English stemmer: enough to fold plurals and common endings together.
export function stem(w) {
  if (w.length <= 3 || /^\d+$/.test(w)) return w
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y"
  if (w.endsWith("sses")) return w.slice(0, -2)
  if (w.endsWith("ness") && w.length > 6) w = w.slice(0, -4)
  if (w.endsWith("ing") && w.length > 5) { w = w.slice(0, -3); if (/(.)\1$/.test(w) && !/[lsz]$/.test(w)) w = w.slice(0, -1); return w }
  if (w.endsWith("edly") && w.length > 6) return w.slice(0, -4)
  if (w.endsWith("ed") && w.length > 4) { w = w.slice(0, -2); if (/(.)\1$/.test(w) && !/[lsz]$/.test(w)) w = w.slice(0, -1); return w }
  if (w.endsWith("ly") && w.length > 5) return w.slice(0, -2)
  if (w.endsWith("es") && /(sh|ch|x|z|ss)es$/.test(w)) return w.slice(0, -2)
  if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) return w.slice(0, -1)
  return w
}

function terms(s) {
  return normalize(s).split(/\s+/).filter((w) => w && !STOPWORDS.has(w)).map(stem)
}

const SYNONYMS = new Map()
for (const group of SYNONYM_GROUPS) {
  const stems = [...new Set(group.map(stem))]
  for (const s of stems) {
    const set = SYNONYMS.get(s) || new Set()
    for (const o of stems) if (o !== s) set.add(o)
    SYNONYMS.set(s, set)
  }
}

// Same heading ids the article pages use (scripts/build-articles.mjs).
const slugify = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")

function plain(md) {
  return md
    .replace(/\{\{youtube:[^|}]+\|([^}]+)\}\}/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, "")
    .replace(/\|/g, " ")
    .replace(/[ \t]+/g, " ")
}

const readMinutes = (md) => Math.max(3, Math.ceil((md.match(/\w+/g) || []).length / 200))
const pad = (n) => String(n).padStart(2, "0")

function parseArticle(a, defaultPublished) {
  const src = readFileSync(join(CONTENT, `${pad(a.n)}-${a.slug}.md`), "utf8")
  const lines = src.split("\n")
  const title = lines[0].replace(/^#\s*/, "").trim()
  let body = lines.slice(1).filter((l) => !l.startsWith("*By Russ")).join("\n")
  body = body.split(SITE_PATH_PRICING).join("/services").replace(/^### Sources$/m, "## Sources")

  // Split into sections, keeping the anchor id each heading gets on the page.
  const sections = [{ id: "", heading: "", text: "" }]
  const used = new Set()
  let inSources = false
  const sourceLines = []
  for (const line of body.split("\n")) {
    const m = line.match(/^(#{2,4})\s+(.*)$/)
    if (m) {
      const text = m[2].trim()
      if (text === "Sources") { inSources = true; continue }
      inSources = false
      let id = ""
      if (m[1].length <= 3) {
        id = slugify(text) || "section"
        let k = 2
        while (used.has(id)) id = `${slugify(text)}-${k++}`
        used.add(id)
      }
      const heading = plain(text).trim()
      if (m[1].length <= 3) sections.push({ id, heading, text: "" })
      else sections[sections.length - 1].text += `\n${heading}.\n`
      continue
    }
    if (inSources) sourceLines.push(line)
    else sections[sections.length - 1].text += line + "\n"
  }

  // Sentences for snippets, each tagged with its section.
  const sentences = []
  for (const sec of sections) {
    const paras = plain(sec.text).split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean)
    for (const p of paras) {
      for (const s of p.match(/[^.!?]+(?:[.!?]+["')\]]?|$)/g) || [p]) {
        const t = s.trim()
        if (t.length > 2) sentences.push({ text: t, section: sec.heading, id: sec.id, terms: new Set(terms(t)) })
      }
    }
  }

  const headings = sections.filter((s) => s.heading).map((s) => s.heading).join(". ")
  const fields = {
    title,
    kicker: a.kicker || "",
    category: a.category || "",
    headings,
    summary: [a.card, a.meta, a.abstract].filter(Boolean).join(" "),
    body: sentences.map((s) => s.text).join(" "),
    sources: plain(sourceLines.join("\n")),
  }
  const tf = {}
  const len = {}
  for (const [f, text] of Object.entries(fields)) {
    const ts = terms(text)
    len[f] = ts.length
    const map = new Map()
    for (const t of ts) map.set(t, (map.get(t) || 0) + 1)
    tf[f] = map
  }
  return {
    slug: a.slug,
    n: a.n,
    title,
    kicker: a.kicker || "",
    category: a.category || "",
    card: a.card || "",
    alt: a.alt || "",
    image: a.thumbUrl || `/assets/img/articles/${a.slug}.webp`,
    published: a.published || defaultPublished,
    minutes: readMinutes(body),
    normTitle: normalize(title),
    normAll: normalize(Object.values(fields).join(" ")),
    sentences,
    tf,
    len,
  }
}

let cache = null

function signature() {
  // Rebuild when any article file changes (cheap: mtimes only).
  return readdirSync(CONTENT).map((f) => `${f}:${statSync(join(CONTENT, f)).mtimeMs}`).join("|")
}

export function getIndex() {
  const sig = signature()
  if (cache && cache.sig === sig) return cache
  const data = JSON.parse(readFileSync(join(CONTENT, "articles.json"), "utf8"))
  const docs = data.articles.map((a) => parseArticle(a, data.published))
  const avgLen = {}
  for (const f of Object.keys(FIELD_WEIGHTS)) avgLen[f] = docs.reduce((s, d) => s + d.len[f], 0) / Math.max(1, docs.length) || 1
  const df = new Map()
  for (const d of docs) {
    const seen = new Set()
    for (const f of Object.keys(FIELD_WEIGHTS)) for (const t of d.tf[f].keys()) seen.add(t)
    for (const t of seen) df.set(t, (df.get(t) || 0) + 1)
  }
  cache = { sig, docs, avgLen, df, vocab: [...df.keys()], categories: data.categories || [] }
  return cache
}

function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const prev = new Array(b.length + 1)
  const cur = new Array(b.length + 1)
  const prev2 = new Array(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    let rowMin = cur[0]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1)
      if (cur[j] < rowMin) rowMin = cur[j]
    }
    if (rowMin > max) return max + 1
    for (let j = 0; j <= b.length; j++) { prev2[j] = prev[j]; prev[j] = cur[j] }
  }
  return prev[b.length]
}

// Expand one query term into weighted index terms.
function expand(term, idx, isLast) {
  const out = new Map()
  const add = (t, w) => { if (idx.df.has(t) && (out.get(t) || 0) < w) out.set(t, w) }
  add(term, 1)
  for (const s of SYNONYMS.get(term) || []) add(s, SYNONYM_WEIGHT)
  if (isLast && term.length >= 3) for (const v of idx.vocab) if (v !== term && v.startsWith(term)) add(v, PREFIX_WEIGHT)
  let corrected = null
  if (!idx.df.has(term) && term.length >= 4 && !/^\d+$/.test(term)) {
    const max = term.length >= 8 ? 2 : 1
    let best = null
    for (const v of idx.vocab) {
      if (v.length < 3) continue
      const d = editDistance(term, v, max)
      if (d <= max) {
        add(v, FUZZY_WEIGHT / d)
        if (!best || d < best.d || (d === best.d && idx.df.get(v) > idx.df.get(best.v))) best = { v, d }
      }
    }
    if (best) {
      corrected = best.v
      for (const s of SYNONYMS.get(best.v) || []) add(s, SYNONYM_WEIGHT * FUZZY_WEIGHT)
    }
  }
  return { variants: out, corrected }
}

function snippetFor(doc, termSet, phrases) {
  let best = null
  for (let i = 0; i < doc.sentences.length; i++) {
    const s = doc.sentences[i]
    let hits = 0
    for (const t of termSet.keys()) if (s.terms.has(t)) hits += termSet.get(t)
    const norm = phrases.length ? normalize(s.text) : ""
    for (const p of phrases) if (norm.includes(p)) hits += 3
    if (hits > 0 && (!best || hits > best.hits)) best = { i, hits }
  }
  if (!best) {
    const s = doc.sentences[0]
    return { text: doc.card || (s ? s.text : ""), section: "", id: "" }
  }
  const s = doc.sentences[best.i]
  let text = s.text
  const next = doc.sentences[best.i + 1]
  if (text.length < 110 && next && next.id === s.id) text += " " + next.text
  if (text.length > 260) text = text.slice(0, 257).replace(/\s+\S*$/, "") + "..."
  return { text, section: s.section, id: s.id }
}

/**
 * @param {{ q?: string, topic?: string, sort?: "relevance" | "newest", limit?: number }} opts
 */
export function searchArticles({ q = "", topic = "", sort = "relevance", limit = 60 } = {}) {
  const idx = getIndex()
  const raw = String(q).slice(0, 200)
  const phrases = [...raw.matchAll(/"([^"]+)"/g)].map((m) => normalize(m[1])).filter(Boolean)
  const qTerms = [...new Set(terms(raw.replace(/"/g, " ")))]
  const endsWithSpace = /\s$/.test(raw)
  const pool = idx.docs.filter((d) => !topic || d.category === topic)

  if (!qTerms.length && !phrases.length) {
    const list = [...pool].sort((a, b) => b.published.localeCompare(a.published) || b.n - a.n)
    return { query: raw, total: list.length, results: list.slice(0, limit).map((d) => present(d, null, 0)), suggestion: null, categories: idx.categories }
  }

  const N = idx.docs.length
  const idfOf = (t) => { const n = idx.df.get(t) || 0; return Math.log(1 + (N - n + 0.5) / (n + 0.5)) }
  // One idf per query word (its own, or its best stand-in when the word itself
  // is not in any article), so a rare synonym can never outrank the exact word.
  const expansions = qTerms.map((t, i) => {
    const e = expand(t, idx, i === qTerms.length - 1 && !endsWithSpace)
    let base = idx.df.has(t) ? t : null
    if (!base) for (const [v, w] of e.variants) if (!base || w > e.variants.get(base)) base = v
    return { ...e, idf: base ? idfOf(base) : 0 }
  })
  const scored = []
  for (const d of pool) {
    let score = 0
    let matched = 0
    const highlight = new Map()
    expansions.forEach(({ variants, idf }) => {
      let termBest = 0
      for (const [t, w] of variants) {
        let wtf = 0
        for (const [f, fw] of Object.entries(FIELD_WEIGHTS)) {
          const tf = d.tf[f].get(t)
          if (!tf) continue
          wtf += (fw * tf) / (1 - B + B * (d.len[f] / idx.avgLen[f]))
        }
        if (!wtf) continue
        const s = w * idf * ((wtf * (K1 + 1)) / (wtf + K1))
        if (s > termBest) termBest = s
        highlight.set(t, Math.max(highlight.get(t) || 0, w))
      }
      if (termBest > 0) { matched++; score += termBest }
    })
    let phraseOk = true
    for (const p of phrases) {
      if (d.normAll.includes(p)) score += d.normTitle.includes(p) ? 12 : 5
      else phraseOk = false
    }
    if (!phraseOk) continue
    if (score <= 0) continue
    const coverage = qTerms.length ? matched / qTerms.length : 1
    score *= 0.35 + 0.65 * coverage * coverage
    const whole = normalize(raw.replace(/"/g, " "))
    if (qTerms.length > 1 && whole && d.normTitle.includes(whole)) score *= 1.6
    scored.push({ d, score, highlight, coverage })
  }

  if (sort === "newest") scored.sort((a, b) => b.d.published.localeCompare(a.d.published) || b.score - a.score)
  else scored.sort((a, b) => b.score - a.score)

  // Drop weak tail matches when there are strong ones (e.g. a word in one citation).
  const top = scored[0]?.score || 0
  const kept = sort === "newest" ? scored : scored.filter((s, i) => i < 3 || s.score >= top * 0.15)

  const corrections = expansions.map((e, i) => e.corrected || qTerms[i])
  const suggestion = expansions.some((e) => e.corrected) ? corrections.join(" ") : null

  return {
    query: raw,
    total: kept.length,
    results: kept.slice(0, limit).map(({ d, highlight, coverage }) => present(d, snippetFor(d, highlight, phrases), coverage, highlight)),
    suggestion,
    categories: idx.categories,
  }
}

// Splits text into [{ t, m }] parts; m = true where a word matched the search.
function marked(text, set) {
  if (!set || !set.size) return [{ t: text, m: false }]
  const pieces = text.split(/([A-Za-z0-9\u00C0-\u024F'\u2019]+)/).filter(Boolean)
  const isWord = (p) => /[A-Za-z0-9]/.test(p)
  const hits = pieces.map((p) => {
    if (!isWord(p)) return false
    const n = normalize(p)
    return Boolean(n) && !STOPWORDS.has(n) && n.split(" ").some((w) => set.has(stem(w)))
  })
  // Two-word phrases indexed as one term ("grab bars", "tai chi").
  for (let i = 0; i + 2 < pieces.length; i++) {
    if (!isWord(pieces[i]) || pieces[i + 1] !== " " || !isWord(pieces[i + 2])) continue
    const n = normalize(`${pieces[i]} ${pieces[i + 2]}`)
    if (!n.includes(" ") && set.has(stem(n))) hits[i] = hits[i + 1] = hits[i + 2] = true
  }
  const parts = []
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]
    const hit = hits[i]
    const last = parts[parts.length - 1]
    if (last && last.m === Boolean(hit)) last.t += piece
    else parts.push({ t: piece, m: Boolean(hit) })
  }
  return parts
}

function present(d, snip, coverage, highlight) {
  const set = highlight ? new Set(highlight.keys()) : null
  return {
    titleParts: marked(d.title, set),
    snippetParts: marked(snip ? snip.text : d.card, set),
    slug: d.slug,
    url: `/${d.slug}`,
    title: d.title,
    kicker: d.kicker,
    category: d.category,
    summary: d.card,
    image: d.image,
    alt: d.alt,
    published: d.published,
    minutes: d.minutes,
    snippet: snip ? snip.text : d.card,
    section: snip && snip.section ? { title: snip.section, url: snip.id ? `/${d.slug}#${snip.id}` : `/${d.slug}` } : null,
    matchedAll: coverage === 1,
  }
}
