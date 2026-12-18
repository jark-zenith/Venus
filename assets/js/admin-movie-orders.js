(() => {
  "use strict";
  if (!window.getVenusSupabaseClient || !Array.isArray(NAV)) return;
  const client = window.getVenusSupabaseClient();
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = (value) => "KSh " + Number(value || 0).toLocaleString("en-KE");
  const localTime = (value) => value ? new Intl.DateTimeFormat("en-KE", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi"
  }).format(new Date(value)) + " EAT" : "—";
  const statusLabel = (value) => ({
    blocked_pending_rights: "Blocked — permits pending",
    awaiting_delivery: "Awaiting email delivery",
    sent: "Sent by email",
    cancelled: "Cancelled"
  }[value] || value || "Not queued");
  const navItem = ["movie-orders", "📬", "Movie Orders"];
  if (!NAV.some((item) => item[0] === navItem[0])) NAV.splice(Math.max(0, NAV.findIndex((item) => item[0] === "movie-shop")), 0, navItem);
  document.querySelector("#nv").innerHTML = NAV.map((item) =>
    '<button class="ni" data-n="' + escapeHtml(item[0]) + '"><span>' + item[1] + '</span><span class="lb">' + escapeHtml(item[2]) + '</span></button>'
  ).join("");

  const previousRenderer = window.VENUS_ADMIN_RENDER;
  window.VENUS_ADMIN_RENDER = (section, root) => {
    if (section === "movie-orders") { void renderOrders(root); return true; }
    return previousRenderer ? previousRenderer(section, root) : false;
  };
  const search = document.querySelector("#q");
  const previousSearch = search?.oninput;
  if (search) search.oninput = function (event) {
    if (sec === "movie-orders") {
      q = String(this.value || "");
      void renderOrders(document.querySelector("#v"));
    } else if (previousSearch) previousSearch.call(this, event);
  };

  async function renderOrders(root) {
    root.innerHTML = '<div class="ch"><div><h1>Movie Orders</h1><p class="mu">Customer requests, payment state and 24-hour email-delivery tracking.</p></div><span class="sp"></span><button class="b" id="venus-movie-orders-refresh" type="button">Refresh</button></div><section class="cd"><p class="mu">Loading movie orders…</p></section>';
    const { data, error } = await client.from("movie_shop_orders")
      .select("id,customer_email,customer_whatsapp,product_title,amount_kes,status,test_mode,payment_reference,created_at,paid_at,fulfillment_status,delivery_due_at,delivered_at,product:movie_shop_products(title,rights_confirmed,is_test_only)")
      .order("created_at", { ascending: false }).limit(500);
    if (error) {
      root.innerHTML = '<div><h1>Movie Orders</h1></div><section class="cd"><p>Could not load Movie Shop orders: ' + escapeHtml(error.message) + '</p><p class="mu">Check the Movie Shop fulfilment migration and administrator access.</p></section>';
      return;
    }
    const query = String(q || "").trim().toLowerCase();
    const rows = (data || []).filter((order) => [
      order.customer_email, order.customer_whatsapp, order.product_title, order.payment_reference, order.status, order.fulfillment_status
    ].join(" ").toLowerCase().includes(query));
    const paid = rows.filter((order) => order.status === "paid").length;
    const waiting = rows.filter((order) => order.status === "paid" && order.fulfillment_status === "awaiting_delivery").length;
    const cards = rows.map((order) => {
      const product = Array.isArray(order.product) ? order.product[0] : order.product;
      const canQueue = order.status === "paid" && !order.test_mode && product?.rights_confirmed === true &&
        product?.is_test_only !== true && order.fulfillment_status !== "sent" && order.fulfillment_status !== "awaiting_delivery";
      const canMarkSent = order.status === "paid" && !order.test_mode && product?.rights_confirmed === true &&
        order.fulfillment_status === "awaiting_delivery";
      const canCompose = order.status === "paid" && !order.test_mode && product?.rights_confirmed === true &&
        product?.is_test_only !== true;
      const due = order.delivery_due_at ? new Date(order.delivery_due_at) : new Date(new Date(order.created_at).getTime() + 86400000);
      const overdue = order.fulfillment_status !== "sent" && Date.now() > due.getTime();
      const subject = "Your Venus Movie Shop order: " + order.product_title;
      const nl = String.fromCharCode(10);
      const body = ["Hello,", "", "Your Venus Movie Shop order for " + order.product_title + " is ready.", "",
        "[Insert the authorized delivery link or attachment here.]", "", "Thank you,", "Venus"].join(nl);
      const mailto = "mailto:" + encodeURIComponent(order.customer_email) + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
      return '<article class="cd movie-order-card"><div class="ch"><div><h2>' + escapeHtml(order.product_title) + '</h2><p class="mu">' +
        escapeHtml(money(order.amount_kes)) + ' · ' + escapeHtml(order.customer_email) + '</p><p class="mu">WhatsApp: ' + escapeHtml(order.customer_whatsapp || 'Not provided on legacy order') + '</p></div><span class="career-status-pill">' +
        escapeHtml(order.status === "paid" ? statusLabel(order.fulfillment_status) : ({ pending: "Payment pending", failed: "Payment failed", review_required: "Payment review required", cancelled: "Cancelled" }[order.status] || statusLabel(order.fulfillment_status))) + '</span></div><div class="movie-order-grid">' +
        '<div><small>Request submitted</small><b>' + escapeHtml(localTime(order.created_at)) + '</b></div>' +
        '<div><small>24-hour deadline</small><b class="' + (overdue ? 'movie-order-overdue' : '') + '">' + escapeHtml(localTime(due.toISOString())) + (overdue ? ' · Overdue' : '') + '</b></div>' +
        '<div><small>Payment</small><b>' + escapeHtml(order.status) + (order.test_mode ? ' · Test mode' : '') + '</b></div>' +
        '<div><small>Paid at</small><b>' + escapeHtml(localTime(order.paid_at)) + '</b></div></div>' +
        '<p class="mu">Reference: <code>' + escapeHtml(order.payment_reference || order.id) + '</code></p>' +
        (order.test_mode ? '<p class="movie-order-warning">Test payment only — no delivery can be fulfilled from this order.</p>' :
          (!product?.rights_confirmed ? '<p class="movie-order-warning">Fulfilment is blocked until distribution permits are confirmed for this title.</p>' :
            '<p class="mu">Send the authorized movie delivery by email, then record completion below.</p>')) +
        '<div class="admin-actions">' + (canCompose ? '<a class="b" href="' + escapeHtml(mailto) + '">Compose delivery email</a>' : '') +
        (canQueue ? '<button class="b p" type="button" data-queue-order="' + escapeHtml(order.id) + '">Queue for delivery</button>' : '') +
        (canMarkSent ? '<button class="b p" type="button" data-sent-order="' + escapeHtml(order.id) + '">Record as sent</button>' : '') +
        (order.fulfillment_status === "sent" ? '<span class="mu">Sent ' + escapeHtml(localTime(order.delivered_at)) + '</span>' : '') +
        '</div></article>';
    }).join("");
    root.innerHTML = '<div class="ch"><div><h1>Movie Orders</h1><p class="mu">Customer requests, payment state and 24-hour email-delivery tracking.</p></div><span class="sp"></span><button class="b" id="venus-movie-orders-refresh" type="button">Refresh</button></div>' +
      '<section class="movie-orders-summary"><article class="cd"><small>Total requests</small><b>' + rows.length + '</b></article><article class="cd"><small>Paid orders</small><b>' + paid + '</b></article><article class="cd"><small>Awaiting delivery</small><b>' + waiting + '</b></article></section>' +
      '<section class="movie-orders-list">' + (cards || '<div class="cd"><p class="mu">No movie orders found.</p></div>') + '</section>';
    root.querySelector("#venus-movie-orders-refresh").addEventListener("click", () => void renderOrders(root));
    root.querySelectorAll("[data-queue-order]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      // Fulfilment changes go through an administrator-only RPC that re-checks
      // payment, test mode and distribution rights on the server.
      const { error: updateError } = await client.rpc("admin_set_movie_order_fulfilment", {
        p_order_id: button.dataset.queueOrder,
        p_status: "awaiting_delivery"
      });
      if (updateError) { toast("Could not queue this order: " + updateError.message); button.disabled = false; return; }
      toast("Order added to the delivery queue.");
      await renderOrders(root);
    }));
    root.querySelectorAll("[data-sent-order]").forEach((button) => button.addEventListener("click", async () => {
      if (!window.confirm("Only continue after you have actually sent the authorized movie or delivery link to the customer's email. Record this order as sent?")) return;
      button.disabled = true;
      const { error: updateError } = await client.rpc("admin_set_movie_order_fulfilment", {
        p_order_id: button.dataset.sentOrder,
        p_status: "sent"
      });
      if (updateError) { toast("Could not record delivery: " + updateError.message); button.disabled = false; return; }
      toast("Email delivery recorded.");
      await renderOrders(root);
    }));
  }
})();