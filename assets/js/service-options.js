(() => {
  "use strict";
  const grid = document.querySelector(".svc-grid");
  const select = document.querySelector('#quote-form select[name="service"]');
  if (!select || !window.getVenusSupabaseClient) return;

  async function loadOptions() {
    try {
      const client = window.getVenusSupabaseClient();
      const { data, error } = await client.from("service_catalog")
        .select("service_key,title,description,icon,sort_order")
        .eq("is_active", true)
        .order("sort_order", { ascending: true });
      if (error || !Array.isArray(data) || !data.length) return;

      const services = data.filter((item) => item.service_key !== "other");
      const byKey = new Map(services.map((item) => [item.service_key, item]));
      const requested = new URLSearchParams(window.location.search).get("service") || "";
      const selected = select.value || requested;

      select.innerHTML = '<option value="">Select a service</option>'
        + services.map((item) => {
          const option = document.createElement("option");
          option.value = item.service_key;
          option.textContent = item.title;
          return option.outerHTML;
        }).join("")
        + '<option value="other">Something else?</option>';
      select.value = byKey.has(selected) || selected === "other" ? selected : "";

      if (!grid) return;
      const existing = new Map();
      grid.querySelectorAll("[data-service]").forEach((button) => {
        const card = button.closest(".svc");
        if (card) existing.set(button.dataset.service, card);
      });

      for (const [key, card] of existing) {
        if (key === "other") {
          card.hidden = false;
          continue;
        }
        const service = byKey.get(key);
        if (!service) {
          card.hidden = true;
          continue;
        }
        card.hidden = false;
        const icon = card.querySelector(".ic");
        const title = card.querySelector("h3");
        const description = card.querySelector("p");
        if (icon) icon.textContent = service.icon || "💡";
        if (title) title.textContent = service.title;
        if (description) description.textContent = service.description;
      }

      for (const service of services) {
        if (existing.has(service.service_key)) continue;
        const card = document.createElement("article");
        card.className = "svc";
        const icon = document.createElement("span");
        icon.className = "ic";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = service.icon || "💡";
        const title = document.createElement("h3");
        title.textContent = service.title;
        const description = document.createElement("p");
        description.textContent = service.description;
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.service = service.service_key;
        button.textContent = "Request a quote →";
        button.addEventListener("click", () => {
          select.value = service.service_key;
          document.getElementById("quote")?.scrollIntoView({ behavior: "smooth" });
          window.setTimeout(() => document.querySelector('#quote-form input[name="name"]')?.focus({ preventScroll: true }), 400);
        });
        card.append(icon, title, description, button);
        const otherCard = grid.querySelector('[data-service="other"]')?.closest(".svc");
        grid.insertBefore(card, otherCard || null);
      }
    } catch (error) {
      console.warn("Venus service options could not be refreshed; keeping the static form options.", error);
    }
  }

  void loadOptions();
})();
