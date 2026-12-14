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
    notice.hidden = false; notice.dataset.kind = kind; notice.textContent = message;
  };
  const publicPoster = (path) => path ? client.storage.from("movie-posters").getPublicUrl(path).data.publicUrl : "";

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
      (purchaseAllowed ? '<button class="movie-shop-button" type="button" data-buy-product="' + escapeHtml(product.id) + '">Test checkout</button>' : '<button class="movie-shop-button" type="button" disabled>Purchases unavailable</button>') +
      '</div>' + (!purchaseAllowed ? '<p class="movie-shop-meta">Purchases will open after distribution rights and secure content delivery are confirmed.</p>' : '<p class="movie-shop-meta">Test checkout only. No movie file or viewing access is delivered.</p>') +
      '</div></article>';
  }

  async function loadCatalog() {
    catalog.innerHTML = '<p class="movie-shop-loading">Loading the Movie Shop catalogue…</p>';
    const { data, error } = await client.from("movie_shop_products")
      .select("id,slug,title,product_type,release_year,synopsis,genres,runtime_minutes,age_rating,poster_path,trailer_url,price_kes,episode_count,is_test_only,rights_confirmed")
      .eq("is_published", true).order("created_at", { ascending: false });
    if (error) {
      catalog.innerHTML = '<p class="movie-shop-empty">The catalogue could not load. Please refresh the page in a moment.</p>';
      showNotice("Movie Shop is waiting for its catalogue database migration.", "error");
      return;
    }
    count.textContent = (data || []).length + " listing(s)";
    catalog.innerHTML = data?.length ? data.map(renderProduct).join("") : '<p class="movie-shop-empty">No titles are listed yet. Please check back soon.</p>';
  }

  async function startCheckout(button) {
    const productId = button.dataset.buyProduct;
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    const session = sessionData?.session;
    if (sessionError || !session) {
      showNotice("Sign in to your Venus account before starting checkout. After signing in, return to Movie Shop.", "error");
      return;
    }
    button.disabled = true; button.textContent = "Preparing checkout…";
    try {
      const response = await fetch(config.url + "/functions/v1/movie-shop-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + session.access_token },
        body: JSON.stringify({ product_id: productId }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.authorization_url) {
        const messages = {
          paystack_test_mode_not_configured: "Paystack test mode is not configured. Add a dedicated PAYSTACK_TEST_SECRET_KEY in Supabase Edge Function secrets; the live payment key is not used for this test.",
          authentication_required: "Sign in to your Venus account before checkout.",
        };
        throw new Error(messages[payload.error] || payload.message || "Paystack could not start this checkout.");
      }
      window.location.assign(payload.authorization_url);
    } catch (error) {
      showNotice(error?.message || "Could not start checkout. Please try again.", "error");
      button.disabled = false; button.textContent = "Test checkout";
    }
  }

  async function verifyReturn() {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    if (!reference) return;
    showNotice("Checking your Paystack test payment…");
    const { data: sessionData } = await client.auth.getSession();
    const session = sessionData?.session;
    if (!session) {
      showNotice("Your Paystack return was received. Sign in to the same Venus account to verify the payment.", "error");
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
        showNotice("Paystack test payment verified: " + money(payload.amount_kes) + " for " + (payload.product_title || "your Movie Shop order") + ". No movie file or viewing access was delivered.", "success");
        const clean = new URL(window.location.href); clean.searchParams.delete("reference"); clean.searchParams.delete("trxref");
        window.history.replaceState({}, "", clean.pathname + clean.search + clean.hash);
      } else if (payload.status === "pending") {
        showNotice("Paystack has not confirmed the test payment yet. Refresh this page shortly to check again.");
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
