// Share one or more articles by text message, email, copy, or the device's
// share sheet. The message is built in the browser and handed to the person's
// own messaging or email app; nothing (number, address, note) is sent to or
// stored by this site.
(function () {
  const SITE = /(^|\.)homesafety\.solutions$/.test(location.hostname) ? location.origin : "https://www.homesafety.solutions"
  let dialog, items = [], options = {}

  const abs = (url) => new URL(url, SITE).href

  function message(note) {
    const lines = []
    if (note.trim()) lines.push(note.trim(), "")
    else lines.push(options.intro || (items.length > 1 ? "I thought these articles might help:" : "I thought this article might help:"), "")
    for (const it of items) {
      lines.push(it.title)
      lines.push(abs(it.url))
      lines.push("")
    }
    lines.push("From Home Safety Solutions, Tampa Bay")
    return lines.join("\n")
  }

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") n.className = v
      else if (k === "text") n.textContent = v
      else n.setAttribute(k, v)
    }
    for (const k of kids) if (k) n.append(k)
    return n
  }

  function build() {
    dialog = el("dialog", { class: "share-dialog no-print no-narrate", "aria-labelledby": "share-title" })
    dialog.innerHTML = `
      <form method="dialog" class="share-form" novalidate>
        <div class="share-head">
          <h2 id="share-title">Share this article</h2>
          <button type="submit" value="close" class="share-close" aria-label="Close">
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </div>
        <ul class="share-items"></ul>
        <label for="share-note">Add a personal note <span class="share-optional">(optional)</span></label>
        <textarea id="share-note" rows="3" maxlength="500" placeholder="For example: Here is the article on grab bars we talked about at your visit."></textarea>

        <div class="share-channel">
          <label for="share-phone">Send by text message</label>
          <p class="share-hint" id="share-phone-hint">Enter a mobile number, or leave it blank and choose the person in your messaging app.</p>
          <div class="share-row">
            <input id="share-phone" type="tel" inputmode="tel" autocomplete="off" placeholder="(813) 555-0123" aria-describedby="share-phone-hint share-phone-err">
            <button type="button" class="btn btn-primary" data-act="sms">
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              Send by text
            </button>
          </div>
          <p class="share-error" id="share-phone-err" role="alert"></p>
        </div>

        <div class="share-channel">
          <label for="share-email">Send by email</label>
          <p class="share-hint" id="share-email-hint">Enter one or more addresses separated by commas, or leave it blank.</p>
          <div class="share-row">
            <input id="share-email" type="email" multiple autocomplete="off" placeholder="name@example.com" aria-describedby="share-email-hint share-email-err">
            <button type="button" class="btn btn-primary" data-act="email">
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
              Send by email
            </button>
          </div>
          <p class="share-error" id="share-email-err" role="alert"></p>
        </div>

        <div class="share-more">
          <button type="button" class="btn btn-secondary btn-small" data-act="copy">Copy message</button>
          <button type="button" class="btn btn-secondary btn-small" data-act="native" hidden>More ways to share</button>
        </div>
        <p class="share-status" role="status" aria-live="polite"></p>

        <details class="share-preview">
          <summary>Preview the message</summary>
          <pre></pre>
        </details>
        <p class="share-privacy">Private by design: your note, phone number and email address stay on this device. Your own messaging or email app sends the message; we never see or store it.</p>
      </form>`
    document.body.append(dialog)

    const $ = (s) => dialog.querySelector(s)
    const note = $("#share-note")
    const phone = $("#share-phone")
    const email = $("#share-email")
    const status = $(".share-status")
    const pre = $(".share-preview pre")
    const update = () => { pre.textContent = message(note.value) }
    note.addEventListener("input", update)
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close() })
    if (navigator.share) $('[data-act="native"]').hidden = false

    const setErr = (input, id, text) => {
      $(id).textContent = text
      if (text) input.setAttribute("aria-invalid", "true")
      else input.removeAttribute("aria-invalid")
    }

    dialog.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]")
      if (!btn) return
      const body = message(note.value)
      const subject = items.length > 1 ? `${items.length} articles from Home Safety Solutions` : items[0].title
      status.textContent = ""
      if (btn.dataset.act === "sms") {
        const raw = phone.value.trim()
        const digits = raw.replace(/[^\d+]/g, "")
        if (raw && digits.replace(/\D/g, "").length < 7) { setErr(phone, "#share-phone-err", "That number looks too short. Check it, or leave it blank."); phone.focus(); return }
        setErr(phone, "#share-phone-err", "")
        location.href = `sms:${encodeURIComponent(digits)}?&body=${encodeURIComponent(body)}`
        status.textContent = "Opening your messaging app. If nothing happens, use Copy message and paste it into a text."
        track("sms")
      } else if (btn.dataset.act === "email") {
        const list = email.value.split(/[,;\s]+/).filter(Boolean)
        const bad = list.find((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a))
        if (bad) { setErr(email, "#share-email-err", `"${bad}" does not look like an email address.`); email.focus(); return }
        setErr(email, "#share-email-err", "")
        location.href = `mailto:${list.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
        status.textContent = "Opening your email app. If nothing happens, use Copy message and paste it into an email."
        track("email")
      } else if (btn.dataset.act === "copy") {
        try {
          await navigator.clipboard.writeText(body)
          status.textContent = "Message copied. Paste it into a text, email or patient portal message."
        } catch {
          $(".share-preview").open = true
          status.textContent = "Could not copy automatically. Select the message in the preview below and copy it."
        }
        track("copy")
      } else if (btn.dataset.act === "native") {
        try {
          await navigator.share(items.length === 1 ? { title: items[0].title, text: body } : { title: subject, text: body })
          track("native")
        } catch { /* person closed the share sheet */ }
      }
    })
    dialog._update = update
  }

  function track(channel) {
    if (window.va) window.va("event", { name: "Article shared", data: { channel, count: items.length } })
  }

  // opts (all optional): title for the dialog heading, intro for the first line
  // of the message when no note is typed, placeholder for the note box.
  function open(list, opener, opts) {
    items = list.filter((x) => x && x.url && x.title)
    if (!items.length) return
    options = opts || {}
    if (!dialog) build()
    dialog.querySelector("#share-title").textContent = options.title || (items.length > 1 ? `Share ${items.length} articles` : "Share this article")
    const noteBox = dialog.querySelector("#share-note")
    if (!noteBox.dataset.defaultPlaceholder) noteBox.dataset.defaultPlaceholder = noteBox.placeholder
    noteBox.placeholder = options.placeholder || noteBox.dataset.defaultPlaceholder
    const ul = dialog.querySelector(".share-items")
    ul.replaceChildren(...items.map((it) => el("li", { text: it.title })))
    dialog.querySelector(".share-status").textContent = ""
    dialog._update()
    dialog.showModal()
    dialog.querySelector("#share-note").focus()
    if (opener) dialog.addEventListener("close", () => opener.focus(), { once: true })
  }

  window.HSSShare = { open }

  // Any button with data-share-url opens the dialog for that article.
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-share-url]")
    if (!btn) return
    e.preventDefault()
    open([{ title: btn.dataset.shareTitle, url: btn.dataset.shareUrl }], btn)
  })
})()
