import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { matchAppRoute } from "./app/routes";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Venus application root was not found.");
}

if (matchAppRoute(window.location.pathname)) {
  // New React routes (storefront, workspace, dashboards): client-rendered into
  // a prerendered shell. Loaded as a separate chunk so legacy pages never
  // download the app, and the app never downloads the legacy page bundle.
  void import("./app/App").then(({ default: App }) => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
} else {
  void import("./legacy/LegacyPage").then(({ default: LegacyPage }) => {
    const application = <LegacyPage />;
    if (root.hasChildNodes()) {
      hydrateRoot(root, application);
    } else {
      createRoot(root).render(application);
    }
  });
}
