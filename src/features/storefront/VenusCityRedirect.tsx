import { useEffect } from "react";

/** The countdown lived here. Old links now open the city, with a full page load so its own security policy applies. */
export default function VenusCityRedirect() {
  useEffect(() => window.location.replace("/venus-city/world"), []);
  return (
    <p style={{ padding: "2rem", textAlign: "center" }}>
      <a href="/venus-city/world">Enter Venus City</a>
    </p>
  );
}
