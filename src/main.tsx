import { createRoot, hydrateRoot } from "react-dom/client";
import LegacyPage from "./legacy/LegacyPage";
import "./styles/tailwind.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Venus application root was not found.");
}

const application = <LegacyPage />;

if (root.hasChildNodes()) {
  hydrateRoot(root, application);
} else {
  createRoot(root).render(application);
}
