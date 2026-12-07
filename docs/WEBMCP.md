# Venus WebMCP

Venus exposes a small set of browser-native tools through the WebMCP imperative API. The integration is progressive enhancement: pages continue to work normally when document.modelContext is unavailable.

## Browser support

WebMCP is an evolving browser capability. The integration feature-detects document.modelContext and registerTool; it does not polyfill the API or depend on navigator.modelContext. Use a browser build that explicitly exposes the WebMCP preview/implementation to test the tools.

## Available tools

### get_venus_platform_info

Returns public platform information, marketplace availability, the Digital Solutions service list and the sign-up/quote URLs. It does not access account state or private data.

### open_venus_signup

Navigates to the existing Venus sign-up dialog (/?auth=signup). It opens the form only; account creation and submission remain user-controlled.

### open_venus_quote_form

Navigates to the existing Digital Solutions quote form. Its optional service argument accepts one of:

- website
- web-app
- mobile-app
- ecommerce
- ui-ux
- branding
- ai
- marketing-seo
- cloud-devops
- security
- it-support
- other

The selected service is prefilled using the quote page's existing service query parameter. The tool never submits the form or inserts a quote_requests row.

## Availability and lifecycle

- The homepage loads assets/js/webmcp.js directly.
- Public information pages load it through the shared assets/js/info-pages.js bootstrap.
- Tool registration is asynchronous and the page advertises completion through document.modelContext.waitForToolsUntil when available.
- An AbortController signal scopes registrations to the current page and aborts them on pagehide.
- Unsupported browsers receive no WebMCP registrations and retain all existing page functionality.

## Security boundaries

- No Supabase client, credentials, session tokens or private account data are exposed to tools.
- No database writes, authentication actions, payments, job posts, proposals or messaging are performed.
- Signup and quote tools only navigate to existing first-party forms. The user completes and submits those forms through the existing application flow.
- Quote service values are restricted to the options already present in the Digital Solutions form.
- The existing same-origin Content Security Policy permits the new local script; no external script or network permission is added.

## Manual verification

In a WebMCP-enabled browser on the Venus homepage or a public information page:

1. Run await document.modelContext.getTools() and confirm the three Venus tool names are present.
2. Execute get_venus_platform_info and verify the marketplace is reported as opening soon and Digital Solutions as available.
3. Execute open_venus_signup and confirm the existing sign-up dialog opens without submitting it.
4. Execute open_venus_quote_form with each supported service value and confirm the matching option is preselected.
5. Execute open_venus_quote_form without a service and confirm the form opens with no service preselected.
6. Confirm no quote request is created unless the user submits the existing form.
7. Repeat in a browser without WebMCP and confirm ordinary page navigation and forms still work.

The repository is a static site with no package manifest or build step, so these checks are browser-level checks rather than a framework build.
