# Venus WebMCP

Venus exposes public business information through browser-native WebMCP tools. WebMCP is a progressive enhancement: normal site navigation and forms continue to work in browsers that do not implement it.

## Where it loads

- React storefront routes use Google's `use-webmcp-tool` hook through `src/features/storefront/WebMcpTools.tsx`. Tools are enabled only on public store routes and automatically unregister when leaving those routes.
- TypeScript declarations come from the `webmcp-types` development dependency.
- Public legacy information pages load `assets/js/webmcp.js` through `assets/js/info-pages.js`; private routes such as `/verify`, `/login`, `/signup`, `/account`, `/checkout`, `/workspace` and `/admin` are excluded. The imperative API uses an `AbortSignal` for cleanup and checks for an existing script to avoid duplicate registrations.
- No polyfill is installed. A compatible browser implementation is required.

## Public tools

- `get_venus_platform_info`: public company information, active services and packages, quote/signup links, and marketplace availability.
- `search_venus_services`: searches active public services by name, description and category.
- `open_venus_signup`: opens the existing signup page without creating an account or submitting information.
- `open_venus_quote_form`: opens the existing quote form and can preselect a supported service. It does not submit a quotation.

The live catalogue is queried read-only with the Venus browser client and selects only `service_key`, `title`, `description`, `category`, `billing_period` and `packages` for active services. A static name/description fallback is used if the catalogue is unavailable; it does not invent package prices.

## Privacy boundary

WebMCP tools must never expose customer records, staff records, private team-directory profiles, payment data, auth tokens, environment values, admin operations or database write actions. The React tools are disabled outside public store routes. Legacy information pages expose only public business information and navigation.

## Search discovery

The build generates `llms.txt` with service descriptions, official URLs, availability notes and agent guidance. `robots.txt` permits public pages to be crawled by search/retrieval agents, blocks private workspace and meeting routes, and disallows several known model-training crawlers. Crawler directives are preferences, not access controls. Authentication, RLS, storage policies and server-side authorization remain the actual security boundary.

## Manual verification

In a WebMCP-enabled browser on the Venus homepage or `/services`:

1. Confirm `get_venus_platform_info` registers and returns the active public catalogue and package tiers.
2. Search for `AI chatbot`, `website` and `cybersecurity` with `search_venus_services`.
3. Confirm signup and quote tools only navigate; they do not submit data.
4. Confirm no tool returns user, team-directory, staff, payment or admin data.
5. Visit `/admin` or `/workspace` and confirm the React tools are no longer registered.
6. Repeat in a browser without WebMCP and confirm ordinary site navigation and forms still work.
