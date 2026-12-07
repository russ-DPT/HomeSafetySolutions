// Article search on /articles: search-as-you-type against /api/article-search,
// topic and sort filters, shareable search URLs (?q=&topic=), and a "share
// list" so several articles can be sent in one text or email.
(function () {
  const root = document.querySelector("[data-article-search]")
  if (!root) return
  const form = root.querySelector("form")
  const input = root.querySelector("#article-q")
  const topic = root.querySelector("#article-topic")
  const sort = root.querySelector("#article-sort")
  const status = root.querySelector("#article-search-status")
  const list = root.querySelector("#article-search-results")
  const clearBtn = root.querySelector("[data-search-clear]")
  const browse = document.querySelector("[data-article-browse]")
  const tray = document.querySelector("[data-share-tray]")
  const KEY = "hss-share-list"

  let picked = []
  try { picked = JSON.parse(sessionStorage.getItem(KEY) || "[]") } catch { picked = [] }
  const savePicked = () => { try { sessionStorage.setItem(KEY, JSON.stringify(picked)) } catch {} }

  let timer, controller, lastKey = ""

  const el = (tag, cls, text) => {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }
  const parts = (target, arr) => {
    for (const p of arr || []) target.append(p.m ? el("mark", "", p.t) : document.createTextNode(p.t))
    return target
  }
  const fmtDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })

  function syncUrl() {
    const p = new URLSearchParams()
    if (input.value.trim()) p.set("q", input.value.trim())
    if (topic.value) p.set("topic", topic.value)
    if (sort.value !== "relevance") p.set("sort", sort.value)
    const qs = p.toString()
    history.replaceState(null, "", qs ? `${location.pathname}?${qs}` : location.pathname)
  }

  function active() { return Boolean(input.value.trim() || topic.value) }

  function showBrowse(show) {
    if (browse) browse.hidden = !show
    list.hidden = show
    clearBtn.hidden = show
  }

  function schedule(delay) {
    clearTimeout(timer)
    timer = setTimeout(run, delay)
  }

  async function run() {
    syncUrl()
    if (!active()) {
      showBrowse(true)
      status.textContent = ""
      list.replaceChildren()
      lastKey = ""
      return
    }
    const params = new URLSearchParams({ q: input.value, topic: topic.value, sort: sort.value })
    const key = params.toString()
    if (key === lastKey) return
    lastKey = key
    if (controller) controller.abort()
    controller = new AbortController()
    root.setAttribute("aria-busy", "true")
    try {
      const res = await fetch(`/api/article-search?${key}`, { signal: controller.signal })
      if (!res.ok) throw new Error(String(res.status))
      render(await res.json())
    } catch (err) {
      if (err.name === "AbortError") return
      lastKey = ""
      showBrowse(false)
      list.replaceChildren()
      status.textContent = "Search is not available right now. Please browse the articles by topic below, or try again in a moment."
      if (browse) browse.hidden = false
    } finally {
      root.removeAttribute("aria-busy")
    }
  }

  function render(data) {
    showBrowse(false)
    const q = input.value.trim()
    const where = topic.value ? ` in ${topic.value}` : ""
    status.replaceChildren()
    if (!data.total) {
      status.append(`No articles match "${q}"${where}. `)
      if (data.suggestion) status.append(suggestionLink(data.suggestion, true))
      else status.append("Try fewer or simpler words, or pick another topic.")
      list.replaceChildren()
      return
    }
    const label = data.total === 1 ? "1 article" : `${data.total} articles`
    status.append(q ? `${label} for "${q}"${where}. ` : `${label}${where}. `)
    if (data.suggestion) status.append(suggestionLink(data.suggestion, false))
    list.replaceChildren(...data.results.map(card))
  }

  function suggestionLink(s, none) {
    const wrap = el("span")
    wrap.append(none ? "Did you mean " : "Also searched for ")
    const b = el("button", "link-button", s)
    b.type = "button"
    b.addEventListener("click", () => { input.value = s; schedule(0); input.focus() })
    wrap.append(b, "?")
    return wrap
  }

  function card(r) {
    const li = el("li", "search-result")
    const thumb = el("a", "search-thumb")
    thumb.href = r.url
    thumb.tabIndex = -1
    thumb.setAttribute("aria-hidden", "true")
    const img = el("img")
    img.src = r.image
    img.alt = ""
    img.width = 320
    img.height = 180
    img.loading = "lazy"
    img.decoding = "async"
    thumb.append(img)

    const body = el("div", "search-body")
    const meta = el("p", "search-kicker")
    meta.textContent = [r.category, r.kicker].filter(Boolean).join(" · ")
    const h = el("h3")
    const a = el("a")
    a.href = r.url
    parts(a, r.titleParts)
    h.append(a)
    const snip = parts(el("p", "search-snippet"), r.snippetParts)
    body.append(meta, h, snip)
    if (r.section) {
      const sec = el("p", "search-section")
      sec.append("Found in: ")
      const sl = el("a", "", r.section.title)
      sl.href = r.section.url
      sec.append(sl)
      body.append(sec)
    }
    const info = el("p", "search-meta")
    const t = el("time", "", fmtDate(r.published))
    t.dateTime = r.published
    info.append(t, ` · ${r.minutes} min read`)
    body.append(info)

    const actions = el("div", "search-actions")
    const share = el("button", "btn btn-secondary btn-small")
    share.type = "button"
    share.dataset.shareUrl = r.url
    share.dataset.shareTitle = r.title
    share.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>Share'
    share.append(el("span", "visually-hidden", `: ${r.title}`))

    const pick = el("label", "search-pick")
    const cb = el("input")
    cb.type = "checkbox"
    cb.checked = picked.some((p) => p.url === r.url)
    cb.addEventListener("change", () => {
      picked = picked.filter((p) => p.url !== r.url)
      if (cb.checked) picked.push({ url: r.url, title: r.title })
      savePicked()
      updateTray(true)
    })
    pick.append(cb, " Add to share list", el("span", "visually-hidden", `: ${r.title}`))
    actions.append(share, pick)
    body.append(actions)

    li.append(thumb, body)
    return li
  }

  function updateTray(announce) {
    if (!tray) return
    const n = picked.length
    tray.hidden = n === 0
    tray.querySelector("[data-tray-count]").textContent = n === 1 ? "1 article in your share list" : `${n} articles in your share list`
    if (announce) tray.querySelector("[data-tray-live]").textContent = n ? `${n} in share list` : "Share list cleared"
  }

  if (tray) {
    tray.querySelector("[data-tray-share]").addEventListener("click", (e) => window.HSSShare && window.HSSShare.open(picked, e.currentTarget))
    tray.querySelector("[data-tray-clear]").addEventListener("click", () => {
      picked = []
      savePicked()
      list.querySelectorAll(".search-pick input").forEach((c) => { c.checked = false })
      updateTray(true)
    })
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); lastKey = ""; schedule(0) })
  input.addEventListener("input", () => schedule(220))
  topic.addEventListener("change", () => schedule(0))
  sort.addEventListener("change", () => schedule(0))
  clearBtn.addEventListener("click", () => {
    input.value = ""
    topic.value = ""
    sort.value = "relevance"
    schedule(0)
    input.focus()
  })
  root.querySelectorAll("[data-try]").forEach((b) => b.addEventListener("click", () => {
    input.value = b.dataset.try
    schedule(0)
    input.focus()
  }))
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && input.value) { e.preventDefault(); input.value = ""; schedule(0) }
  })

  const params = new URLSearchParams(location.search)
  if (params.get("q")) input.value = params.get("q")
  if (params.get("topic") && [...topic.options].some((o) => o.value === params.get("topic"))) topic.value = params.get("topic")
  if (params.get("sort") === "newest") sort.value = "newest"
  updateTray(false)
  if (active()) run()
})()
