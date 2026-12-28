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
  let enquiryDialog = null;
  let purchaseDialog = null;
  let productsCache = [];

  function ensureEnquiryDialog() {
    if (enquiryDialog) return enquiryDialog;
    enquiryDialog = document.createElement("dialog");
    enquiryDialog.className = "movie-checkout-dialog";
    enquiryDialog.setAttribute("aria-labelledby", "movie-enquiry-title");
    enquiryDialog.innerHTML = '<form id="movie-enquiry-form">' +
      '<button class="movie-dialog-close" type="button" aria-label="Close">×</button>' +
      '<p class="eyebrow">VENUS MOVIE SHOP</p><h2 id="movie-enquiry-title">Enquire about this title</h2>' +
      '<p class="movie-dialog-copy">Send your details and Venus will follow up about this movie and purchase arrangements.</p>' +
      '<label for="movie-customer-name">Your name</label><input id="movie-customer-name" name="customer_name" type="text" autocomplete="name" maxlength="120" required placeholder="Full name">' +
      '<label for="movie-customer-email">Email address</label><input id="movie-customer-email" name="customer_email" type="email" autocomplete="email" maxlength="254" required placeholder="you@example.com">' +
      '<label for="movie-customer-phone">Phone number</label><input id="movie-customer-phone" name="customer_phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="24" required placeholder="+254 712 345 678">' +
      '<label for="movie-customer-message">Message (optional)</label><textarea id="movie-customer-message" name="message" rows="3" maxlength="1200" placeholder="Any question about this title?"></textarea>' +
      '<p id="movie-enquiry-message" class="movie-dialog-message" role="status"></p>' +
      '<button class="movie-shop-button" type="submit">Send enquiry</button>' +
      '<p class="movie-dialog-footnote">No payment is taken when you send an enquiry.</p></form>';
    document.body.append(enquiryDialog);
    enquiryDialog.querySelector(".movie-dialog-close").addEventListener("click", () => enquiryDialog.close());
    enquiryDialog.addEventListener("click", (event) => { if (event.target === enquiryDialog) enquiryDialog.close(); });
    enquiryDialog.querySelector("form").addEventListener("submit", submitEnquiry);
    return enquiryDialog;
  }

  function ensurePurchaseDialog() {
    if (purchaseDialog) return purchaseDialog;
    purchaseDialog = document.createElement("dialog");
    purchaseDialog.className = "movie-checkout-dialog";
    purchaseDialog.setAttribute("aria-labelledby", "movie-purchase-title");
    purchaseDialog.innerHTML = '<form id="movie-test-purchase-form">' +
      '<button class="movie-dialog-close" type="button" aria-label="Close">×</button>' +
      '<p class="eyebrow">VENUS MOVIE SHOP · TEST CHECKOUT</p><h2 id="movie-purchase-title">Test purchase</h2>' +
      '<p class="movie-dialog-copy">This is a KSh 30 Paystack test-mode transaction for Rise of the Guardians. It tests checkout and payment verification only. No movie file or viewing link will be delivered.</p>' +
      '<label for="movie-test-email">Receipt email</label><input id="movie-test-email" name="customer_email" type="email" autocomplete="email" maxlength="254" required placeholder="you@example.com">' +
      '<label for="movie-test-whatsapp">WhatsApp number</label><input id="movie-test-whatsapp" name="customer_whatsapp" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" required placeholder="+254712345678">' +
      '<p id="movie-test-purchase-message" class="movie-dialog-message" role="status"></p>' +
      '<button class="movie-shop-button" type="submit">Continue to secure test checkout · KSh 30</button>' +
      '<p class="movie-dialog-footnote">Sign in to your Venus account first. This is not a live movie sale.</p></form>';
    document.body.append(purchaseDialog);
    purchaseDialog.querySelector(".movie-dialog-close").addEventListener("click", () => purchaseDialog.close());
    purchaseDialog.addEventListener("click", (event) => { if (event.target === purchaseDialog) purchaseDialog.close(); });
    purchaseDialog.querySelector("form").addEventListener("submit", submitTestPurchase);
    return purchaseDialog;
  }

  function renderProduct(product) {
    const poster = publicPoster(product.poster_path);
    const type = product.product_type === "season" ? "Complete season" : "Movie";
    const detail = [product.release_year, product.age_rating, product.runtime_minutes ? product.runtime_minutes + " min" : null]
      .filter(Boolean).join(" · ");
    const genres = Array.isArray(product.genres) ? product.genres : [];
    const testOnly = product.is_test_only === true;
    const price = Number(product.price_kes);
    return '<article class="movie-shop-card">' +
      (poster ? '<img class="movie-shop-poster" src="' + escapeHtml(poster) + '" alt="' + escapeHtml(product.title) + ' poster" loading="lazy">' : '<div class="movie-shop-poster-placeholder" aria-hidden="true">🎬</div>') +
      '<div class="movie-shop-card-body"><div class="movie-shop-badges"><span class="movie-shop-badge">' + type + '</span>' +
      (testOnly ? '<span class="movie-shop-badge movie-shop-test-badge">TEST CHECKOUT</span>' : '') +
      (product.episode_count ? '<span class="movie-shop-badge">' + escapeHtml(product.episode_count) + ' episodes</span>' : '') +
      '</div><h3>' + escapeHtml(product.title) + '</h3>' +
      '<div class="movie-shop-meta">' + escapeHtml(detail || genres.join(" · ") || "Movie Shop selection") + '</div>' +
      '<p class="movie-shop-synopsis">' + escapeHtml(product.synopsis || "Contact Venus for more information about this title.") + '</p>' +
      (genres.length ? '<div class="movie-shop-meta">' + escapeHtml(genres.join(" · ")) + '</div>' : '') +
      (product.trailer_url ? '<a class="movie-shop-trailer" href="' + escapeHtml(product.trailer_url) + '" target="_blank" rel="noopener noreferrer">Watch trailer ↗</a>' : '') +
      '<div class="movie-shop-price-row"><strong class="movie-shop-price">KSh ' + escapeHtml(price.toLocaleString("en-KE")) + '</strong>' +
      (testOnly
        ? '<button class="movie-shop-button" type="button" data-buy-test-product="' + escapeHtml(product.id) + '">Buy for testing</button>'
        : '<button class="movie-shop-button" type="button" data-enquire-product="' + escapeHtml(product.id) + '">Purchase enquiry</button>') +
      '</div>' +
      (testOnly
        ? '<p class="movie-shop-meta">Test payment only. No movie file is delivered.</p>'
        : '<p class="movie-shop-meta">Available listing. Contact Venus to arrange purchase and delivery.</p>') +
      '</div></article>';
  }

  async function loadProducts() {
    const { data, error } = await client.from("movie_shop_products")
      .select("id,slug,title,product_type,release_year,synopsis,genres,runtime_minutes,age_rating,poster_path,trailer_url,episode_count,price_kes,is_test_only")
      .eq("is_published", true).order("created_at", { ascending: false });
    if (error) throw error;
    productsCache = data || [];
    return productsCache;
  }

  async function loadCatalog() {
    catalog.innerHTML = '<p class="movie-shop-loading">Loading the Movie Shop catalogue…</p>';
    try {
      const data = await loadProducts();
      count.textContent = data.length + " listing(s)";
      catalog.innerHTML = data.length ? data.map(renderProduct).join("") : '<p class="movie-shop-empty">No titles are listed yet. Please check back soon.</p>';
    } catch {
      catalog.innerHTML = '<p class="movie-shop-empty">The catalogue could not load. Please refresh the page in a moment.</p>';
      showNotice("Movie Shop is temporarily unable to load its catalogue.", "error");
    }
  }

  function startEnquiry(productId) {
    selectedProduct = productsCache.find((item) => item.id === productId && item.is_test_only !== true) || null;
    if (!selectedProduct) { showNotice("That title is no longer available. Refresh the catalogue and try again.", "error"); return; }
    const activeDialog = ensureEnquiryDialog();
    const form = activeDialog.querySelector("form");
    form.reset();
    activeDialog.querySelector("#movie-enquiry-message").textContent = "";
    activeDialog.showModal();
    activeDialog.querySelector("#movie-customer-name").focus();
  }

  function startTestPurchase(productId) {
    selectedProduct = productsCache.find((item) => item.id === productId && item.is_test_only === true) || null;
    if (!selectedProduct) { showNotice("The test listing is unavailable. Refresh the catalogue and try again.", "error"); return; }
    const activeDialog = ensurePurchaseDialog();
    activeDialog.querySelector("form").reset();
    activeDialog.querySelector("#movie-test-purchase-message").textContent = "";
    activeDialog.showModal();
    activeDialog.querySelector("#movie-test-email").focus();
  }

  async function submitTestPurchase(event) {
    event.preventDefault();
    if (!selectedProduct || selectedProduct.is_test_only !== true) return;
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const message = form.querySelector("#movie-test-purchase-message");
    const email = String(form.elements.customer_email.value || "").trim().toLowerCase();
    const whatsapp = String(form.elements.customer_whatsapp.value || "").trim().replace(/[\s()-]/g, "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) { message.textContent = "Enter a valid receipt email."; return; }
    if (!/^\+[1-9][0-9]{7,14}$/.test(whatsapp)) { message.textContent = "Enter your WhatsApp number with country code, e.g. +254712345678."; return; }
    button.disabled = true;
    button.textContent = "Preparing secure checkout…";
    message.textContent = "Checking your Venus sign-in and preparing the test payment…";
    try {
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError || !authData.user || authData.user.is_anonymous) throw new Error("Sign in to your Venus account before starting the test purchase.");
      const { data, error } = await client.functions.invoke("movie-shop-checkout", {
        body: { product_id: selectedProduct.id, customer_email: email, customer_whatsapp: whatsapp }
      });
      if (error) throw new Error(error.message || "Could not prepare the test checkout.");
      if (!data?.authorization_url || data.test_mode !== true) throw new Error(data?.error || "The test checkout did not return a valid secure payment link.");
      message.textContent = "Opening Paystack test checkout…";
      window.location.assign(data.authorization_url);
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : "The test checkout could not be started.";
      button.disabled = false;
      button.textContent = "Continue to secure test checkout · KSh 30";
    }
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
        product_id: selectedProduct.id, product_title: selectedProduct.title,
        product_type: selectedProduct.product_type === "season" ? "season" : "movie",
        user_id: auth.user?.id ?? null, customer_name: name, customer_email: email,
        customer_phone: phone, message: note || null, status: "new"
      });
      if (error) throw error;
      message.textContent = "Your enquiry has been received. Venus will contact you using the details you provided.";
      showNotice("Enquiry received. No payment has been taken.", "success");
      window.setTimeout(() => { if (enquiryDialog?.open) enquiryDialog.close(); }, 1400);
    } catch (error) {
      message.textContent = error?.message || "Your enquiry could not be sent. Please try again or contact Venus.";
      button.disabled = false;
      button.textContent = "Send enquiry";
    }
  }

  async function verifyReturnedTestPayment() {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    if (!reference || !/^VENUSM-[A-Za-z0-9-]{20,80}$/.test(reference)) return;
    showNotice("Checking your Movie Shop test payment with Paystack…");
    try {
      const { data, error } = await client.functions.invoke("movie-shop-verify", { body: { reference } });
      if (error) throw new Error(error.message || "Payment verification could not be completed.");
      if (data?.status === "paid" && data?.test_mode === true) {
        showNotice("Test payment confirmed for " + String(data.product_title || "your movie order") + ". This was a test transaction; no movie file or viewing link will be delivered.", "success");
      } else if (data?.status === "pending") {
        showNotice("Paystack has not confirmed the test payment yet. Refresh this page shortly to check again.", "warning");
      } else {
        showNotice("The test payment was not confirmed. No movie delivery has been started.", "error");
      }
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "Payment verification could not be completed. Contact Venus before retrying.", "error");
    } finally {
      params.delete("reference");
      params.delete("trxref");
      const cleanUrl = window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash;
      window.history.replaceState({}, "", cleanUrl);
    }
  }

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const buy = target?.closest("[data-buy-test-product]");
    if (buy) { startTestPurchase(buy.dataset.buyTestProduct); return; }
    const enquiry = target?.closest("[data-enquire-product]");
    if (enquiry) startEnquiry(enquiry.dataset.enquireProduct);
  });
  void loadCatalog().then(verifyReturnedTestPayment);
})();