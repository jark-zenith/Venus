(() => {
  "use strict";
  const grid = document.querySelector(".catalog-grid");
  if (!grid || !window.getVenusSupabaseClient) return;

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const kes = (value) => "KES " + Math.round(Number(value) || 0).toLocaleString("en-KE");
  const usd = (value) => new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", maximumFractionDigits: 0
  }).format(Number(value) || 0);

  async function getFxRate() {
    const cacheKey = "venus-usd-kes-rate-v1";
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached?.rate > 0 && Date.now() - cached.savedAt < 24 * 60 * 60 * 1000) return cached;
    } catch { /* Ignore invalid local cache. */ }

    const endpoints = [
      "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json",
      "https://latest.currency-api.pages.dev/v1/currencies/usd.min.json"
    ];
    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint, { cache: "no-store" });
        if (!response.ok) continue;
        const data = await response.json();
        const rate = Number(data?.usd?.kes);
        if (rate > 0) {
          const result = { rate, date: String(data.date || new Date().toISOString().slice(0, 10)), savedAt: Date.now() };
          try { localStorage.setItem(cacheKey, JSON.stringify(result)); } catch { /* Storage is optional. */ }
          return result;
        }
      } catch { /* Try the fallback endpoint. */ }
    }
    return null;
  }

  function renderCard(service, fx) {
    const packages = Array.isArray(service.packages) ? service.packages : [];
    const priceRows = packages.length
      ? packages.map((item) => {
          const price = Number(item.price_kes) || 0;
          const label = escapeHtml(item.name || "Package") + (service.billing_period === "monthly" ? " / month" : "");
          const priceMarkup = fx
            ? '<strong>' + escapeHtml(usd(price / fx.rate)) + '</strong><small class="catalog-kes-equivalent">' + escapeHtml(kes(price)) + '</small>'
            : '<strong>' + escapeHtml(kes(price)) + '</strong>';
          return '<div><span>' + label + '</span>' + priceMarkup
            + '<small class="catalog-package-description">' + escapeHtml(item.description || "") + '</small></div>';
        }).join("")
      : '<div class="catalog-custom-price"><span>Pricing</span><strong>Custom quote</strong><small>Confirmed after reviewing your project requirements.</small></div>';

    return '<article class="catalog-card">'
      + '<div class="catalog-card-top"><span class="catalog-icon" aria-hidden="true">' + escapeHtml(service.icon || "💡") + '</span><span class="catalog-type">' + escapeHtml(service.category || "Digital service") + '</span></div>'
      + '<h3>' + escapeHtml(service.title) + '</h3>'
      + '<p>' + escapeHtml(service.description) + '</p>'
      + '<div class="catalog-prices' + (service.billing_period === "monthly" ? ' catalog-monthly' : '') + '">' + priceRows + '</div>'
      + '<a class="catalog-cta" href="digital-solutions.html?service=' + encodeURIComponent(service.service_key) + '#quote">Request a quote <span aria-hidden="true">↗</span></a>'
      + '</article>';
  }

  async function load() {
    try {
      const client = window.getVenusSupabaseClient();
      const [{ data, error }, fx] = await Promise.all([
        client.from("service_catalog").select("service_key,title,description,category,icon,billing_period,packages,sort_order")
          .eq("is_active", true).order("sort_order", { ascending: true }),
        getFxRate()
      ]);
      // Keep the static markup as a fallback only when the catalog request fails.
      // An empty successful result means every service is inactive, so stale cards must go.
      if (error || !Array.isArray(data)) return;
      if (!data.length) {
        grid.innerHTML = '<p class="catalog-empty" role="status">No services are currently available. Please contact Venus to discuss a custom enquiry.</p>';
        return;
      }

      grid.innerHTML = data.map((service) => renderCard(service, fx)).join("");
      const note = document.querySelector(".catalog-price-note p");
      if (note) {
        note.textContent = fx
          ? "Core, Growth and Advanced are indicative scope levels. USD amounts are estimates converted from the KES catalog using the published rate dated " + fx.date + ". Your written quote confirms the deliverables, timeline and final KES price."
          : "Core, Growth and Advanced are indicative scope levels. Prices are shown in KES because a live exchange rate is not currently available. Your written quote confirms the deliverables, timeline and final price.";
      }
      const intro = document.querySelector(".catalog-intro > div > p:last-child");
      if (intro && fx) intro.textContent = "Starting prices are maintained in KES, with indicative USD equivalents shown using the latest published exchange rate.";
    } catch (error) {
      console.warn("Venus service catalog could not be refreshed; keeping the static catalog fallback.", error);
    }
  }

  void load();
})();
