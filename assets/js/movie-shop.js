(() => {
  "use strict";
  const catalog = document.getElementById("movie-shop-catalog");
  if (!catalog || !window.getVenusSupabaseClient) return;
  const client = window.getVenusSupabaseClient();
  const notice = document.getElementById("movie-shop-notice");
  const count = document.getElementById("movie-shop-count");
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const publicPoster = (path) => path ? client.storage.from("movie-posters").getPublicUrl(path).data.publicUrl : "";
  const showNotice = (message, kind = "") => {
    notice.hidden = false;
    notice.dataset.kind = kind;
    notice.textContent = message;
  };
  let selectedProduct = null;
  let dialog = null;

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.className = "movie-checkout-dialog";
    dialog.setAttribute("aria-labelledby", "movie-checkout-title");
    dialog.innerHTML = '<form id="movie-enquiry-form">' +
      '<button class="movie-dialog-close" type="button" aria-label="Close">×</button>' +
      '<p class="eyebrow">VENUS MOVIE SHOP</p><h2 id="movie-checkout-title">Enquire about this title</h2>' +
      '<p class="movie-dialog-copy">Share your contact details. Venus will confirm availability, rights, price and next steps directly. No trial checkout or online payment is used.</p>' +
      '<label for="movie-customer-name">Your name</label><input id="movie-customer-name" name="customer_name" type="text" autocomplete="name" maxlength="120" required placeholder="Full name">' +
      '<label for="movie-customer-email">Email address</label><input id="movie-customer-email" name="customer_email" type="email" autocomplete="email" maxlength="254" required placeholder="you@example.com">' +
      '<label for="movie-customer-phone">Phone number</label><input id="movie-customer-phone" name="customer_phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="24" required placeholder="+254 712 345 678">' +
      '<label for="movie-customer-message">Message (optional)</label><textarea id="movie-customer-message" name="message" rows="3" maxlength="1200" placeholder="Any question about this title?"></textarea>' +
      '<p id="movie-enquiry-message" class="movie-dialog-message" role="status"></p>' +
      '<button class="movie-shop-button" type="submit">Send enquiry</button>' +
      '<p class="movie-dialog-footnote">This is an enquiry only. No payment is taken and no title is sold or delivered by submitting this form.</p></form>';
    document.body.append(dialog);
    dialog.querySelector(".movie-dialog-close").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    dialog.querySelector("form").addEventListener("submit", submitEnquiry);
    return dialog;
  }

  function renderProduct(product) {
    const poster = publicPoster(product.poster_path);
    const type = product.product_type === "season" ? "Complete season" : "Movie";
    const detail = [product.release_year, product.age_rating, product.runtime_minutes ? product.runtime_minutes + " min" : null]
      .filter(Boolean).join(" · ");
    const genres = Array.isArray(product.genres) ? product.genres : [];
    return '<article class="movie-shop-card">' +
      (poster ? '<img class="movie-shop-poster" src="' + escapeHtml(poster) + '" alt="' + escapeHtml(product.title) + ' poster" loading="lazy">' : '<div class="movie-shop-poster-placeholder" aria-hidden="true">🎬</div>') +
      '<div class="movie-shop-card-body"><div class="movie-shop-badges"><span class="movie-shop-badge">' + type + '</span>' +
      (product.episode_count ? '<span class="movie-shop-badge">' + escapeHtml(product.episode_count) + ' episodes</span>' : '') +
      '</div><h3>' + escapeHtml(product.title) + '</h3>' +
      '<div class="movie-shop-meta">' + escapeHtml(detail || genres.join(" · ") || "Movie Shop selection") + '</div>' +
      '<p class="movie-shop-synopsis">' + escapeHtml(product.synopsis || "Send an enquiry for more information.") + '</p>' +
      (genres.length ? '<div class="movie-shop-meta">' + escapeHtml(genres.join(" · ")) + '</div>' : '') +
      (product.trailer_url ? '<a class="movie-shop-trailer" href="' + escapeHtml(product.trailer_url) + '" target="_blank" rel="noopener noreferrer">Watch trailer ↗</a>' : '') +
      '<div class="movie-shop-price-row"><strong class="movie-shop-price">Ask for current price</strong>' +
      '<button class="movie-shop-button" type="button" data-enquire-product="' + escapeHtml(product.id) + '">Send enquiry</button></div>' +
      '<p class="movie-shop-meta">Enquiry only. Venus confirms rights and availability before any sale.</p>' +
      '</div></article>';
  }

  async function loadCatalog() {
    catalog.innerHTML = '<p class="movie-shop-loading">Loading the Movie Shop catalogue…</p>';
    const { data, error } = await client.from("movie_shop_products")
      .select("id,slug,title,product_type,release_year,synopsis,genres,runtime_minutes,age_rating,poster_path,trailer_url,episode_count")
      .eq("is_published", true).eq("is_test_only", false).order("created_at", { ascending: false });
    if (error) {
      catalog.innerHTML = '<p class="movie-shop-empty">The catalogue could not load. Please refresh the page in a moment.</p>';
      showNotice("Movie Shop is temporarily unable to load its catalogue.", "error");
      return;
    }
    count.textContent = (data || []).length + " listing(s)";
    catalog.innerHTML = data?.length ? data.map(renderProduct).join("") : '<p class="movie-shop-empty">No titles are listed yet. Please check back soon.</p>';
  }

  async function startEnquiry(productId) {
    selectedProduct = (await loadProducts()).find((item) => item.id === productId) || null;
    if (!selectedProduct) { showNotice("That title is no longer available. Refresh the catalogue and try again.", "error"); return; }
    const activeDialog = ensureDialog();
    const form = activeDialog.querySelector("form");
    form.reset();
    const message = activeDialog.querySelector("#movie-enquiry-message");
    message.textContent = "";
    activeDialog.showModal();
    activeDialog.querySelector("#movie-customer-name").focus();
  }

  let productsCache = [];
  async function loadProducts() {
    if (productsCache.length) return productsCache;
    const { data, error } = await client.from("movie_shop_products").select("id,title,product_type,is_published").eq("is_published", true).eq("is_test_only", false);
    if (error) throw error;
    productsCache = data || [];
    return productsCache;
  }

  async function submitEnquiry(event) {
    event.preventDefault();
    if (!selectedProduct) return;
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const message = form.querySelector("#movie-enquiry-message");
    const name = String(form.elements.customer_name.value || "").trim();
    const email = String(form.elements.customer_email.value || "").trim().toLowerCase();
    const phone = String(form.elements.customer_phone.value || "").trim();
    const note = String(form.elements.message.value || "").trim();
    if (name.length < 2 || name.length > 120) { message.textContent = "Enter your full name."; return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) { message.textContent = "Enter a valid email address."; return; }
    const digits = phone.replace(/[^0-9]/g, "");
    if (digits.length < 8 || digits.length > 15) { message.textContent = "Enter a valid phone number, including the country code."; return; }
    button.disabled = true;
    button.textContent = "Sending…";
    message.textContent = "Sending your enquiry to Venus…";
    try {
      const { data: auth } = await client.auth.getUser();
      const { error } = await client.from("movie_shop_enquiries").insert({
        product_id: selectedProduct.id,
        product_title: selectedProduct.title,
        product_type: selectedProduct.product_type === "season" ? "season" : "movie",
        user_id: auth.user?.id ?? null,
        customer_name: name,
        customer_email: email,
        customer_phone: phone,
        message: note || null,
        status: "new"
      });
      if (error) throw error;
      message.textContent = "Your enquiry has been received. Venus will contact you using the details you provided.";
      showNotice("Enquiry received. No payment has been taken.", "success");
      window.setTimeout(() => { if (dialog?.open) dialog.close(); }, 1400);
    } catch (error) {
      message.textContent = error?.message || "Your enquiry could not be sent. Please try again or contact Venus.";
      button.disabled = false;
      button.textContent = "Send enquiry";
    }
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-enquire-product]");
    if (button) void startEnquiry(button.dataset.enquireProduct);
  });
  void loadProducts().then((rows) => { productsCache = rows; }).catch(() => {});
  void loadCatalog();
})();