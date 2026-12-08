// Discharge article library (/d/c): filter articles by patient
// need, search in clinical or everyday words, build a packet and send it with
// share.js. The packet uses the same session list as /articles, so articles
// picked on either page travel together. Nothing about a patient is stored.
(function () {
  const root = document.querySelector("[data-dl]")
  const dataEl = document.getElementById("dl-data")
  if (!root || !dataEl) return
  const D = JSON.parse(dataEl.textContent)
  const KEY = "hss-share-list"
  const $ = (s, el = document) => el.querySelector(s)
  const $$ = (s, el = document) => [...el.querySelectorAll(s)]

  const results = $("[data-results]")
  const cards = new Map($$(".dl-card", results).map((li) => [li.dataset.slug, li]))
  const order = [...cards.keys()]
  const status = $("#dl-status")
  const title = $("[data-results-title]")
  const showAllBtn = $("[data-show-all]")
  const empty = $("[data-empty]")
  const more = $("[data-more]")
  const moreList = $("[data-more-list]")
  const moreSummary = $("[data-more-summary]")
  const input = $("#dl-q")
  const clearNeeds = $("[data-clear-needs]")
  const quick = $("[data-quick]")
  const active = $("[data-active]")
  const roleSelect = $("#dl-role")
  const filterCount = $("[data-filter-count]")
  const filtersToggle = $("[data-filters-toggle]")
  const filterPanel = $("#dl-filter-panel")

  const state = { role: "all", needs: new Set(), q: "", all: false }
  let packet = []
  try { packet = JSON.parse(sessionStorage.getItem(KEY) || "[]").filter((p) => p && p.url && p.title) } catch { packet = [] }

  // ---------- helpers
  const norm = (s) => s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim()
  const roleOf = (id) => D.roles.find((r) => r.id === id) || D.roles[0]
  const slugOfUrl = (u) => u.replace(/^https?:\/\/[^/]+/, "").replace(/^\//, "").replace(/[?#].*$/, "")
  const inPacket = (slug) => packet.some((p) => slugOfUrl(p.url) === slug)
  const el = (tag, cls, text) => {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }

  // Needs whose label or clinical terms match the typed words ("THR" -> hip fracture).
  function needsForQuery(q) {
    const nq = norm(q)
    if (!nq) return []
    const padded = ` ${nq} `
    return Object.entries(D.needs).filter(([, n]) => [n.label, ...n.terms].some((t) => {
      const nt = norm(t)
      if (!nt) return false
      return padded.includes(` ${nt} `) || (nq.length >= 3 && nt.startsWith(nq)) || (nq.length >= 4 && ` ${nt} `.includes(` ${nq}`))
    })).map(([id]) => id)
  }

  function rankFor(slug, ids) {
    let score = 0
    for (const id of ids) {
      const i = D.needs[id].slugs.indexOf(slug)
      if (i >= 0) score += 100 - i * 5
    }
    return score
  }

  // ---------- quick picks: the chosen discipline's most-used needs
  function renderRoleGroup() {
    const role = roleOf(state.role)
    quick.replaceChildren(...role.needs.map((id) => {
      const li = el("li")
      const b = el("button", "dl-chip")
      b.type = "button"
      b.dataset.need = id
      b.setAttribute("aria-pressed", String(state.needs.has(id)))
      b.append(D.needs[id].label + " ")
      const c = el("span", "dl-chip-count", String(D.needs[id].slugs.length))
      b.append(c, el("span", "visually-hidden", " articles"))
      li.append(b)
      return li
    }))
  }

  function syncChips() {
    $$(".dl-chip", root).forEach((b) => b.setAttribute("aria-pressed", String(state.needs.has(b.dataset.need))))
    $$("input[data-need]", root).forEach((c) => { c.checked = state.needs.has(c.value) })
    clearNeeds.hidden = state.needs.size === 0
    filterCount.textContent = state.needs.size ? `(${state.needs.size} on)` : ""
  }

  const xIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>'
  function renderActive(q, selected) {
    const pills = selected.map((id) => ({ id, label: D.needs[id].label }))
    if (q) pills.push({ id: "", label: `"${q}"` })
    active.replaceChildren(...pills.map((p) => {
      const li = el("li")
      const b = el("button", "dl-pill")
      b.type = "button"
      if (p.id) b.dataset.unneed = p.id
      else b.dataset.unq = ""
      b.append(p.label)
      b.insertAdjacentHTML("beforeend", xIcon)
      b.append(el("span", "visually-hidden", ` (remove ${p.id ? "filter" : "search"})`))
      li.append(b)
      return li
    }))
    active.hidden = pills.length === 0 || state.all
  }

  // ---------- results
  let apiController, apiTimer
  function update({ fromTyping = false } = {}) {
    syncUrl()
    const q = state.q.trim()
    const queryNeeds = needsForQuery(q)
    const tokens = norm(q).split(" ").filter((t) => t.length > 1)
    const selected = [...state.needs]
    let list
    let heading

    if (state.all) {
      list = [...order]
      heading = `All ${order.length} articles`
    } else if (q || selected.length) {
      list = order.filter((slug) => {
        const li = cards.get(slug)
        const has = li.dataset.needs.split(" ")
        if (selected.length && !selected.some((id) => has.includes(id))) return false
        if (!q) return true
        if (queryNeeds.some((id) => has.includes(id))) return true
        return tokens.length > 0 && tokens.every((t) => li.dataset.text.includes(t))
      })
      const ids = [...selected, ...queryNeeds]
      list.sort((a, b) => rankFor(b, ids) - rankFor(a, ids) || order.indexOf(a) - order.indexOf(b))
      heading = "Matching articles"
    } else {
      const role = roleOf(state.role)
      if (role.id === "all") list = D.defaultPicks.filter((s) => cards.has(s))
      else list = order.filter((s) => rankFor(s, role.needs) > 0).sort((a, b) => rankFor(b, role.needs) - rankFor(a, role.needs)).slice(0, 8)
      heading = role.id === "all" ? "Often shared at discharge" : `Often shared by ${role.plural}`
    }

    title.textContent = heading
    renderActive(q, selected)
    showAllBtn.textContent = state.all ? "Back to my results" : `Show all ${order.length} articles`
    const shown = new Set(list)
    for (const [slug, li] of cards) {
      li.hidden = !shown.has(slug)
      const why = $("[data-why]", li)
      const has = li.dataset.needs.split(" ")
      const hits = [...new Set([...selected, ...queryNeeds])].filter((id) => has.includes(id))
      why.hidden = hits.length === 0 || state.all
      why.textContent = hits.length ? `Covers: ${hits.map((id) => D.needs[id].label).join(", ")}` : ""
    }
    list.forEach((slug) => results.append(cards.get(slug)))

    const where = [q && `"${q}"`, selected.length && selected.map((id) => D.needs[id].label).join(" or ")].filter(Boolean).join(" and ")
    if (state.all) status.textContent = ""
    else if (q || selected.length) status.textContent = list.length ? `${list.length} ${list.length === 1 ? "article" : "articles"} for ${where}.` : `No articles are tagged for ${where} yet.`
    else status.textContent = ""

    empty.hidden = list.length > 0 || state.all
    $("[data-suggest-from-search]").dataset.topic = q || selected.map((id) => D.needs[id].label).join(", ")

    clearTimeout(apiTimer)
    if (apiController) apiController.abort()
    more.hidden = true
    if (q.length >= 3 && !state.all) apiTimer = setTimeout(() => fullText(q, shown), fromTyping ? 300 : 0)
  }

  // Full-text search over every article (synonyms, typos) for anything the
  // tags above missed. Shown separately so the tagged list stays precise.
  async function fullText(q, shown) {
    apiController = new AbortController()
    try {
      const res = await fetch(`/api/article-search?${new URLSearchParams({ q })}`, { signal: apiController.signal })
      if (!res.ok) return
      const data = await res.json()
      const extra = (data.results || []).filter((r) => r.matchedAll !== false && !shown.has(r.slug)).slice(0, 6)
      if (!extra.length) return
      moreList.replaceChildren(...extra.map((r) => {
        const li = el("li")
        const a = el("a", "", r.title)
        a.href = r.url
        a.target = "_blank"
        a.rel = "noopener"
        a.append(el("span", "visually-hidden", " (opens in a new tab)"))
        const add = el("button", "btn btn-secondary btn-small dl-add")
        add.type = "button"
        add.dataset.add = r.slug
        add.setAttribute("aria-pressed", String(inPacket(r.slug)))
        add.append(el("span", "", ""), el("span", "visually-hidden", `: ${r.title}`))
        add.firstChild.dataset.addLabel = ""
        D.titles[r.slug] = D.titles[r.slug] || r.title
        li.append(a, add)
        return li
      }))
      moreSummary.textContent = `${extra.length} more ${extra.length === 1 ? "article mentions" : "articles mention"} "${q}"`
      more.hidden = false
      if (!$$(".dl-card:not([hidden])", results).length) {
        more.open = true
        empty.hidden = true
        status.textContent = `No articles are tagged for "${q}", but ${extra.length} mention it.`
      }
      syncAddButtons()
    } catch { /* aborted or offline: the tagged results still work */ }
  }

  // ---------- packet
  const packetList = $("[data-packet-list]")
  const packetLive = $("[data-packet-live]")
  const mini = $("[data-packet-mini]")

  // The packet lives in the page header; the mini bar takes over once it
  // scrolls out of view so Send is always one tap away.
  let packetVisible = true
  const syncMini = () => { mini.hidden = packet.length === 0 || packetVisible }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([e]) => { packetVisible = e.isIntersecting; syncMini() }).observe($("[data-packet]"))
  }

  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(packet)) } catch {} }

  function add(slug) {
    if (inPacket(slug) || !D.titles[slug]) return false
    packet.push({ url: `/${slug}`, title: D.titles[slug] })
    return true
  }
  function remove(slug) { packet = packet.filter((p) => slugOfUrl(p.url) !== slug) }

  function syncAddButtons() {
    $$("[data-add]").forEach((b) => {
      const on = inPacket(b.dataset.add)
      b.setAttribute("aria-pressed", String(on))
      b.classList.toggle("is-added", on)
      const label = $("[data-add-label]", b)
      if (label) label.textContent = on ? "In packet" : "Add to packet"
    })
  }

  function renderPacket(announce) {
    const n = packet.length
    $("[data-packet-count]").textContent = n ? `${n} ${n === 1 ? "article" : "articles"} ready to send` : "Build your packet"
    $("[data-packet-empty]").hidden = n > 0
    $("[data-packet-actions]").hidden = n === 0
    packetList.replaceChildren(...packet.map((p) => {
      const slug = slugOfUrl(p.url)
      const li = el("li")
      const a = el("a", "", p.title)
      a.href = p.url
      a.target = "_blank"
      a.rel = "noopener"
      const x = el("button", "dl-remove")
      x.type = "button"
      x.dataset.remove = slug
      x.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>'
      x.append(el("span", "visually-hidden", `Remove ${p.title}`))
      li.append(a, x)
      return li
    }))
    syncMini()
    $("[data-mini-count]").textContent = `Packet: ${n} ${n === 1 ? "article" : "articles"}`
    if (announce) packetLive.textContent = announce
    syncAddButtons()
    save()
  }

  function send(opener) {
    if (!packet.length || !window.HSSShare) return
    window.HSSShare.open(packet, opener, {
      title: packet.length > 1 ? `Send ${packet.length} articles` : "Send this article",
      intro: packet.length > 1 ? "Here are the articles we talked about for when you get home:" : "Here is the article we talked about for when you get home:",
      placeholder: "For example: Hi Mrs. Lopez, here are the articles we talked about. Start with the first one before your first night home.",
    })
  }

  function printPacket() {
    const origin = /(^|\.)homesafety\.solutions$/.test(location.hostname) ? location.origin : "https://www.homesafety.solutions"
    const sheet = el("section", "dl-print-sheet")
    sheet.append(el("h1", "", "Articles for your return home"))
    sheet.append(el("p", "", "Your care team picked these for you. Type the web address into any phone, tablet or computer. Each article also has a Listen button and a printable copy."))
    const ol = el("ol")
    for (const p of packet) {
      const li = el("li")
      li.append(el("strong", "", p.title), el("br"), el("span", "dl-print-url", new URL(p.url, origin).href.replace(/^https:\/\//, "")))
      ol.append(li)
    }
    sheet.append(ol, el("p", "dl-print-foot", "Home Safety Solutions, Tampa Bay  ·  homesafety.solutions  ·  (813) 365-9171"))
    document.body.append(sheet)
    document.body.classList.add("dl-printing")
    const done = () => { document.body.classList.remove("dl-printing"); sheet.remove() }
    window.addEventListener("afterprint", done, { once: true })
    window.print()
    setTimeout(() => { if (document.body.contains(sheet)) done() }, 1000)
  }

  // ---------- URL (so a colleague can be sent the same filtered view)
  function syncUrl() {
    const p = new URLSearchParams()
    if (state.role !== "all") p.set("role", state.role)
    if (state.needs.size) p.set("need", [...state.needs].join(","))
    if (state.q.trim()) p.set("q", state.q.trim())
    const qs = p.toString()
    history.replaceState(null, "", (qs ? `${location.pathname}?${qs}` : location.pathname) + location.hash)
  }

  // ---------- events
  roleSelect.addEventListener("change", () => {
    state.role = roleSelect.value
    state.all = false
    renderRoleGroup()
    syncChips()
    update()
  })

  const toggleNeed = (id, on) => {
    if (on) state.needs.add(id)
    else state.needs.delete(id)
    state.all = false
    syncChips()
    update()
  }
  root.addEventListener("click", (e) => {
    const chip = e.target.closest(".dl-chip")
    if (chip) { toggleNeed(chip.dataset.need, !state.needs.has(chip.dataset.need)); return }
    const pill = e.target.closest("[data-unneed]")
    if (pill) { toggleNeed(pill.dataset.unneed, false); input.focus(); return }
    if (e.target.closest("[data-unq]")) { input.value = ""; state.q = ""; update(); input.focus() }
  })
  root.addEventListener("change", (e) => {
    if (e.target.matches("input[data-need]")) toggleNeed(e.target.value, e.target.checked)
  })
  filtersToggle.addEventListener("click", () => {
    const open = filtersToggle.getAttribute("aria-expanded") !== "true"
    filtersToggle.setAttribute("aria-expanded", String(open))
    filterPanel.classList.toggle("is-open", open)
  })
  clearNeeds.addEventListener("click", () => {
    state.needs.clear()
    syncChips()
    update()
    input.focus()
  })

  $(".dl-search").addEventListener("submit", (e) => {
    e.preventDefault()
    state.q = input.value
    state.all = false
    update()
    $("#dl-results-h").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })
  })
  let typing
  input.addEventListener("input", () => {
    clearTimeout(typing)
    typing = setTimeout(() => { state.q = input.value; state.all = false; update({ fromTyping: true }) }, 180)
  })
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && input.value) { e.preventDefault(); input.value = ""; state.q = ""; update() }
  })

  showAllBtn.addEventListener("click", () => { state.all = !state.all; update() })

  document.addEventListener("click", (e) => {
    const addBtn = e.target.closest("[data-add]")
    if (addBtn) {
      const slug = addBtn.dataset.add
      if (inPacket(slug)) { remove(slug); renderPacket(`Removed ${D.titles[slug]}`) }
      else { add(slug); renderPacket(`Added ${D.titles[slug]}. ${packet.length} in packet.`) }
      return
    }
    const rm = e.target.closest("[data-remove]")
    if (rm) {
      const slug = rm.dataset.remove
      const items = $$("[data-remove]", packetList)
      const i = items.indexOf(rm)
      remove(slug)
      renderPacket(`Removed ${D.titles[slug] || "article"}. ${packet.length} left.`)
      const next = $$("[data-remove]", packetList)[Math.min(i, packet.length - 1)]
      ;(next || $("[data-packet-h]") || $("#dl-packet-h")).focus?.()
      return
    }
    const starter = e.target.closest("[data-starter]")
    if (starter) {
      const added = starter.dataset.starter.split(" ").filter(add).length
      renderPacket(added ? `Added ${added} ${added === 1 ? "article" : "articles"}. ${packet.length} in packet.` : "Those articles are already in the packet.")
      starter.textContent = added ? "Added to packet" : "Already in packet"
      setTimeout(() => { starter.innerHTML = starter.dataset.label }, 2500)
      return
    }
    const sendBtn = e.target.closest("[data-packet-send]")
    if (sendBtn) { send(sendBtn); return }
    if (e.target.closest("[data-packet-print]")) { printPacket(); return }
    if (e.target.closest("[data-packet-clear]")) {
      packet = []
      renderPacket("Packet cleared")
      $("#dl-packet-h").setAttribute("tabindex", "-1")
      $("#dl-packet-h").focus()
      return
    }
    const sugg = e.target.closest("[data-suggest-from-search]")
    if (sugg) {
      const topic = $("#idea-topic")
      if (sugg.dataset.topic && !topic.value) topic.value = sugg.dataset.topic
      setTimeout(() => topic.focus(), 0)
    }
  })
  $$("[data-starter]").forEach((b) => { b.dataset.label = b.innerHTML })

  // ---------- suggest an article
  const form = $("[data-suggest]")
  if (form) {
    const fStatus = $("[data-suggest-status]", form)
    // Rough guard against pasting patient identifiers into a free-text box.
    const looksLikePHI = (s) => /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(s) || /\b\d{6,}\b/.test(s) || /\b(mrn|dob|room\s*#?\s*\d+|bed\s*\d+)\b/i.test(s)
    const setErr = (field, msg) => {
      const f = $(`#idea-${field}`, form)
      $(`#idea-${field}-err`, form).textContent = msg
      if (msg) f.setAttribute("aria-invalid", "true")
      else f.removeAttribute("aria-invalid")
      return !msg
    }
    form.addEventListener("submit", async (e) => {
      e.preventDefault()
      const topic = $("#idea-topic", form).value.trim()
      const details = $("#idea-details", form).value.trim()
      const email = $("#idea-email", form).value.trim()
      const role = $("#idea-role", form).value
      fStatus.textContent = ""
      fStatus.classList.remove("is-error")
      const ok = [
        setErr("topic", topic.length < 3 ? "Please describe the topic in a few words." : looksLikePHI(topic) ? "This looks like it may include patient details. Please describe the topic only." : ""),
        setErr("details", looksLikePHI(details) ? "This looks like it may include a date, room or record number. Please remove patient details." : ""),
        setErr("email", email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "That email address does not look right. Fix it or leave it blank." : ""),
      ].every(Boolean)
      if (!ok) { $('[aria-invalid="true"]', form).focus(); return }

      const btn = $('button[type="submit"]', form)
      btn.disabled = true
      try {
        const res = await fetch("/api/article-idea", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic, details, role, email, website_confirm: $("#idea-website", form).value }),
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok) {
          form.reset()
          fStatus.textContent = "Thank you. Your idea is in. We read every one."
          if (window.va) window.va("event", { name: "Article idea sent", data: { role: role || "none" } })
        } else if (data.fallback === "email") {
          const body = [`Article idea: ${topic}`, details && `What patients ask: ${details}`, role && `Discipline: ${role}`, email && `Reply to: ${email}`].filter(Boolean).join("\n\n")
          location.href = `mailto:info@homesafety.solutions?subject=${encodeURIComponent(`Article idea: ${topic}`)}&body=${encodeURIComponent(body)}`
          fStatus.textContent = "Opening your email app with the idea filled in. Press send there to finish."
        } else {
          fStatus.classList.add("is-error")
          fStatus.textContent = data.error || "Something went wrong. Please email your idea to info@homesafety.solutions."
        }
      } catch {
        fStatus.classList.add("is-error")
        fStatus.textContent = "Could not send right now. Please email your idea to info@homesafety.solutions."
      } finally {
        btn.disabled = false
      }
    })
  }

  // ---------- start
  const params = new URLSearchParams(location.search)
  const roleParam = params.get("role")
  if (roleParam && D.roles.some((r) => r.id === roleParam)) {
    state.role = roleParam
  }
  roleSelect.value = state.role
  for (const id of (params.get("need") || "").split(",")) if (D.needs[id]) state.needs.add(id)
  if (params.get("q")) { state.q = params.get("q").slice(0, 120); input.value = state.q }
  renderRoleGroup()
  syncChips()
  renderPacket()
  update()
})()
