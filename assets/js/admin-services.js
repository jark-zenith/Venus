(() => {
  "use strict";
  if (!window.getVenusSupabaseClient || !Array.isArray(NAV)) return;

  const client = window.getVenusSupabaseClient();
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = (value) => "KES " + Math.round(Number(value) || 0).toLocaleString("en-KE");
  const human = (value) => String(value || "").replaceAll("-", " ").replaceAll("_", " ");
  const previousRenderer = window.VENUS_ADMIN_RENDER;
  const navPosition = NAV.findIndex((item) => item[0] === "quotes");
  NAV.splice(navPosition < 0 ? NAV.length - 1 : navPosition, 0,
    ["services", "🧩", "Service catalog"],
    ["quote-payments", "💳", "Quote payments"]
  );
  document.querySelector("#nv").innerHTML = NAV.map((item) =>
    '<button class="ni" data-n="' + escapeHtml(item[0]) + '"><span>' + item[1] + '</span><span class="lb">' + escapeHtml(item[2]) + '</span></button>'
  ).join("");

  window.VENUS_ADMIN_RENDER = (section, root) => {
    if (section === "services") {
      void renderServices(root);
      return true;
    }
    if (section === "quote-payments") {
      void renderQuotePayments(root);
      return true;
    }
    return previousRenderer ? previousRenderer(section, root) : false;
  };

  const searchInput = document.querySelector("#q");
  const previousSearch = searchInput?.oninput;
  if (searchInput) {
    searchInput.oninput = function (event) {
      if (sec === "services") void renderServices(document.querySelector("#v"));
      else if (sec === "quote-payments") void renderQuotePayments(document.querySelector("#v"));
      else if (previousSearch) previousSearch.call(this, event);
    };
  }

  function serviceForm(service = null) {
    const packages = Array.isArray(service?.packages) ? service.packages : [];
    const packageByName = (name) => packages.find((item) => String(item.name).toLowerCase() === name.toLowerCase()) || {};
    const fields = ["Core", "Growth", "Advanced"].map((name) => {
      const item = packageByName(name);
      const key = name.toLowerCase();
      return '<div class="admin-package-row"><b>' + name + '</b>'
        + '<label>Price (KES)<input name="price_' + key + '" type="number" min="0" step="1" value="' + escapeHtml(item.price_kes || "") + '" placeholder="0"></label>'
        + '<label>Description<input name="description_' + key + '" maxlength="180" value="' + escapeHtml(item.description || "") + '" placeholder="Package scope"></label></div>';
    }).join("");
    return '<section class="cd"><div class="ch"><div><h2>' + (service ? "Edit service" : "Add a service") + '</h2><p class="mu">Changes are saved to Supabase and update the public catalog.</p></div></div>'
      + '<form id="venus-service-form" class="admin-service-form">'
      + '<div class="admin-service-grid">'
      + '<label>Service key<input name="service_key" required pattern="[a-z0-9-]+" maxlength="60" value="' + escapeHtml(service?.service_key || "") + '" ' + (service ? "readonly" : "") + ' placeholder="e.g. website-maintenance"></label>'
      + '<label>Service title<input name="title" required maxlength="120" value="' + escapeHtml(service?.title || "") + '"></label>'
      + '<label>Category<input name="category" required maxlength="80" value="' + escapeHtml(service?.category || "") + '"></label>'
      + '<label>Icon<input name="icon" maxlength="12" value="' + escapeHtml(service?.icon || "💡") + '" aria-label="Service icon"></label>'
      + '<label>Billing period<select name="billing_period"><option value="one_time">One-time project</option><option value="monthly">Monthly service</option></select></label>'
      + '<label>Display order<input name="sort_order" type="number" min="0" step="1" value="' + escapeHtml(service?.sort_order ?? 0) + '"></label>'
      + '</div>'
      + '<label>Description<textarea name="description" rows="3" maxlength="800" required>' + escapeHtml(service?.description || "") + '</textarea></label>'
      + '<div class="admin-package-editor"><h3>Indicative package prices</h3>' + fields + '</div>'
      + '<label class="admin-service-active"><input name="is_active" type="checkbox" ' + (service?.is_active === false ? "" : "checked") + '> Show this service in the public catalog</label>'
      + '<div class="admin-actions"><button class="b p" type="submit">Save service</button><button class="b" type="button" id="venus-service-reset">Clear form</button></div>'
      + '<p class="mu" id="venus-service-message" role="status"></p></form></section>';
  }

  async function renderServices(root) {
    root.innerHTML = '<div class="ch"><div><h1>Service catalog</h1><p class="mu">Manage the public services and indicative package prices.</p></div><span class="sp"></span><button class="b" id="venus-service-refresh" type="button">Refresh</button></div><section class="cd"><p class="mu">Loading catalog…</p></section>';
    const { data, error } = await client.from("service_catalog").select("*").order("sort_order", { ascending: true });
    if (error) {
      root.innerHTML = '<div><h1>Service catalog</h1></div><section class="cd"><p>Could not load the service catalog: ' + escapeHtml(error.message) + '</p></section>';
      return;
    }
    const query = (document.querySelector("#q")?.value || "").trim().toLowerCase();
    const rows = (data || []).filter((service) => [service.title, service.service_key, service.category, service.description].join(" ").toLowerCase().includes(query));
    root.innerHTML = '<div class="ch"><div><h1>Service catalog</h1><p class="mu">' + rows.length + ' service(s) · Database-managed public offerings</p></div><span class="sp"></span><button class="b" id="venus-service-refresh" type="button">Refresh</button><button class="b p" id="venus-service-new" type="button">Add service</button></div>'
      + '<section class="admin-service-list">' + (rows.length ? rows.map((service) => {
        const prices = (service.packages || []).map((item) => escapeHtml(item.name) + ": " + escapeHtml(money(item.price_kes))).join(" · ");
        return '<article class="cd admin-service-item"><div class="ch"><div><h2>' + escapeHtml(service.icon) + ' ' + escapeHtml(service.title) + '</h2><p class="mu">' + escapeHtml(service.category) + ' · ' + escapeHtml(service.service_key) + '</p></div><span class="sp"></span><span class="career-status-pill">' + (service.is_active ? "Active" : "Hidden") + '</span></div><p>' + escapeHtml(service.description) + '</p><p class="mu">' + (prices || "Custom quote") + (service.billing_period === "monthly" ? " · Monthly" : "") + '</p><button class="b" type="button" data-edit-service="' + escapeHtml(service.id) + '">Edit service</button></article>';
      }).join("") : '<section class="cd"><p class="mu">No catalog items match this search.</p></section>') + '</section>'
      + '<div id="venus-service-editor">' + serviceForm() + '</div>';

    const form = root.querySelector("#venus-service-form");
    form.elements.billing_period.value = "one_time";
    root.querySelectorAll("[data-edit-service]").forEach((button) => button.addEventListener("click", () => {
      const service = (data || []).find((item) => item.id === button.dataset.editService);
      if (!service) return;
      root.querySelector("#venus-service-editor").innerHTML = serviceForm(service);
      root.querySelector("#venus-service-form").elements.billing_period.value = service.billing_period;
      root.querySelector("#venus-service-editor").scrollIntoView({ behavior: "smooth", block: "start" });
      bindServiceForm(root);
    }));
    root.querySelector("#venus-service-new").addEventListener("click", () => {
      root.querySelector("#venus-service-editor").innerHTML = serviceForm();
      root.querySelector("#venus-service-editor").scrollIntoView({ behavior: "smooth", block: "start" });
      bindServiceForm(root);
    });
    root.querySelector("#venus-service-refresh").addEventListener("click", () => void renderServices(root));
    bindServiceForm(root);
  }

  function bindServiceForm(root) {
    const form = root.querySelector("#venus-service-form");
    if (!form) return;
    root.querySelector("#venus-service-reset")?.addEventListener("click", () => {
      root.querySelector("#venus-service-editor").innerHTML = serviceForm();
      root.querySelector("#venus-service-form").elements.billing_period.value = "one_time";
      bindServiceForm(root);
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = root.querySelector("#venus-service-message");
      const button = form.querySelector('button[type="submit"]');
      const value = (name) => String(form.elements[name]?.value ?? "").trim();
      const packages = ["core", "growth", "advanced"].map((key) => ({
        name: key[0].toUpperCase() + key.slice(1),
        price_kes: Number(value("price_" + key)),
        description: value("description_" + key)
      })).filter((item) => Number.isSafeInteger(item.price_kes) && item.price_kes > 0);
      const payload = {
        service_key: value("service_key"),
        title: value("title"),
        description: value("description"),
        category: value("category"),
        icon: value("icon") || "💡",
        billing_period: value("billing_period"),
        packages,
        sort_order: Number(value("sort_order")) || 0,
        is_active: form.elements.is_active.checked
      };
      if (!/^[a-z0-9-]{2,60}$/.test(payload.service_key) || payload.service_key === "other") {
        message.textContent = "Use a lowercase service key with letters, numbers and hyphens. The key 'other' is reserved for custom quote requests.";
        return;
      }
      button.disabled = true;
      message.textContent = "Saving…";
      const { error } = await client.from("service_catalog").upsert(payload, { onConflict: "service_key" });
      button.disabled = false;
      if (error) {
        message.textContent = "Could not save service: " + error.message;
        return;
      }
      if (typeof toast === "function") toast("Service catalog updated.");
      await renderServices(root);
    });
  }

  async function getFxRate() {
    const endpoints = [
      "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json",
      "https://latest.currency-api.pages.dev/v1/currencies/usd.min.json"
    ];
    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint, { cache: "no-store" });
        if (!response.ok) continue;
        const data = await response.json();
        if (Number(data?.usd?.kes) > 0) return { rate: Number(data.usd.kes), date: String(data.date || new Date().toISOString().slice(0, 10)) };
      } catch { /* Try fallback. */ }
    }
    return null;
  }

  const stageLabels = {
    deposit: "40% deposit before work begins",
    completion: "40% when the project is completed",
    handover: "20% after the client receives the service"
  };
  const stageOrder = ["deposit", "completion", "handover"];

  async function renderQuotePayments(root) {
    root.innerHTML = '<div class="ch"><div><h1>Quote payments</h1><p class="mu">Create accepted quotes and manage the 40 / 40 / 20 payment milestones.</p></div><span class="sp"></span><button class="b" id="venus-payments-refresh" type="button">Refresh</button></div><section class="cd"><p class="mu">Loading accepted quotes…</p></section>';
    const [{ data: requests, error: requestError }, { data: quotes, error: quoteError }] = await Promise.all([
      client.from("quote_requests").select("id,name,email,service,status,created_at").eq("status", "won").order("created_at", { ascending: false }).limit(300),
      client.from("service_quotes").select("id,quote_request_id,total_kes,total_usd,fx_rate,fx_date,status,service_quote_installments(id,stage,percentage,amount_kes,status,token_expires_at,authorization_url,paystack_reference,paid_at,service_quote_payment_attempts(id,reference,status,amount_kes,channel,receipt_number,gateway_response,paid_at,created_at))").order("created_at", { ascending: false }).limit(500)
    ]);
    if (requestError || quoteError) {
      root.innerHTML = '<div><h1>Quote payments</h1></div><section class="cd"><p>Could not load quote payment records: ' + escapeHtml(requestError?.message || quoteError?.message) + '</p></section>';
      return;
    }

    const query = (document.querySelector("#q")?.value || "").trim().toLowerCase();
    const quoteByRequest = new Map((quotes || []).map((quote) => [quote.quote_request_id, quote]));
    const filtered = (requests || []).filter((request) => [request.name, request.email, request.service].join(" ").toLowerCase().includes(query));
    const cards = filtered.map((request) => {
      const quote = quoteByRequest.get(request.id);
      if (!quote) {
        return '<article class="cd admin-accepted-quote"><div class="ch"><div><h2>' + escapeHtml(request.name) + '</h2><p class="mu">' + escapeHtml(request.email) + ' · ' + escapeHtml(human(request.service)) + '</p></div><span class="sp"></span><span class="career-status-pill">Accepted</span></div><form class="admin-create-quote" data-create-quote="' + escapeHtml(request.id) + '"><label>Agreed quote total (KES)<input name="total_kes" type="number" min="15" step="1" required placeholder="e.g. 120000"></label><button class="b p" type="submit">Create 40 / 40 / 20 schedule</button><p class="mu" role="status"></p></form></article>';
      }

      const installments = [...(quote.service_quote_installments || [])]
        .sort((a, b) => stageOrder.indexOf(a.stage) - stageOrder.indexOf(b.stage));
      const rows = installments.map((item, index) => {
        const previous = installments[index - 1];
        const canUnlock = item.status === "locked" && previous?.status === "paid";
        const canLink = ["due", "failed", "link_issued", "pending"].includes(item.status);
        const canResolveReview = item.status === "review_required";
        const linkExpired = item.status === "link_issued" && (!item.token_expires_at || new Date(item.token_expires_at).getTime() <= Date.now());
        const attempts = [...(item.service_quote_payment_attempts || [])]
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        const attemptDetails = attempts.length
          ? '<small class="mu">Latest attempt: ' + escapeHtml(attempts[0].reference) + ' · ' + escapeHtml(human(attempts[0].status))
            + (attempts[0].channel ? ' · ' + escapeHtml(attempts[0].channel) : '')
            + (attempts[0].receipt_number ? ' · Receipt ' + escapeHtml(attempts[0].receipt_number) : '')
            + (attempts[0].gateway_response ? ' · ' + escapeHtml(attempts[0].gateway_response) : '') + '</small>'
          : '';
        return '<div class="admin-installment-row"><div><b>' + escapeHtml(stageLabels[item.stage] || human(item.stage)) + '</b><p class="mu">' + escapeHtml(money(item.amount_kes)) + ' · ' + escapeHtml(item.percentage) + '% · ' + escapeHtml(human(item.status)) + '</p>'
          + (item.paid_at ? '<small class="mu">Paid ' + escapeHtml(new Date(item.paid_at).toLocaleString()) + '</small>' : '')
          + attemptDetails + '</div><div class="admin-actions">'
          + (canUnlock ? '<button class="b" type="button" data-unlock-installment="' + escapeHtml(item.id) + '" data-quote-id="' + escapeHtml(quote.id) + '" data-stage="' + escapeHtml(item.stage) + '">Unlock milestone</button>' : '')
          + (canResolveReview ? '<button class="b" type="button" data-resolve-payment-review="' + escapeHtml(item.id) + '">Resolve review / allow retry</button>' : '')
          + (canLink ? '<button class="b p" type="button" data-create-payment-link="' + escapeHtml(item.id) + '">' + (item.status === "pending" ? "Check / renew checkout" : (linkExpired ? "Renew payment link" : "Generate payment link")) + '</button>' : '')
          + (item.authorization_url && item.status === "pending" ? '<a class="b" href="' + escapeHtml(item.authorization_url) + '" target="_blank" rel="noopener">Open Paystack checkout</a>' : '')
          + '</div><div class="admin-payment-link" data-payment-link-output="' + escapeHtml(item.id) + '" hidden></div></div>';
      }).join("");

      const usdSnapshot = quote.total_usd != null && quote.fx_rate != null && quote.fx_date
        ? 'Approx. $' + escapeHtml(Number(quote.total_usd).toLocaleString("en-US", { maximumFractionDigits: 2 })) + ' · FX ' + escapeHtml(quote.fx_rate) + ' on ' + escapeHtml(quote.fx_date)
        : 'USD equivalent unavailable; KES remains the quote and checkout currency';
      return '<article class="cd admin-accepted-quote"><div class="ch"><div><h2>' + escapeHtml(request.name) + '</h2><p class="mu">' + escapeHtml(request.email) + ' · ' + escapeHtml(human(request.service)) + '</p></div><span class="sp"></span><span class="career-status-pill">' + escapeHtml(human(quote.status)) + '</span></div>'
        + '<div class="admin-quote-total"><b>' + escapeHtml(money(quote.total_kes)) + '</b><span class="mu">' + usdSnapshot + '</span></div>'
        + '<div class="admin-installments">' + rows + '</div></article>';
    }).join("");
    root.innerHTML = '<div class="ch"><div><h1>Quote payments</h1><p class="mu">' + filtered.length + ' accepted quote request(s) · 40% deposit, 40% completion, 20% handover</p></div><span class="sp"></span><button class="b" id="venus-payments-refresh" type="button">Refresh</button></div>'
      + (cards || '<section class="cd"><p class="mu">No accepted quote requests match this search. Mark a quote request as won in Quote requests after the client accepts the written quote.</p></section>');
    root.querySelector("#venus-payments-refresh").addEventListener("click", () => void renderQuotePayments(root));

    root.querySelectorAll("[data-create-quote]").forEach((form) => form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const message = form.querySelector('[role="status"]');
      const totalKes = Number(form.elements.total_kes.value);
      if (!Number.isSafeInteger(totalKes) || totalKes < 15) {
        message.textContent = "Enter a total of at least KES 15 so every milestone meets Paystack's KES 3 minimum.";
        return;
      }
      button.disabled = true;
      message.textContent = "Preparing the KES quote…";
      try {
        const fx = await getFxRate();
        const { data: userData, error: userError } = await client.auth.getUser();
        if (userError || !userData.user) throw userError || new Error("Your admin session has expired.");
        const { error } = await client.from("service_quotes").insert({
          quote_request_id: form.dataset.createQuote,
          total_kes: totalKes,
          total_usd: fx ? Number((totalKes / fx.rate).toFixed(2)) : null,
          fx_rate: fx?.rate ?? null,
          fx_date: fx?.date ?? null,
          currency: "KES",
          status: "awaiting_deposit",
          created_by: userData.user.id
        });
        if (error) throw error;
        if (typeof toast === "function") toast("Quote payment schedule created.");
        await renderQuotePayments(root);
      } catch (error) {
        message.textContent = error.message || "Could not create the payment schedule.";
        button.disabled = false;
      }
    }));

    root.querySelectorAll("[data-unlock-installment]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      const { error } = await client.from("service_quote_installments")
        .update({ status: "due" }).eq("id", button.dataset.unlockInstallment).eq("status", "locked");
      if (error) {
        if (typeof toast === "function") toast("Could not unlock milestone: " + error.message);
        button.disabled = false;
        return;
      }
      const nextQuoteStatus = button.dataset.stage === "completion" ? "completed" : "handed_over";
      await client.from("service_quotes").update({ status: nextQuoteStatus }).eq("id", button.dataset.quoteId);
      if (typeof toast === "function") toast("Milestone is now due.");
      await renderQuotePayments(root);
    }));

    root.querySelectorAll("[data-resolve-payment-review]").forEach((button) => button.addEventListener("click", async () => {
      const confirmed = window.confirm("Before allowing another payment attempt, verify in Paystack that the previous transaction did not settle or has been reconciled. Continue?");
      if (!confirmed) return;
      button.disabled = true;
      const { error } = await client.from("service_quote_installments").update({
        status: "failed", token_hash: null, token_expires_at: null,
        paystack_reference: null, authorization_url: null
      }).eq("id", button.dataset.resolvePaymentReview).eq("status", "review_required");
      if (error) {
        if (typeof toast === "function") toast("Could not resolve payment review: " + error.message);
        button.disabled = false;
        return;
      }
      if (typeof toast === "function") toast("Review resolved. You can issue a new payment link.");
      await renderQuotePayments(root);
    }));

    root.querySelectorAll("[data-create-payment-link]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const { data, error } = await client.functions.invoke("service-quote-create-link", {
          body: { installment_id: button.dataset.createPaymentLink }
        });
        if (error) throw error;
        if (data?.status === "paid") {
          if (typeof toast === "function") toast("Paystack payment verified and recorded.");
          await renderQuotePayments(root);
          return;
        }
        if (data?.status === "pending" || data?.status === "review_required") {
          if (typeof toast === "function") toast(data.message || "The payment needs attention.");
          button.disabled = false;
          return;
        }
        if (!data?.checkout_url) throw new Error(data?.error || "Could not create the payment link.");
        const output = root.querySelector('[data-payment-link-output="' + button.dataset.createPaymentLink + '"]');
        output.hidden = false;
        output.innerHTML = '<label>Share this secure payment link<input type="url" readonly value="' + escapeHtml(data.checkout_url) + '"></label><button class="b" type="button" data-copy-payment-link>Copy link</button><small class="mu">Expires ' + escapeHtml(new Date(data.expires_at).toLocaleString()) + '. Generating a new link invalidates this one.</small>';
        output.querySelector("[data-copy-payment-link]").addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(data.checkout_url);
            if (typeof toast === "function") toast("Payment link copied.");
          } catch {
            output.querySelector("input").focus();
            output.querySelector("input").select();
            if (typeof toast === "function") toast("Select and copy the payment link.");
          }
        });
        button.textContent = "Link generated";
      } catch (error) {
        if (typeof toast === "function") toast(error.message || "Could not generate payment link.");
        button.disabled = false;
      }
    }));
  }
})();
 + escapeHtml(Number(quote.total_usd).toLocaleString("en-US", { maximumFractionDigits: 2 })) + ' · FX ' + escapeHtml(quote.fx_rate) + ' on ' + escapeHtml(quote.fx_date) : 'USD equivalent unavailable; KES remains the quote and checkout currency') + '</span></div><div class="admin-installments">' + rows + '</div></article>';
    }).join("");

    root.innerHTML = '<div class="ch"><div><h1>Quote payments</h1><p class="mu">' + filtered.length + ' accepted quote request(s) · 40% deposit, 40% completion, 20% handover</p></div><span class="sp"></span><button class="b" id="venus-payments-refresh" type="button">Refresh</button></div>'
      + (cards || '<section class="cd"><p class="mu">No accepted quote requests match this search. Mark a quote request as won in Quote requests after the client accepts the written quote.</p></section>');
    root.querySelector("#venus-payments-refresh").addEventListener("click", () => void renderQuotePayments(root));

    root.querySelectorAll("[data-create-quote]").forEach((form) => form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const message = form.querySelector('[role="status"]');
      const totalKes = Number(form.elements.total_kes.value);
      if (!Number.isSafeInteger(totalKes) || totalKes < 15) {
        message.textContent = "Enter a total of at least KES 15 so every milestone meets Paystack's KES 3 minimum.";
        return;
      }
      button.disabled = true;
      message.textContent = "Preparing the KES quote…";
      try {
        const fx = await getFxRate();
        const { data: userData, error: userError } = await client.auth.getUser();
        if (userError || !userData.user) throw userError || new Error("Your admin session has expired.");
        const { error } = await client.from("service_quotes").insert({
          quote_request_id: form.dataset.createQuote,
          total_kes: totalKes,
          total_usd: fx ? Number((totalKes / fx.rate).toFixed(2)) : null,
          fx_rate: fx?.rate ?? null,
          fx_date: fx?.date ?? null,
          currency: "KES",
          status: "awaiting_deposit",
          created_by: userData.user.id
        });
        if (error) throw error;
        if (typeof toast === "function") toast("Quote payment schedule created.");
        await renderQuotePayments(root);
      } catch (error) {
        message.textContent = error.message || "Could not create the payment schedule.";
        button.disabled = false;
      }
    }));

    root.querySelectorAll("[data-unlock-installment]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      const { error } = await client.from("service_quote_installments")
        .update({ status: "due" }).eq("id", button.dataset.unlockInstallment).eq("status", "locked");
      if (error) {
        if (typeof toast === "function") toast("Could not unlock milestone: " + error.message);
        button.disabled = false;
        return;
      }
      const nextQuoteStatus = button.dataset.stage === "completion" ? "completed" : "handed_over";
      await client.from("service_quotes").update({ status: nextQuoteStatus }).eq("id", button.dataset.quoteId);
      if (typeof toast === "function") toast("Milestone is now due.");
      await renderQuotePayments(root);
    }));

    root.querySelectorAll("[data-create-payment-link]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const { data, error } = await client.functions.invoke("service-quote-create-link", {
          body: { installment_id: button.dataset.createPaymentLink }
        });
        if (error) throw error;
        if (data?.status === "paid") {
          if (typeof toast === "function") toast("Paystack payment verified and recorded.");
          await renderQuotePayments(root);
          return;
        }
        if (data?.status === "pending" || data?.status === "review_required") {
          if (typeof toast === "function") toast(data.message || "The payment needs attention.");
          button.disabled = false;
          return;
        }
        if (!data?.checkout_url) throw new Error(data?.error || "Could not create the payment link.");
        const output = root.querySelector('[data-payment-link-output="' + button.dataset.createPaymentLink + '"]');
        output.hidden = false;
        output.innerHTML = '<label>Share this secure payment link<input type="url" readonly value="' + escapeHtml(data.checkout_url) + '"></label><button class="b" type="button" data-copy-payment-link>Copy link</button><small class="mu">Expires ' + escapeHtml(new Date(data.expires_at).toLocaleString()) + '. Generating a new link invalidates this one.</small>';
        output.querySelector("[data-copy-payment-link]").addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(data.checkout_url);
            if (typeof toast === "function") toast("Payment link copied.");
          } catch {
            output.querySelector("input").focus();
            output.querySelector("input").select();
            if (typeof toast === "function") toast("Select and copy the payment link.");
          }
        });
        button.textContent = "Link generated";
      } catch (error) {
        if (typeof toast === "function") toast(error.message || "Could not generate payment link.");
        button.disabled = false;
      }
    }));
  }
})();
