(() => {
  "use strict";
  const catalog = document.getElementById("movie-shop-catalog");
  const count = document.getElementById("movie-shop-count");
  const notice = document.getElementById("movie-shop-notice");
  if (!catalog) return;
  let client = null, products = [], selected = null, pendingReference = "", pendingEmail = "", dialog = null, total = 0;
  const PAGE_SIZE = 12;

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[c]);
  const safeHttpUrl = (value) => {
    try {
      const url = new URL(String(value ?? ""), "https://venuswork.co.ke");
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch {
      return "";
    }
  };
  const money = (v) => "KSh " + Number(v || 0).toLocaleString("en-KE");
  const noticeText = (message, kind = "info") => { if (notice) { notice.textContent = message; notice.dataset.kind = kind; notice.hidden = !message; } };
  const getClient = () => { try { return window.getVenusSupabaseClient?.() ?? null; } catch { return null; } };

  function loadError(message) {
    catalog.innerHTML = '<div class="movie-shop-empty"><p>' + esc(message) + '</p><button class="movie-shop-button" id="movie-shop-retry" type="button">Try again</button></div>';
    document.getElementById("movie-shop-retry")?.addEventListener("click", () => void loadCatalog());
    if (count) count.textContent = "";
  }
  function poster(path) {
    if (!path) return null;
    if (/^https?:\/\//i.test(path)) return { url: path };
    const url = client.storage.from("movie-posters").getPublicUrl(path).data?.publicUrl || "";
    return url ? { url } : null;
  }
  function render(p, index = 0) {
    const genres = Array.isArray(p.genres) ? p.genres.join(" · ") : String(p.genres || "");
    const posterInfo = poster(p.poster_path);
    return '<article class="movie-shop-card">' +
      (posterInfo?.url ? '<img class="movie-shop-poster" src="' + esc(posterInfo.url) + '" alt="' + esc(p.title) + ' poster" loading="' + (index < 2 ? "eager" : "lazy") + '" decoding="async" fetchpriority="' + (index === 0 ? "high" : "auto") + '" width="420" height="630">' : '<div class="movie-shop-poster-placeholder">🎬</div>') +
      '<div class="movie-shop-card-body"><div class="movie-shop-badges"><span class="movie-shop-badge">' + esc(p.release_year || "Movie") + '</span>' +
      (p.product_type === "season" ? '<span class="movie-shop-badge">Season</span>' : '') + '</div><h3>' + esc(p.title) + '</h3>' +
      '<p class="movie-shop-meta">' + esc(genres || "Movie") + (p.runtime_minutes ? " · " + esc(p.runtime_minutes) + " min" : "") + '</p>' +
      '<p class="movie-shop-synopsis">' + esc(p.synopsis || "Available from Venus Movie Shop.") + '</p>' +
      '<div class="movie-shop-price-row"><span class="movie-shop-price">' + money(p.price_kes) + '</span>' +
      '<button class="movie-shop-button" type="button" data-buy-movie="' + esc(p.id) + '">Buy with M-Pesa</button><button class="movie-shop-button movie-shop-button-secondary" type="button" data-request-movie="' + esc(p.id) + '">Request a movie</button></div>' +
      (safeHttpUrl(p.trailer_url) ? '<a class="movie-shop-trailer" href="' + esc(safeHttpUrl(p.trailer_url)) + '" target="_blank" rel="noopener noreferrer">Watch trailer</a>' : '') +
      '</div></article>';
  }
  function makeDialog() {
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.className = "movie-shop-dialog";
    dialog.innerHTML = '<form id="movie-buy-form"><div class="movie-shop-dialog-heading"><div><p class="eyebrow">M-PESA ONLY</p><h2 id="movie-buy-title">Buy movie</h2></div><button type="button" class="movie-shop-dialog-close" aria-label="Close">×</button></div>' +
      '<p id="movie-buy-summary" class="movie-shop-dialog-summary"></p><label for="movie-buy-email">Delivery email</label><input id="movie-buy-email" name="email" type="email" maxlength="254" autocomplete="email" required placeholder="you@example.com">' +
      '<label for="movie-buy-phone">M-Pesa phone number</label><input id="movie-buy-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="0712345678">' +
      '<p class="movie-shop-dialog-note">Approve the STK prompt on your phone. After payment is confirmed, your order enters Venus’s email delivery queue.</p>' +
      '<p id="movie-buy-message" class="movie-shop-dialog-message" role="status" aria-live="polite"></p><div class="movie-shop-dialog-actions">' +
      '<button class="movie-shop-button" id="movie-buy-submit" type="submit">Send M-Pesa prompt</button><button class="movie-shop-button movie-shop-button-secondary" id="movie-buy-check" type="button" hidden>Check payment status</button></div></form>';
    document.body.appendChild(dialog);
    dialog.querySelector(".movie-shop-dialog-close").addEventListener("click", () => dialog.close());
    dialog.querySelector("#movie-buy-form").addEventListener("submit", e => { e.preventDefault(); void submit(); });
    dialog.querySelector("#movie-buy-check").addEventListener("click", () => void checkPayment(true));
    return dialog;
  }
  function message(text, kind = "info") {
    const node = dialog?.querySelector("#movie-buy-message");
    if (node) { node.textContent = text; node.dataset.kind = kind; }
  }
  function openBuy(p) {
    selected = p; pendingReference = ""; pendingEmail = "";
    const d = makeDialog(), form = d.querySelector("#movie-buy-form");
    form.reset(); d.querySelector("#movie-buy-title").textContent = "Buy " + p.title;
    d.querySelector("#movie-buy-summary").textContent = money(p.price_kes) + " · Enter your email and M-Pesa number.";
    message(""); d.querySelector("#movie-buy-submit").hidden = false; d.querySelector("#movie-buy-submit").disabled = false;
    d.querySelector("#movie-buy-check").hidden = true;
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  async function checkPayment(manual = false) {
    if (!pendingReference) return "none";
    if (manual) message("Checking M-Pesa confirmation…");
    try {
      const { data, error } = await client.functions.invoke("movie-shop-verify", { body: { reference: pendingReference } });
      if (error) throw error;
      if (data.status === "paid") {
        message("Payment confirmed. Your movie is queued for email delivery to " + pendingEmail + ". Venus will send it within 24 hours.", "success");
        dialog.querySelector("#movie-buy-submit").hidden = true; dialog.querySelector("#movie-buy-check").hidden = true;
        noticeText("Payment confirmed for " + selected.title + ". Your order is in the delivery queue.", "success");
        return "paid";
      }
      if (data.status === "failed") {
        message("M-Pesa did not confirm this payment. You can start a new purchase.", "error");
        dialog.querySelector("#movie-buy-submit").hidden = false; dialog.querySelector("#movie-buy-submit").disabled = false;
        dialog.querySelector("#movie-buy-check").hidden = true; return "failed";
      }
      if (data.status === "review_required") {
        message("This payment needs a manual check. Contact Venus before trying again.", "error");
        dialog.querySelector("#movie-buy-submit").hidden = true; dialog.querySelector("#movie-buy-check").hidden = true;
        return "review_required";
      }
      message(data.status === "awaiting_confirmation"
        ? "We've received your M-Pesa payment and are confirming it. No need to pay again."
        : (data.message || "Waiting for Safaricom's callback. Do not start another payment while this one is pending."));
      dialog.querySelector("#movie-buy-check").hidden = false; return "pending";
    } catch (e) {
      message(e?.message || "Could not check payment status. Try again shortly.", "error");
      dialog.querySelector("#movie-buy-check").hidden = false; return "error";
    }
  }
  async function submit() {
    if (!selected) return;
    const form = dialog.querySelector("#movie-buy-form");
    if (!form.reportValidity()) return;
    const email = String(form.elements.email.value).trim().toLowerCase();
    const phone = String(form.elements.phone.value).trim();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth?.user || auth.user.is_anonymous) {
      message("Sign in to your Venus account before buying. You can still browse the catalogue.", "error");
      return;
    }
    const submitButton = dialog.querySelector("#movie-buy-submit");
    submitButton.disabled = true; message("Creating your M-Pesa checkout…");
    try {
      const { data, error } = await client.functions.invoke("movie-shop-checkout", {
        body: { product_id: selected.id, customer_email: email, customer_whatsapp: phone },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.message || data.error);
      if ((data.status !== "pending" && data.status !== "awaiting_confirmation") || !data.reference) throw new Error("Safaricom did not return a valid STK request.");
      pendingReference = data.reference; pendingEmail = email;
      message(data.status === "awaiting_confirmation"
        ? "We've received your M-Pesa payment and are confirming it. No need to pay again."
        : (data.message || "M-Pesa prompt sent. Enter your PIN on your phone."));
      dialog.querySelector("#movie-buy-check").hidden = false;
      for (let i = 0; i < 30; i++) {
        await new Promise(resolve => window.setTimeout(resolve, 3000));
        const state = await checkPayment();
        if (state !== "pending" && state !== "error") return;
      }
      message("The STK prompt was sent, but confirmation has not arrived yet. Check your phone and use Check payment status. Do not pay again while pending.");
    } catch (e) {
      message(e?.message || "Could not start M-Pesa payment.", "error");
      submitButton.disabled = false;
    }
  }
  async function requestMovie(product) {
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth?.user || auth.user.is_anonymous) {
      window.location.assign("/login?next=" + encodeURIComponent("/movie-shop"));
      return;
    }
    const title = window.prompt("Movie title", product?.title || "");
    if (title === null || !title.trim()) return;
    const details = window.prompt("Add any details that will help Venus source this movie (optional).", "");
    if (details === null) return;
    const profile = auth.user.user_metadata || {};
    const name = [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.full_name || auth.user.email || "Venus customer";
    const { error } = await client.from("movie_shop_enquiries").insert({
      product_id: product?.id || null, product_title: title.trim(), product_type: product?.product_type || "movie",
      user_id: auth.user.id, customer_name: String(name).slice(0, 160), customer_email: auth.user.email || "",
      message: details.trim(), status: "new",
    });
    if (error) { noticeText(error.message || "Your movie request could not be sent.", "error"); return; }
    noticeText("Your movie request has been sent to Venus. We will follow up through your account email.", "success");
  }
  function renderCatalog() {
    catalog.innerHTML = products.map((product, index) => render(product, index)).join("") + (products.length < total
      ? '<div class="movie-shop-load-more"><button class="movie-shop-button movie-shop-button-secondary" type="button" data-load-more>Load more titles</button></div>' : "");
    catalog.querySelectorAll(".movie-shop-poster").forEach((image) => {
      image.addEventListener("error", () => {
        image.replaceWith(Object.assign(document.createElement("div"), { className: "movie-shop-poster-placeholder", textContent: "🎬" }));
      }, { once: true });
    });
  }
  async function loadMore() {
    const button = catalog.querySelector("[data-load-more]");
    if (!button || button.disabled || products.length >= total) return;
    button.disabled = true; button.textContent = "Loading…";
    try {
      const { data, error } = await client.from("movie_shop_products")
        .select("id,slug,title,product_type,release_year,age_rating,genres,runtime_minutes,episode_count,synopsis,price_kes,poster_path,trailer_url,is_published,is_test_only,rights_confirmed")
        .eq("is_published", true).eq("is_test_only", false).eq("rights_confirmed", true)
        .order("title", { ascending: true }).range(products.length, products.length + PAGE_SIZE - 1);
      if (error) throw error;
      products = products.concat(Array.isArray(data) ? data : []);
      if (count) count.textContent = products.length + (products.length < total ? " of " + total : "") + (total === 1 ? " title" : " titles");
      renderCatalog();
    } catch (error) { button.disabled = false; button.textContent = "Try loading more"; noticeText(error?.message || "Could not load more titles.", "error"); }
  }
  async function loadCatalog() {
    catalog.innerHTML = '<p class="movie-shop-loading">Loading the Movie Shop catalogue…</p>';
    client = getClient();
    if (!client) { loadError("The Movie Shop could not connect to Venus. Check your connection and try again."); return; }
    try {
      const query = client.from("movie_shop_products")
        .select("id,slug,title,product_type,release_year,age_rating,genres,runtime_minutes,episode_count,synopsis,price_kes,poster_path,trailer_url,is_published,is_test_only,rights_confirmed", { count: "exact" })
        .eq("is_published", true).eq("is_test_only", false).eq("rights_confirmed", true)
        .order("title", { ascending: true }).range(0, PAGE_SIZE - 1);
      const timeout = new Promise((_, reject) => window.setTimeout(() => reject(new Error("Catalogue request timed out after 12 seconds.")), 12000));
      const { data, error, count: totalCount } = await Promise.race([query, timeout]);
      if (error) throw error;
      products = Array.isArray(data) ? data : [];
      total = Number(totalCount ?? products.length);
      if (count) count.textContent = products.length + (total > products.length ? " of " + total : "") + (total === 1 ? " title" : " titles");
      if (!products.length) { catalog.innerHTML = '<p class="movie-shop-empty">No movies are available right now. Please check back shortly.</p>'; return; }
      renderCatalog();
      noticeText("");
    } catch (e) { loadError(e?.message || "The Movie Shop could not load. Please try again."); }
  }
  catalog.addEventListener("click", event => {
    if (event.target.closest("[data-load-more]")) { void loadMore(); return; }
    const requestButton = event.target.closest("[data-request-movie]");
    if (requestButton) { void requestMovie(products.find(p => p.id === requestButton.dataset.requestMovie)); return; }
    const button = event.target.closest("[data-buy-movie]");
    if (!button) return;
    const product = products.find(p => p.id === button.dataset.buyMovie);
    if (product) { client.auth.getUser().then(({ data }) => { if (!data?.user || data.user.is_anonymous) window.location.assign("/login?next=" + encodeURIComponent("/movie-shop")); else openBuy(product); }); }
  });
  void loadCatalog();
})();
