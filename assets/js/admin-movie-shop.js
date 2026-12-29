(() => {
  "use strict";
  if (!window.getVenusSupabaseClient || !Array.isArray(NAV)) return;
  const client = window.getVenusSupabaseClient();
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = (value) => "KES " + Math.round(Number(value) || 0).toLocaleString("en-KE");

  async function optimizePoster(file) {
    if (typeof window.createImageBitmap !== "function") return file;
    let bitmap;
    try {
      bitmap = await window.createImageBitmap(file);
      const scale = Math.min(1, 420 / bitmap.width, 630 / bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return file;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.78));
      if (!blob || blob.type !== "image/webp" || blob.size >= file.size) return file;
      return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", {
        type: "image/webp", lastModified: Date.now()
      });
    } catch {
      return file;
    } finally {
      bitmap?.close?.();
    }
  }
  const human = (value) => String(value || "").replaceAll("-", " ").replaceAll("_", " ");
  const previousRenderer = window.VENUS_ADMIN_RENDER;
  const navPosition = NAV.findIndex((item) => item[0] === "quotes");
  NAV.splice(navPosition < 0 ? NAV.length : navPosition, 0,
    ["sales", "💰", "Sales"],
    ["movie-shop", "🎬", "Movie Shop"]
  );
  document.querySelector("#nv").innerHTML = NAV.map((item) =>
    '<button class="ni" data-n="' + escapeHtml(item[0]) + '"><span>' + item[1] + '</span><span class="lb">' + escapeHtml(item[2]) + '</span></button>'
  ).join("");

  window.VENUS_ADMIN_RENDER = (section, root) => {
    if (section === "sales") { renderSales(root); return true; }
    if (section === "movie-shop") { void renderMovies(root); return true; }
    return previousRenderer ? previousRenderer(section, root) : false;
  };

  const searchInput = document.querySelector("#q");
  const previousSearch = searchInput?.oninput;
  if (searchInput) {
    searchInput.oninput = function (event) {
      if (sec === "sales") renderSales(document.querySelector("#v"));
      else if (sec === "movie-shop") void renderMovies(document.querySelector("#v"));
      else if (previousSearch) previousSearch.call(this, event);
    };
  }

  function renderSales(root) {
    const all = Array.isArray(window.VENUS_ADMIN_SALES_DATA) ? window.VENUS_ADMIN_SALES_DATA : [];
    const query = String(q || "").trim().toLowerCase();
    const rows = all.filter((item) => [item.category, item.reference, item.customer, item.description, item.status, item.channel]
      .join(" ").toLowerCase().includes(query));
    const paid = all.filter((item) => item.status === "paid");
    const total = paid.reduce((sum, item) => sum + Number(item.amount_kes || 0), 0);
    const categoryTotal = (category) => paid.filter((item) => item.category === category)
      .reduce((sum, item) => sum + Number(item.amount_kes || 0), 0);
    const pending = all.filter((item) => item.status === "pending").length;
    const tableRows = rows.slice(0, 200).map((item) =>
      '<tr><td>' + escapeHtml(new Date(item.paid_at || item.created_at).toLocaleString()) + '</td>' +
      '<td>' + escapeHtml(item.category) + '</td><td>' + escapeHtml(item.description) + '</td>' +
      '<td>' + escapeHtml(item.customer || "—") + '</td><td><code>' + escapeHtml(item.reference || "—") + '</code></td>' +
      '<td class="n">' + money(item.amount_kes) + '</td><td><span class="career-status-pill">' + escapeHtml(human(item.status)) + '</span></td></tr>'
    ).join("");
    root.innerHTML = '<div class="ch"><div><h1>Sales</h1><p class="mu">One ledger for Marketplace, Digital Solutions and Movie Shop payments.</p></div><span class="sp"></span><button class="b" id="venus-sales-refresh" type="button">Refresh</button><button class="b" id="venus-sales-export" type="button">Export CSV</button></div>' +
      '<section class="movie-sales-summary"><article class="cd"><span class="mu">Confirmed revenue</span><b>' + money(total) + '</b></article>' +
      '<article class="cd"><span class="mu">Marketplace</span><b>' + money(categoryTotal("Marketplace")) + '</b></article>' +
      '<article class="cd"><span class="mu">Digital Solutions</span><b>' + money(categoryTotal("Digital Solutions")) + '</b></article>' +
      '<article class="cd"><span class="mu">Movie Shop</span><b>' + money(categoryTotal("Movie Shop")) + '</b></article>' +
      '<article class="cd"><span class="mu">Pending payments</span><b>' + pending.toLocaleString() + '</b></article></section>' +
      '<section class="cd"><div class="ch"><h2>Transactions</h2><span class="mu">' + rows.length + ' record(s) · latest 200 shown</span></div>' +
      '<div class="tw"><table><thead><tr><th>Date</th><th>Category</th><th>Item</th><th>Customer</th><th>Reference</th><th>Amount</th><th>Status</th></tr></thead><tbody>' +
      (tableRows || '<tr><td colspan="7" class="mu" style="text-align:center;padding:28px">No sales records found.</td></tr>') +
      '</tbody></table></div></section>';
    root.querySelector("#venus-sales-refresh").addEventListener("click", async (event) => {
      const button = event.currentTarget; button.disabled = true;
      try { await window.VENUS_ADMIN_RELOAD_DATA?.(); renderSales(root); }
      catch (error) { toast("Could not refresh sales: " + (error?.message || "Please retry.")); }
      finally { button.disabled = false; }
    });
    root.querySelector("#venus-sales-export").addEventListener("click", () => {
      const columns = ["Date", "Category", "Item", "Customer", "Reference", "Amount KES", "Status", "Channel"];
      const values = rows.map((item) => [item.paid_at || item.created_at, item.category, item.description, item.customer, item.reference, item.amount_kes, item.status, item.channel]);
      const csv = [columns, ...values].map((line) => line.map((value) => '"' + String(value ?? "").replace(/"/g, '""') + '"').join(",")).join("\n");
      const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      link.download = "Venus-sales.csv"; link.click(); URL.revokeObjectURL(link.href);
    });
  }

  function movieForm(product = null) {
    const genres = Array.isArray(product?.genres) ? product.genres.join(", ") : "";
    return '<section class="cd"><div class="ch"><div><h2>' + (product ? "Edit listing" : "Add a movie or season") + '</h2><p class="mu">Manage published Movie Shop listings. The designated test-only title keeps its test checkout flag when edited; test payments never deliver movie files.</p></div></div>' +
      '<form id="venus-movie-form" class="admin-service-form">' +
      '<div class="admin-service-grid">' +
      '<label>URL slug<input name="slug" required maxlength="120" pattern="[a-z0-9-]+" value="' + escapeHtml(product?.slug || "") + '" ' + (product ? "readonly" : "") + ' placeholder="rise-of-the-guardians-2012"></label>' +
      '<label>Title<input name="title" required maxlength="160" value="' + escapeHtml(product?.title || "") + '"></label>' +
      '<label>Type<select name="product_type"><option value="movie" ' + (!product || product.product_type === "movie" ? "selected" : "") + '>Movie</option><option value="season" ' + (product?.product_type === "season" ? "selected" : "") + '>Complete season</option></select></label>' +
      '<label>Release year<input name="release_year" type="number" min="1888" max="2100" value="' + escapeHtml(product?.release_year || "") + '"></label>' +
      '<label>Runtime (minutes)<input name="runtime_minutes" type="number" min="1" max="600" value="' + escapeHtml(product?.runtime_minutes || "") + '"></label>' +
      '<label>Age rating<input name="age_rating" maxlength="12" value="' + escapeHtml(product?.age_rating || "") + '" placeholder="PG"></label>' +
      '<label>Genres (comma separated)<input name="genres" maxlength="180" value="' + escapeHtml(genres) + '"></label>' +
      '<label>Season episode count<input name="episode_count" type="number" min="1" max="200" value="' + escapeHtml(product?.episode_count || "") + '"></label>' +
      '<label>Price (KES)<input name="price_kes" type="number" min="3" step="1" required value="' + escapeHtml(product?.price_kes ?? 30) + '"></label>' +
      '<label>Trailer URL<input name="trailer_url" type="url" placeholder="https://www.youtube.com/watch?v=..." value="' + escapeHtml(product?.trailer_url || "") + '"></label>' +
      '</div>' +
      '<label>Description<textarea name="synopsis" rows="4" maxlength="1200" required>' + escapeHtml(product?.synopsis || "") + '</textarea></label>' +
      '<label>Poster image<input name="poster_file" type="file" accept="image/jpeg,image/png,image/webp"><small class="mu">JPEG, PNG or WebP · Maximum 5 MB</small></label>' +
      '<input name="poster_path" type="hidden" value="' + escapeHtml(product?.poster_path || "") + '">' +
      '<input name="is_test_only" type="hidden" value="' + (product?.is_test_only ? "true" : "false") + '">' +
      (product?.poster_path ? '<p class="mu">Current poster: ' + escapeHtml(product.poster_path) + '</p>' : '') +
      '<div class="movie-admin-flags">' +
      '<label class="admin-service-active"><input name="is_published" type="checkbox" ' + (product?.is_published ? "checked" : "") + '> Publish in the public Movie Shop</label>' +
      '<label class="admin-service-active"><input name="rights_confirmed" type="checkbox" ' + (product?.rights_confirmed ? "checked" : "") + '> Venus has confirmed distribution rights</label>' +
      '</div>' +
      '<div class="admin-actions"><button class="b p" type="submit">Save listing</button><button class="b" type="button" id="venus-movie-reset">Clear form</button></div>' +
      '<p class="mu" id="venus-movie-message" role="status"></p></form></section>';
  }

  async function renderMovies(root) {
    root.innerHTML = '<div class="ch"><div><h1>Movie Shop</h1><p class="mu">Manage the published Movie Shop catalogue. Rise of the Guardians is the isolated test-checkout listing; test payments never deliver movie files.</p></div><span class="sp"></span><button class="b" id="venus-movie-refresh" type="button">Refresh</button><button class="b p" id="venus-movie-new" type="button">Add listing</button></div><section class="cd"><p class="mu">Loading Movie Shop catalogue…</p></section>';
    const { data, error } = await client.from("movie_shop_products").select("*").order("created_at", { ascending: false });
    if (error) {
      root.innerHTML = '<div><h1>Movie Shop</h1></div><section class="cd"><p>Could not load Movie Shop catalogue: ' + escapeHtml(error.message) + '</p><p class="mu">Apply the Movie Shop database migration before using this section.</p></section>';
      return;
    }
    const query = String(q || "").trim().toLowerCase();
    const rows = (data || []).filter((item) => [item.title, item.slug, item.product_type, (item.genres || []).join(" ")].join(" ").toLowerCase().includes(query));
    const cards = rows.map((item) => {
      const poster = item.poster_path ? client.storage.from("movie-posters").getPublicUrl(item.poster_path).data.publicUrl : "";
      return '<article class="cd admin-service-item movie-admin-item"><div class="movie-admin-poster">' + (poster ? '<img src="' + escapeHtml(poster) + '" alt="' + escapeHtml(item.title) + ' poster">' : '<span>🎬</span>') + '</div><div class="movie-admin-copy"><div class="ch"><div><h2>' + escapeHtml(item.title) + '</h2><p class="mu">' + escapeHtml(human(item.product_type)) + ' · ' + escapeHtml(item.release_year || "Year not set") + ' · ' + money(item.price_kes) + '</p></div><span class="career-status-pill">' + (item.is_published ? "Published" : "Draft") + '</span></div><p class="mu">' + escapeHtml((item.genres || []).join(" · ") || "No genres") + (item.episode_count ? ' · ' + escapeHtml(item.episode_count) + ' episodes' : '') + '</p><div class="movie-admin-flags"><span>' + (item.rights_confirmed ? "Rights confirmed" : "Enquiry listing · rights to confirm before sale") + '</span><span>' + (item.rights_confirmed ? "Rights confirmed" : "Rights not confirmed") + '</span></div><button class="b" type="button" data-edit-movie="' + escapeHtml(item.id) + '">Edit listing</button></div></article>';
    }).join("");
    root.innerHTML = '<div class="ch"><div><h1>Movie Shop</h1><p class="mu">' + rows.length + ' listing(s) · Add and edit catalogue entries manually.</p></div><span class="sp"></span><button class="b" id="venus-movie-refresh" type="button">Refresh</button><button class="b p" id="venus-movie-new" type="button">Add listing</button></div>' +
      '<section class="movie-admin-list">' + (cards || '<div class="cd"><p class="mu">No movie or season listings match this search.</p></div>') + '</section>' +
      '<div id="venus-movie-editor"></div>';
    root.querySelector("#venus-movie-refresh").addEventListener("click", () => void renderMovies(root));
    root.querySelector("#venus-movie-new").addEventListener("click", () => {
      root.querySelector("#venus-movie-editor").innerHTML = movieForm(); bindMovieForm(root);
      root.querySelector("#venus-movie-editor").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    root.querySelectorAll("[data-edit-movie]").forEach((button) => button.addEventListener("click", () => {
      const product = (data || []).find((item) => item.id === button.dataset.editMovie);
      if (!product) return;
      root.querySelector("#venus-movie-editor").innerHTML = movieForm(product); bindMovieForm(root);
      root.querySelector("#venus-movie-editor").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
  }

  function bindMovieForm(root) {
    const form = root.querySelector("#venus-movie-form");
    if (!form) return;
    form.elements.product_type.addEventListener("change", () => {
      const price = form.elements.price_kes;
      if (form.elements.product_type.value === "season" && price.value === "30") price.value = "50";
      else if (form.elements.product_type.value === "movie" && price.value === "50") price.value = "30";
    });
    root.querySelector("#venus-movie-reset")?.addEventListener("click", () => {
      root.querySelector("#venus-movie-editor").innerHTML = movieForm(); bindMovieForm(root);
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const message = root.querySelector("#venus-movie-message");
      const value = (name) => String(form.elements[name]?.value ?? "").trim();
      const isPublished = form.elements.is_published.checked;
      const rightsConfirmed = form.elements.rights_confirmed.checked;
      const isTestOnly = value("is_test_only") === "true";
      const productType = value("product_type");
      const episodeCount = Number(value("episode_count")) || null;
      if (productType === "season" && (!episodeCount || episodeCount < 1)) {
        message.textContent = "Enter the complete season episode count."; return;
      }
      const trailerUrl = value("trailer_url");
      if (trailerUrl && !trailerUrl.startsWith("https://")) { message.textContent = "Use a secure HTTPS trailer URL."; return; }
      const file = form.elements.poster_file.files?.[0];
      let posterPath = value("poster_path");
      button.disabled = true; message.textContent = "Saving listing…";
      try {
        if (file) {
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
            throw new Error("Poster must be JPEG, PNG or WebP and no larger than 5 MB.");
          }
          const optimizedFile = await optimizePoster(file);
          const extension = optimizedFile.type === "image/webp" ? "webp" : optimizedFile.type === "image/png" ? "png" : "jpg";
          const safeName = optimizedFile.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-80);
          posterPath = value("slug") + "/" + Date.now() + "-" + safeName.replace(/\.[^.]+$/, "") + "." + extension;
          const { error: uploadError } = await client.storage.from("movie-posters").upload(posterPath, optimizedFile, {
            contentType: optimizedFile.type, cacheControl: "31536000", upsert: false
          });
          if (uploadError) throw uploadError;
        }
        const payload = {
          slug: value("slug"), title: value("title"), product_type: productType,
          release_year: Number(value("release_year")) || null,
          synopsis: value("synopsis"),
          genres: value("genres").split(",").map((item) => item.trim()).filter(Boolean),
          runtime_minutes: productType === "movie" ? (Number(value("runtime_minutes")) || null) : null,
          age_rating: value("age_rating") || null,
          poster_path: posterPath || null,
          trailer_url: trailerUrl || null,
          price_kes: Number(value("price_kes")),
          episode_count: productType === "season" ? episodeCount : null,
          is_published: isPublished, is_test_only: isTestOnly, rights_confirmed: rightsConfirmed,
        };
        const { error } = await client.from("movie_shop_products").upsert(payload, { onConflict: "slug" });
        if (error) throw error;
        toast("Movie Shop listing saved.");
        await renderMovies(root);
      } catch (error) {
        message.textContent = "Could not save listing: " + (error?.message || "Please retry.");
      } finally { button.disabled = false; }
    });
  }
})();
