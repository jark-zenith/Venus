(() => {
  "use strict";
  if (!window.getVenusSupabaseClient || !Array.isArray(NAV)) return;
  const client = window.getVenusSupabaseClient();
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = (value) => "KES " + Math.round(Number(value) || 0).toLocaleString("en-KE");
  const previousRenderer = window.VENUS_ADMIN_RENDER;
  const navPosition = NAV.findIndex((item) => item[0] === "quotes");
  NAV.splice(navPosition < 0 ? NAV.length - 1 : navPosition, 0,
    ["shop-products", "🛍️", "Shop products"],
    ["product-enquiries", "📦", "Product enquiries"],
    ["movie-enquiries", "🎬", "Movie enquiries"]
  );
  document.querySelector("#nv").innerHTML = NAV.map((item) =>
    '<button class="ni" data-n="' + escapeHtml(item[0]) + '"><span>' + item[1] + '</span><span class="lb">' + escapeHtml(item[2]) + '</span></button>'
  ).join("");

  window.VENUS_ADMIN_RENDER = (section, root) => {
    if (section === "shop-products") { void renderProducts(root); return true; }
    if (section === "product-enquiries") { void renderEnquiries(root, "shop_product_enquiries", "Product enquiries"); return true; }
    if (section === "movie-enquiries") { void renderEnquiries(root, "movie_shop_enquiries", "Movie enquiries"); return true; }
    return previousRenderer ? previousRenderer(section, root) : false;
  };

  const searchInput = document.querySelector("#q");
  const previousSearch = searchInput?.oninput;
  if (searchInput) {
    searchInput.oninput = function (event) {
      if (sec === "shop-products") void renderProducts(document.querySelector("#v"));
      else if (sec === "product-enquiries") void renderEnquiries(document.querySelector("#v"), "shop_product_enquiries", "Product enquiries");
      else if (sec === "movie-enquiries") void renderEnquiries(document.querySelector("#v"), "movie_shop_enquiries", "Movie enquiries");
      else if (previousSearch) previousSearch.call(this, event);
    };
  }

  const sourceFields = (sources) => Array.from({ length: 3 }, (_, index) => {
    const item = sources[index] || {};
    const n = index + 1;
    return '<div class="shop-price-source"><h4>Retail source ' + n + '</h4>' +
      '<label>Retailer<input name="retailer_' + n + '" maxlength="100" value="' + escapeHtml(item.retailer_name || "") + '" placeholder="Retailer name"></label>' +
      '<label>Price (KES)<input name="price_' + n + '" type="number" min="1" step="1" value="' + escapeHtml(item.price_kes || "") + '" placeholder="0"></label>' +
      '<label>Product listing URL<input name="url_' + n + '" type="url" value="' + escapeHtml(item.source_url || "") + '" placeholder="https://..."></label></div>';
  }).join("");

  function productForm(product, sources) {
    const p = product || {};
    return '<section class="cd shop-admin-editor"><div class="ch"><div><h2>' + (product ? "Edit product" : "Add a product") + '</h2><p class="mu">Published products appear in the Shop immediately. Price is generated only after three comparable Kenyan retailer listings are entered.</p></div></div>' +
      '<form id="venus-shop-product-form" class="shop-admin-form">' +
      '<div class="shop-admin-form-grid">' +
      '<label>URL slug<input name="slug" required maxlength="100" pattern="[a-z0-9-]+" value="' + escapeHtml(p.slug || "") + '" ' + (product ? "readonly" : "") + ' placeholder="e.g. samsung-galaxy-a16"></label>' +
      '<label>Product title<input name="title" required maxlength="160" value="' + escapeHtml(p.title || "") + '"></label>' +
      '<label>Category<input name="category" required maxlength="80" value="' + escapeHtml(p.category || "") + '" placeholder="Phones, Laptops, Networking..."></label>' +
      '<label>Brand<input name="brand" maxlength="80" value="' + escapeHtml(p.brand || "") + '"></label>' +
      '<label>Model<input name="model" maxlength="120" value="' + escapeHtml(p.model || "") + '"></label>' +
      '<label>Condition<select name="condition"><option value="confirm" ' + (!p.condition || p.condition === "confirm" ? "selected" : "") + '>Confirm with supplier</option><option value="new" ' + (p.condition === "new" ? "selected" : "") + '>New</option><option value="refurbished" ' + (p.condition === "refurbished" ? "selected" : "") + '>Refurbished</option><option value="used" ' + (p.condition === "used" ? "selected" : "") + '>Used</option></select></label>' +
      '<label>Product image URL<input name="image_url" type="url" value="' + escapeHtml(p.image_url || "") + '" placeholder="https://..."></label>' +
      '<label>Display order<input name="sort_order" type="number" min="0" step="1" value="' + escapeHtml(p.sort_order ?? 0) + '"></label>' +
      '</div>' +
      '<label>Description<textarea name="description" rows="3" maxlength="1200">' + escapeHtml(p.description || "") + '</textarea></label>' +
      '<label>Specifications (one per line)<textarea name="specifications" rows="3">' + escapeHtml((p.specifications || []).join("\n")) + '</textarea></label>' +
      '<div class="shop-price-editor"><div><h3>Price comparison</h3><p class="mu">Enter at least three comparable listings. Venus price = average retail price + 5%, rounded to the nearest KES 50. Delivery is quoted separately.</p></div>' +
      '<div class="shop-price-source-grid">' + sourceFields(sources || []) + '</div></div>' +
      '<div class="shop-admin-form-grid"><label>Availability note<input name="availability_note" maxlength="300" value="' + escapeHtml(p.availability_note || "Availability is confirmed with the supplier after you request a quotation.") + '"></label>' +
      '<label>Warranty note<input name="warranty_note" maxlength="300" value="' + escapeHtml(p.warranty_note || "") + '" placeholder="Only enter a supplier-confirmed warranty"></label></div>' +
      '<label class="admin-service-active"><input name="is_published" type="checkbox" ' + (p.is_published === false ? "" : "checked") + '> Publish this product in the live Shop</label>' +
      '<div class="admin-actions"><button class="b p" type="submit">Save product</button><button class="b" type="button" id="venus-shop-reset">Clear form</button></div>' +
      '<p class="mu" id="venus-shop-product-message" role="status"></p></form></section>';
  }

  async function renderProducts(root) {
    root.innerHTML = '<div class="ch"><div><h1>Shop products</h1><p class="mu">Manage the live electronics catalogue, comparison prices and public visibility.</p></div><span class="sp"></span><button class="b" id="venus-shop-refresh" type="button">Refresh</button><button class="b p" id="venus-shop-new" type="button">Add product</button></div><div id="venus-shop-editor"></div><div class="shop-admin-grid" id="venus-shop-products"><p class="mu">Loading products…</p></div>';
    const [productsResult, sourcesResult] = await Promise.all([
      client.from("shop_products").select("*").order("sort_order", { ascending: true }),
      client.from("shop_product_price_sources").select("id,product_id,retailer_name,price_kes,source_url,checked_at").order("checked_at", { ascending: false })
    ]);
    if (productsResult.error || sourcesResult.error) {
      root.querySelector("#venus-shop-products").innerHTML = '<p class="mu">Could not load products: ' + escapeHtml((productsResult.error || sourcesResult.error).message) + '</p>';
      return;
    }
    const sourcesByProduct = new Map();
    (sourcesResult.data || []).forEach((source) => {
      const list = sourcesByProduct.get(source.product_id) || [];
      if (list.length < 3) list.push(source);
      sourcesByProduct.set(source.product_id, list);
    });
    const term = String(searchInput?.value || "").trim().toLowerCase();
    const rows = (productsResult.data || []).filter((product) => !term || [product.title, product.slug, product.category, product.brand, product.model].join(" ").toLowerCase().includes(term));
    root.querySelector("#venus-shop-products").innerHTML = rows.length ? rows.map((product) => {
      const sources = sourcesByProduct.get(product.id) || [];
      return '<article class="shop-admin-card"><div class="shop-admin-card-top"><span class="shop-admin-category">' + escapeHtml(product.category) + '</span><span class="career-status-pill">' + (product.is_published ? "Published" : "Hidden") + '</span></div>' +
        '<h3>' + escapeHtml(product.title) + '</h3><p class="mu">' + escapeHtml([product.brand, product.model].filter(Boolean).join(" · ") || product.slug) + '</p>' +
        '<div class="shop-admin-price">' + (product.venus_price_kes ? money(product.venus_price_kes) : "Price on request") + '</div>' +
        '<p class="mu">' + sources.length + ' comparison source(s) recorded · ' + escapeHtml(product.condition || "confirm condition") + '</p>' +
        '<p class="mu">' + escapeHtml(product.availability_note || "Confirm availability before ordering.") + '</p>' +
        '<div class="shop-admin-actions"><button class="b" type="button" data-edit-product="' + escapeHtml(product.id) + '">Edit</button></div></article>';
    }).join("") : '<p class="mu">No products match this search.</p>';

    root.querySelector("#venus-shop-new").addEventListener("click", () => {
      root.querySelector("#venus-shop-editor").innerHTML = productForm(null, []);
      bindProductForm(root, null);
    });
    root.querySelector("#venus-shop-refresh").addEventListener("click", () => void renderProducts(root));
    root.querySelectorAll("[data-edit-product]").forEach((button) => button.addEventListener("click", async () => {
      const product = (productsResult.data || []).find((item) => item.id === button.dataset.editProduct);
      if (!product) return;
      root.querySelector("#venus-shop-editor").innerHTML = productForm(product, sourcesByProduct.get(product.id) || []);
      bindProductForm(root, product);
      root.querySelector("#venus-shop-editor").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
  }

  function bindProductForm(root, product) {
    const form = root.querySelector("#venus-shop-product-form");
    if (!form) return;
    form.querySelector("#venus-shop-reset").addEventListener("click", () => { root.querySelector("#venus-shop-editor").innerHTML = ""; });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = form.querySelector("#venus-shop-product-message");
      const button = form.querySelector('button[type="submit"]');
      const value = (name) => String(form.elements[name]?.value ?? "").trim();
      const sources = [];
      try {
        for (let i = 1; i <= 3; i += 1) {
          const retailer = value("retailer_" + i);
          const price = value("price_" + i);
          const url = value("url_" + i);
          const populated = retailer || price || url;
          if (populated && (!retailer || !price || !url)) throw new Error("Complete all three fields for each comparison source, or leave the source blank.");
          if (populated) sources.push({ retailer_name: retailer, price_kes: Number(price), source_url: url });
        }
        if (new Set(sources.map((source) => source.retailer_name.toLowerCase())).size !== sources.length) throw new Error("Use a different retailer for each comparison source.");
        const payload = {
          slug: value("slug"),
          title: value("title"),
          category: value("category"),
          brand: value("brand") || null,
          model: value("model") || null,
          description: value("description"),
          specifications: value("specifications").split("\n").map((item) => item.trim()).filter(Boolean),
          condition: value("condition"),
          image_url: value("image_url") || null,
          availability_note: value("availability_note") || "Availability is confirmed with the supplier after you request a quotation.",
          warranty_note: value("warranty_note") || null,
          is_published: Boolean(form.elements.is_published.checked),
          sort_order: Number(value("sort_order")) || 0
        };
        button.disabled = true;
        message.textContent = "Saving product…";
        const { data, error } = await client.rpc("admin_save_shop_product", { p_product: payload, p_sources: sources });
        if (error) throw error;
        const price = data?.venus_price_kes ? " Venus price: " + money(data.venus_price_kes) + "." : " Public price remains on request until three sources are entered.";
        toast("Product saved." + price);
        await renderProducts(root);
      } catch (error) {
        message.textContent = error?.message || "Could not save product. Please check the fields and retry.";
      } finally {
        button.disabled = false;
      }
    });
  }

  function statusOptions(status) {
    return ["new", "contacted", "quoted", "closed", "lost"].map((value) =>
      '<option value="' + value + '" ' + (status === value ? "selected" : "") + '>' + value.replaceAll("_", " ") + '</option>'
    ).join("");
  }

  async function renderEnquiries(root, table, title) {
    root.innerHTML = '<div class="ch"><div><h1>' + escapeHtml(title) + '</h1><p class="mu">New customer requests appear here. Contact the customer directly and update the follow-up status.</p></div><span class="sp"></span><button class="b" id="venus-enquiry-refresh" type="button">Refresh</button></div><div class="shop-enquiry-grid" id="venus-enquiry-list"><p class="mu">Loading enquiries…</p></div>';
    const columns = table === "movie_shop_enquiries"
      ? "id,product_title,product_type,customer_name,customer_email,customer_phone,message,status,created_at"
      : "id,product_title,customer_name,customer_email,customer_phone,delivery_location,message,status,created_at";
    const { data, error } = await client.from(table).select(columns).order("created_at", { ascending: false }).limit(500);
    const list = root.querySelector("#venus-enquiry-list");
    if (error) { list.innerHTML = '<p class="mu">Could not load enquiries: ' + escapeHtml(error.message) + '</p>'; return; }
    const term = String(searchInput?.value || "").trim().toLowerCase();
    const rows = (data || []).filter((item) => !term || [item.product_title, item.customer_name, item.customer_email, item.customer_phone, item.delivery_location, item.message].filter(Boolean).join(" ").toLowerCase().includes(term));
    list.innerHTML = rows.length ? rows.map((item) =>
      '<article class="shop-enquiry-card"><div class="shop-admin-card-top"><span class="shop-admin-category">' + escapeHtml(item.product_title) + '</span><span class="mu">' + escapeHtml(new Date(item.created_at).toLocaleString("en-KE")) + '</span></div>' +
      '<h3>' + escapeHtml(item.customer_name) + '</h3><p><a href="mailto:' + encodeURIComponent(item.customer_email) + '">' + escapeHtml(item.customer_email) + '</a></p>' +
      '<p><a href="tel:' + escapeHtml(item.customer_phone) + '">' + escapeHtml(item.customer_phone) + '</a></p>' +
      (item.delivery_location ? '<p class="mu">Delivery location: ' + escapeHtml(item.delivery_location) + '</p>' : '') +
      (item.message ? '<p class="shop-enquiry-message">' + escapeHtml(item.message) + '</p>' : '') +
      '<label class="shop-enquiry-status">Follow-up status<select data-enquiry-status="' + escapeHtml(item.id) + '" data-enquiry-table="' + table + '">' + statusOptions(item.status) + '</select></label></article>'
    ).join("") : '<p class="mu">No enquiries found.</p>';
    root.querySelector("#venus-enquiry-refresh").addEventListener("click", () => void renderEnquiries(root, table, title));
    root.querySelectorAll("[data-enquiry-status]").forEach((select) => select.addEventListener("change", async () => {
      const { error: updateError } = await client.from(table).update({ status: select.value, updated_at: new Date().toISOString() }).eq("id", select.dataset.enquiryStatus);
      if (updateError) { toast("Could not update enquiry status: " + updateError.message); return; }
      toast("Enquiry status updated.");
    }));
  }
})();