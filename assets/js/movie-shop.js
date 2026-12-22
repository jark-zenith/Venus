(() => {
  "use strict";
  const catalog = document.getElementById("movie-shop-catalog");
  if (!catalog || !window.getVenusSupabaseClient || !window.VENUS_SUPABASE_CONFIG) return;
  const client = window.getVenusSupabaseClient();
  const config = window.VENUS_SUPABASE_CONFIG;
  const notice = document.getElementById("movie-shop-notice");
  const count = document.getElementById("movie-shop-count");
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = (value) => "KSh " + Number(value || 0).toLocaleString("en-KE");
  const showNotice = (message, kind = "") => {
    notice.hidden = false;
    notice.dataset.kind = kind;
    notice.textContent = message;
  };
  const publicPoster = (path) => path ? client.storage.from("movie-posters").getPublicUrl(path).data.publicUrl : "";
  const kenyaTime = (value) => value ? new Intl.DateTimeFormat("en-KE", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi"
  }).format(new Date(value)) + " EAT" : "";

  let selectedProduct = null;
  let dialog = null;

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.className = "movie-checkout-dialog";
    dialog.setAttribute("aria-labelledby", "movie-checkout-title");
    dialog.innerHTML = '<form id="movie-checkout-form" method="dialog">' +
      '<button class="movie-dialog-close" type="button" aria-label="Close">×</button>' +
      '<p class="eyebrow">VENUS MOVIE SHOP</p><h2 id="movie-checkout-title">Test checkout details</h2>' +
      '<p class="movie-dialog-copy">Enter an email and WhatsApp number for this test transaction. Each test listing uses KSh 30 in Paystack test mode. No movie will be delivered or fulfilled.</p>' +
      '<label for="movie-customer-email">Email address for test receipt</label>' +
      '<input id="movie-customer-email" name="customer_email" type="email" autocomplete="email" maxlength="254" required placeholder="you@example.com">' +
      '<label for="movie-customer-whatsapp">WhatsApp number (include country code)</label>' +
      '<input id="movie-customer-whatsapp" name="customer_whatsapp" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" pattern="[+][1-9][0-9]{7,14}" required placeholder="+254712345678" aria-describedby="movie-whatsapp-help">' +
      '<small id="movie-whatsapp-help" class="movie-dialog-copy">Use international format, for example +254712345678.</small>' +
      '<p id="movie-checkout-message" class="movie-dialog-message" role="status"></p>' +
      '<button class="movie-shop-button" type="submit">Continue to secure payment</button>' +
      '<p class="movie-dialog-footnote">This is a Paystack test transaction only. Do not use real money; test-only listings are never delivered.</p></form>';
    document.body.append(dialog);
    dialog.querySelector(".movie-dialog-close").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.querySelector("form").addEventListener("submit", submitCheckout);
    return dialog;
  }

  function renderProduct(product) {
    const poster = publicPoster(product.poster_path);
    const type = product.product_type === "season" ? "Complete season" : "Movie";
    const detail = [product.release_year, product.age_rating, product.runtime_minutes ? product.runtime_minutes + " min" : null]
      .filter(Boolean).join(" · ");
    const genres = Array.isArray(product.genres) ? product.genres : [];
    const purchaseAllowed = product.is_test_only === true;
    return '<article class="movie-shop-card">' +
      (poster ? '<img class="movie-shop-poster" src="' + escapeHtml(poster) + '" alt="' + escapeHtml(product.title) + ' poster" loading="lazy">' : '<div class="movie-shop-poster-placeholder" aria-hidden="true">🎬</div>') +
      '<div class="movie-shop-card-body"><div class="movie-shop-badges"><span class="movie-shop-badge">' + type + '</span>' +
      (product.is_test_only ? '<span class="movie-shop-badge test">TEST LISTING</span>' : '') +
      (product.episode_count ? '<span class="movie-shop-badge">' + escapeHtml(product.episode_count) + ' episodes</span>' : '') +
      '</div><h3>' + escapeHtml(product.title) + '</h3>' +
      '<div class="movie-shop-meta">' + escapeHtml(detail || genres.join(" · ") || "Movie Shop selection") + '</div>' +
      '<p class="movie-shop-synopsis">' + escapeHtml(product.synopsis || "Details coming soon.") + '</p>' +
      (genres.length ? '<div class="movie-shop-meta">' + escapeHtml(genres.join(" · ")) + '</div>' : '') +
      (product.trailer_url ? '<a class="movie-shop-trailer" href="' + escapeHtml(product.trailer_url) + '" target="_blank" rel="noopener noreferrer">Watch trailer ↗</a>' : '') +
      '<div class="movie-shop-price-row"><strong class="movie-shop-price">' + money(product.price_kes) + '</strong>' +
      (purchaseAllowed ? '<button class="movie-shop-button" type="button" data-buy-product="' + escapeHtml(product.id) + '">Start test checkout</button>' : '<button class="movie-shop-button" type="button" disabled>Browse only</button>') +
      '</div>' +
      (!purchaseAllowed ? '<p class="movie-shop-meta">This title is browse-only. During testing, checkout is limited to listings marked TEST LISTING.</p>' :
        '<p class="movie-shop-meta">Test transaction only. Test listings are not delivered or fulfilled.</p>') +
      '</div></article>';
  }

  async function loadCatalog() {
    catalog.innerHTML = '<p class="movie-shop-loading">Loading the Movie Shop catalogue…</p>';
    const { data, error } = await client.from("movie_shop_products")
      .select("id,slug,title,product_type,release_year,synopsis,genres,runtime_minutes,age_rating,poster_path,trailer_url,price_kes,episode_count,is_test_only,rights_confirmed")
      .eq("is_published", true).order("created_at", { ascending: false });
    if (error) {
      catalog.innerHTML = '<p class="movie-shop-empty">The catalogue could not load. Please refresh the page in a moment.</p>';
      showNotice("Movie Shop is temporarily unable to load its catalogue.", "error");
      return;
    }
    count.textContent = (data || []).length + " listing(s)";
    catalog.innerHTML = data?.length ? data.map(renderProduct).join("") :
      '<p class="movie-shop-empty">No titles are listed yet. Please check back soon.</p>';
  }

  async function startCheckout(button) {
    const productId = button.dataset.buyProduct;
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    const session = sessionData?.session;
    if (sessionError || !session) {
      showNotice("Sign in to your Venus account before checkout. After signing in, return to Movie Shop.", "error");
      return;
    }
    selectedProduct = productId;
    const activeDialog = ensureDialog();
    const email = activeDialog.querySelector("#movie-customer-email");
    const message = activeDialog.querySelector("#movie-checkout-message");
    const whatsapp = activeDialog.querySelector("#movie-customer-whatsapp");
    email.value = session.user?.email || "";
    whatsapp.value = session.user?.phone || session.user?.user_metadata?.whatsapp || "";
    message.textContent = "";
    activeDialog.showModal();
    email.focus();
  }

  async function submitCheckout(event) {
    event.preventDefault();
    if (!selectedProduct) return;
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const message = form.querySelector("#movie-checkout-message");
    const email = String(form.elements.customer_email.value || "").trim().toLowerCase();
    const whatsapp = String(form.elements.customer_whatsapp.value || "").replace(/[\s()-]/g, "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      message.textContent = "Enter a valid email address for delivery.";
      return;
    }
    if (!/^[+][1-9][0-9]{7,14}$/.test(whatsapp)) {
      message.textContent = "Enter a valid WhatsApp number in international format, such as +254712345678.";
      return;
    }
    const { data: sessionData } = await client.auth.getSession();
    const session = sessionData?.session;
    if (!session) {
      message.textContent = "Your Venus session has expired. Sign in again before checkout.";
      return;
    }
    button.disabled = true;
    button.textContent = "Preparing secure checkout…";
    message.textContent = "Creating your order…";
    try {
      const response = await fetch(config.url + "/functions/v1/movie-shop-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + session.access_token },
        body: JSON.stringify({ product_id: selectedProduct, customer_email: email, customer_whatsapp: whatsapp }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.authorization_url) {
        const messages = {
          authentication_required: "Sign in to your Venus account before checkout.",
          movie_shop_sales_closed: "Movie Shop purchases are not open yet. Titles are listed for browsing only.",
          distribution_rights_not_confirmed: "Sales are paused until Venus receives the required distribution permits.",
          payment_live_mode_required: "Real payments are not open yet. Please check back after Venus payment approval.",
          movie_shop_payments_disabled: "Movie Shop checkout is temporarily paused. No payment was taken.",
          test_listing_required: "Only listings marked TEST LISTING are available for checkout during testing.",
          movie_shop_test_sales_closed: "Test checkout is currently paused. No payment was taken.",
          paystack_test_mode_not_configured: "Venus Paystack test credentials are unavailable. No payment was taken.",
          paystack_initialization_failed: "Paystack could not start the test checkout. No payment was taken; please try again later.",
          invalid_customer_whatsapp: "Enter a valid WhatsApp number in international format, such as +254712345678.",
          invalid_customer_email: "Enter a valid email address for delivery.",
          product_not_available: "This movie is not available for purchase.",
        };
        throw new Error(messages[payload.error] || payload.message || "Secure checkout could not be started.");
      }
      window.location.assign(payload.authorization_url);
    } catch (error) {
      message.textContent = error?.message || "Could not start checkout. Please try again.";
      button.disabled = false;
      button.textContent = "Retry test checkout";
    }
  }

  async function verifyReturn() {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    if (!reference) return;
    showNotice("Checking your payment confirmation…");
    const { data: sessionData } = await client.auth.getSession();
    const session = sessionData?.session;
    if (!session) {
      showNotice("Your payment return was received. Sign in to the same Venus account to verify this order.", "error");
      return;
    }
    try {
      const response = await fetch(config.url + "/functions/v1/movie-shop-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + session.access_token },
        body: JSON.stringify({ reference }),
      });
      const payload = await response.json().catch(() => ({}));
      if (payload.status === "paid") {
        const confirmation = payload.test_mode
          ? "Test payment confirmed for " + money(payload.amount_kes) + " — " + (payload.product_title || "this listing") + ". This was a test transaction; no movie will be delivered or fulfilled."
          : "Payment confirmed for " + money(payload.amount_kes) + " — " + (payload.product_title || "your movie") +
            ". Delivery email: " + (payload.customer_email || "the address provided at checkout") +
            ". Your 24-hour delivery window ends " + kenyaTime(payload.delivery_due_at) + ".";
        showNotice(confirmation, "success");
        const clean = new URL(window.location.href);
        clean.searchParams.delete("reference");
        clean.searchParams.delete("trxref");
        window.history.replaceState({}, "", clean.pathname + clean.search + clean.hash);
      } else if (payload.status === "pending") {
        showNotice("Your payment has not been confirmed yet. Refresh this page shortly to check again.");
      } else {
        showNotice(payload.message || payload.error || "The payment could not be confirmed. Contact Venus if money was deducted.", "error");
      }
    } catch (error) {
      showNotice(error?.message || "Could not verify the payment yet. Please refresh and try again.", "error");
    }
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-buy-product]");
    if (button) void startCheckout(button);
  });
  void loadCatalog();
  void verifyReturn();
})();