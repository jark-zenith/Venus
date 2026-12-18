(() => {
  "use strict";
  // Opens a legacy console module from a link such as /admin/?section=quote-payments
  // (used by the React dashboards) and adds a link back to those dashboards.
  if (typeof NAV === "undefined" || typeof window.VENUS_ADMIN_NAVIGATE !== "function") return;

  const header = document.querySelector("header.hd");
  if (header && !document.getElementById("venus-dashboards-link")) {
    const link = document.createElement("a");
    link.id = "venus-dashboards-link";
    link.className = "b";
    link.href = "/admin/analytics";
    link.textContent = "Dashboards";
    link.setAttribute("aria-label", "Open the Venus business, SaaS and project dashboards");
    const spacer = header.querySelector(".sp");
    if (spacer && spacer.nextSibling) header.insertBefore(link, spacer.nextSibling);
    else header.appendChild(link);
  }

  const section = new URLSearchParams(window.location.search).get("section");
  if (!section || !/^[a-z-]{2,40}$/.test(section)) return;
  let attempts = 0;
  const open = () => {
    attempts += 1;
    if (NAV.some((item) => item[0] === section)) {
      window.VENUS_ADMIN_NAVIGATE(section);
      return;
    }
    if (attempts < 50) window.setTimeout(open, 100);
  };
  open();
})();
