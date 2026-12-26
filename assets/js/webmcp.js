(() => {
  "use strict";
  const modelContext = document.modelContext;
  if (!modelContext || typeof modelContext.registerTool !== "function") return;
  const script = document.currentScript;
  if (!script?.src) return;
  const siteRoot = new URL("../../", script.src);
  const siteOrigin = siteRoot.origin;
  const signupUrl = new URL("signup", siteRoot);
  const quoteUrl = new URL("pages/digital-solutions", siteRoot);
  const serviceIds = ["website", "web-app", "mobile-app", "ecommerce", "ui-ux", "branding", "ai", "marketing-seo", "cloud-devops", "security", "it-support"];
  const fallbackServices = [
    { service_key: "website", title: "Website design & development", description: "Fast, mobile-friendly business and personal websites, from landing pages to full company sites.", category: "Web development", billing_period: "one_time", packages: [] },
    { service_key: "web-app", title: "Web apps & dashboards", description: "Custom systems, portals and admin dashboards connected to your data.", category: "Custom software", billing_period: "one_time", packages: [] },
    { service_key: "mobile-app", title: "Mobile apps", description: "Android and iOS apps for your customers or your team.", category: "Mobile development", billing_period: "one_time", packages: [] },
    { service_key: "ecommerce", title: "E-commerce & payments", description: "Online shops with M-Pesa and card payment integration.", category: "Online commerce", billing_period: "one_time", packages: [] },
    { service_key: "ui-ux", title: "UI/UX design", description: "Clear, modern interfaces designed around your users and product goals.", category: "Product design", billing_period: "one_time", packages: [] },
    { service_key: "branding", title: "Branding & logos", description: "Logos, colour palettes and brand guides that look professional everywhere.", category: "Brand identity", billing_period: "one_time", packages: [] },
    { service_key: "ai", title: "AI chatbots & automation", description: "Smart assistants and workflow automation that save your team time.", category: "AI & automation", billing_period: "one_time", packages: [] },
    { service_key: "marketing-seo", title: "Digital marketing & SEO", description: "Search optimisation, content and social campaigns that help bring in customers.", category: "Monthly service", billing_period: "monthly", packages: [] },
    { service_key: "cloud-devops", title: "Cloud & DevOps", description: "Reliable hosting setup, deployment pipelines, backups and monitoring.", category: "Infrastructure", billing_period: "one_time", packages: [] },
    { service_key: "security", title: "Cybersecurity", description: "Security reviews and hardening for your websites, apps and networks.", category: "Security", billing_period: "one_time", packages: [] },
    { service_key: "it-support", title: "Networking & IT support", description: "Office networks, setup and ongoing technical support.", category: "Technical support", billing_period: "one_time", packages: [] }
  ];
  let catalogueCache = null;
  let catalogueLoadedAt = 0;
  async function getPublicCatalogue() {
    if (catalogueCache && Date.now() - catalogueLoadedAt < 120000) return catalogueCache;
    try {
      const client = typeof window.getVenusSupabaseClient === "function" ? window.getVenusSupabaseClient() : null;
      if (!client) throw new Error("Venus public catalogue client is unavailable");
      const { data, error } = await client.from("service_catalog").select("service_key,title,description,category,billing_period,packages").eq("is_active", true).order("sort_order", { ascending: true });
      if (error) throw error;
      catalogueCache = (data || []).map((row) => ({
        service_key: String(row.service_key), title: String(row.title), description: String(row.description || ""), category: String(row.category || "Digital services"),
        billing_period: row.billing_period === "monthly" ? "monthly" : "one_time",
        packages: Array.isArray(row.packages) ? row.packages.map((item) => ({
          name: String(item.name || "Package"), description: String(item.description || ""),
          price_kes: item.price_kes !== null && item.price_kes !== undefined && Number.isFinite(Number(item.price_kes)) ? Number(item.price_kes) : null
        })) : []
      }));
      catalogueLoadedAt = Date.now();
      return catalogueCache;
    } catch (error) {
      console.warn("Venus WebMCP could not refresh the public service catalogue.", error);
      return fallbackServices;
    }
  }
  const tools = [
    {
      name: "get_venus_platform_info",
      description: "Get verified public information about Venus Digital Solutions, its active services and packages, current marketplace availability, and public website links. Never returns account, customer, staff, payment or admin data.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => ({
        platform: "Venus Digital Solutions", website: siteOrigin + "/", serviceCatalogueUrl: siteOrigin + "/services",
        description: "Venus Digital Solutions is a Kenya-based digital solutions provider offering software, web, mobile, commerce, design, AI, infrastructure, cybersecurity and IT services.",
        serviceArea: "Kenya; ask Venus to confirm delivery and availability for a particular location or project.",
        digitalSolutions: { status: "available", services: await getPublicCatalogue(), quoteFormUrl: quoteUrl.href + "#quote" },
        freelancerMarketplace: { status: "opening_soon", details: "The public freelancer marketplace is not yet open for job posting or proposal submissions." },
        accountSignupUrl: signupUrl.href,
        privacyBoundary: "These tools expose only public business information and navigation. They cannot read or modify private user, staff, customer, payment or admin records."
      }),
      annotations: { readOnlyHint: true, untrustedContentHint: false }
    },
    {
      name: "search_venus_services",
      description: "Search the current public Venus Digital Solutions catalogue by service name, capability or category. Returns public descriptions and current listed package prices when the live catalogue is reachable.",
      inputSchema: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 120 } }, required: ["query"], additionalProperties: false },
      execute: async ({ query } = {}) => {
        if (typeof query !== "string" || !query.trim()) return { content: [{ type: "text", text: "Enter a service or capability to search for." }], isError: true };
        const services = await getPublicCatalogue();
        const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
        const matches = services.filter((service) => terms.some((term) => [service.title, service.description, service.category].join(" ").toLowerCase().includes(term)));
        return { query: query.trim(), matches, catalogueUrl: siteOrigin + "/services", note: matches.length ? "Confirm scope and availability with Venus before making a commitment." : "No exact catalogue match was found. The user can still contact Venus to discuss a custom requirement." };
      },
      annotations: { readOnlyHint: true, untrustedContentHint: false }
    },
    {
      name: "open_venus_signup",
      description: "Navigate to the existing Venus account sign-up page. This only opens the form; it does not create an account or submit personal information.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => { window.location.assign(signupUrl.href); return { status: "navigation_started", destination: "Venus account sign-up" }; },
      annotations: { readOnlyHint: false, untrustedContentHint: false }
    },
    {
      name: "open_venus_quote_form",
      description: "Open the existing Venus Digital Solutions quote form. Optionally preselect one of the supported public services. This only opens the form; it does not submit a quote or write to the database.",
      inputSchema: { type: "object", properties: { service: { type: "string", enum: serviceIds } }, additionalProperties: false },
      execute: ({ service } = {}) => {
        if (service !== undefined && !serviceIds.includes(service)) return { content: [{ type: "text", text: "Choose a service from the supported Venus Digital Solutions list." }], isError: true };
        const destination = new URL(quoteUrl.href);
        if (service) destination.searchParams.set("service", service);
        destination.hash = "quote";
        window.location.assign(destination.href);
        return { status: "navigation_started", destination: "Venus Digital Solutions quote form", selectedService: service || null };
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false }
    }
  ];
  const controller = new AbortController();
  const registration = Promise.allSettled(tools.map((tool) => modelContext.registerTool(tool, { signal: controller.signal })));
  modelContext.waitForToolsUntil?.(registration);
  registration.then((results) => {
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) console.warn("Some Venus WebMCP tools could not be registered.", failures);
  });
  window.addEventListener("pagehide", () => controller.abort(), { once: true });
})();
