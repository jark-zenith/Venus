(() => {
  "use strict";
  const modelContext = document.modelContext;
  if (!modelContext || typeof modelContext.registerTool !== "function") return;
  const script = document.currentScript;
  if (!script?.src) return;
  const siteRoot = new URL("../../", script.src);
  const serviceOptions = [
    { value: "website", label: "Website design & development" },
    { value: "web-app", label: "Web apps & dashboards" },
    { value: "mobile-app", label: "Mobile apps" },
    { value: "ecommerce", label: "E-commerce & payments" },
    { value: "ui-ux", label: "UI/UX design" },
    { value: "branding", label: "Branding & logos" },
    { value: "ai", label: "AI chatbots & automation" },
    { value: "marketing-seo", label: "Digital marketing & SEO" },
    { value: "cloud-devops", label: "Cloud & DevOps" },
    { value: "security", label: "Cybersecurity" },
    { value: "it-support", label: "Networking & IT support" },
    { value: "other", label: "Something else" }
  ];
  const serviceIds = serviceOptions.map((service) => service.value);
  const signupUrl = new URL("./?auth=signup", siteRoot);
  const quoteUrl = new URL("pages/digital-solutions.html", siteRoot);
  quoteUrl.hash = "quote";
  const tools = [
    {
      name: "get_venus_platform_info",
      description: "Get public information about Venus, its currently available Digital Solutions services, and marketplace availability. Does not access account or private data.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({
        platform: "Venus",
        description: "A freelancing platform connecting clients with skilled freelancers.",
        freelancerMarketplace: {
          status: "opening_soon",
          details: "The freelancer marketplace is not yet open for job posting or proposal submissions."
        },
        digitalSolutions: {
          status: "available",
          description: "Venus Digital Solutions provides in-house websites, apps, branding, AI tools and secure systems.",
          services: serviceOptions,
          quoteFormUrl: quoteUrl.href
        },
        accountSignupUrl: signupUrl.href
      }),
      annotations: { readOnlyHint: true, untrustedContentHint: false }
    },
    {
      name: "open_venus_signup",
      description: "Navigate to the existing Venus account sign-up dialog. This only opens the form; it does not create an account or submit personal information.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => {
        window.location.assign(signupUrl.href);
        return { status: "navigation_started", destination: "Venus account sign-up" };
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false }
    },
    {
      name: "open_venus_quote_form",
      description: "Open the existing Venus Digital Solutions quote form. Optionally preselect one of the supported services. This only opens the form; it does not submit a quote or write to the database.",
      inputSchema: {
        type: "object",
        properties: {
          service: {
            type: "string",
            enum: serviceIds,
            description: "Optional service to preselect in the quote form."
          }
        },
        additionalProperties: false
      },
      execute: ({ service } = {}) => {
        if (service !== undefined && !serviceIds.includes(service)) {
          throw new TypeError("Choose a service from the supported Venus Digital Solutions list.");
        }
        const destination = new URL(quoteUrl.href);
        if (service) destination.searchParams.set("service", service);
        window.location.assign(destination.href);
        return {
          status: "navigation_started",
          destination: "Venus Digital Solutions quote form",
          selectedService: service || null
        };
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false }
    }
  ];
  const controller = new AbortController();
  const registration = Promise.allSettled(
    tools.map((tool) => modelContext.registerTool(tool, { signal: controller.signal }))
  );
  modelContext.waitForToolsUntil?.(registration);
  registration.then((results) => {
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) console.warn("Some Venus WebMCP tools could not be registered.", failures);
  });
  window.addEventListener("pagehide", () => controller.abort(), { once: true });
})();
