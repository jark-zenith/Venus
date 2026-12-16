(() => {
  "use strict";
  if (window.location.pathname.startsWith("/admin") || document.getElementById("venus-chat-root")) return;

  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/assets/css/chat-widget.css";
  document.head.appendChild(stylesheet);

  const root = document.createElement("div");
  root.id = "venus-chat-root";
  root.innerHTML = `
    <button class="venus-chat-launcher" type="button" aria-expanded="false" aria-controls="venus-chat-panel">
      <span class="venus-chat-launcher-icon" aria-hidden="true">✉</span>
      <span>Chat with Pruden</span>
    </button>
    <section class="venus-chat-panel" id="venus-chat-panel" role="dialog" aria-modal="false" aria-labelledby="venus-chat-title" hidden>
      <header class="venus-chat-header">
        <div><p>VENUS · DIRECT ENQUIRY</p><h2 id="venus-chat-title">Chat with Pruden</h2><span>Send a message and I'll reply by email.</span></div>
        <button class="venus-chat-close" type="button" aria-label="Close chat">×</button>
      </header>
      <form class="venus-chat-form">
        <label>Your name<input name="name" type="text" autocomplete="name" minlength="2" maxlength="120" required></label>
        <label>Email address<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
        <label>Message<textarea name="message" rows="5" minlength="20" maxlength="3000" placeholder="Tell me what you need help with..." required></textarea></label>
        <label class="venus-chat-honeypot" aria-hidden="true">Website<input name="website" type="text" tabindex="-1" autocomplete="off"></label>
        <p class="venus-chat-privacy">Your details are used only to respond to this enquiry. See the <a href="/legal/privacy">Privacy Policy</a>.</p>
        <button class="venus-chat-submit" type="submit">Send message</button>
        <p class="venus-chat-status" role="status" aria-live="polite"></p>
      </form>
    </section>`;
  document.body.appendChild(root);

  const launcher = root.querySelector(".venus-chat-launcher");
  const panel = root.querySelector(".venus-chat-panel");
  const close = root.querySelector(".venus-chat-close");
  const form = root.querySelector(".venus-chat-form");
  const submit = root.querySelector(".venus-chat-submit");
  const status = root.querySelector(".venus-chat-status");

  const setOpen = (open) => {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    if (open) panel.querySelector('input[name="name"]').focus();
    else launcher.focus();
  };
  launcher.addEventListener("click", () => setOpen(panel.hidden));
  close.addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) setOpen(false);
  });

  const loadScript = (src, integrity) => new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    if (integrity) {
      script.integrity = integrity;
      script.crossOrigin = "anonymous";
    }
    script.onload = resolve;
    script.onerror = () => reject(new Error("The messaging service could not be loaded."));
    document.head.appendChild(script);
  });

  let clientPromise;
  const getClient = () => {
    if (!clientPromise) {
      clientPromise = (async () => {
        if (!window.supabase?.createClient) {
          await loadScript(
            "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0",
            "sha384-WNkkpSDVun++lc5olg6hk3UJoG6WIndnfdfLtjOTYBJYWqroRMUETn46wGgXAmM5"
          );
        }
        if (typeof window.getVenusSupabaseClient !== "function") {
          await loadScript("/assets/js/supabase-config.js");
        }
        const config = window.VENUS_SUPABASE_CONFIG;
        if (!window.supabase?.createClient || typeof window.getVenusSupabaseClient !== "function" ||
            !config?.url || !config?.publishableKey) {
          throw new Error("Messaging is temporarily unavailable.");
        }
        // Reuse the page's shared client so only one instance refreshes the session.
        return window.getVenusSupabaseClient();
      })();
    }
    return clientPromise;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    const message = String(data.get("message") || "").trim();
    const website = String(data.get("website") || "").trim();

    if (website) {
      form.reset();
      status.textContent = "Thanks. Your message has been received.";
      return;
    }

    submit.disabled = true;
    submit.textContent = "Sending…";
    status.textContent = "";

    try {
      const client = await getClient();
      const { error } = await client.from("visitor_messages").insert({
        name,
        email,
        message,
        source_path: window.location.pathname
      });
      if (error) throw error;
      form.reset();
      status.textContent = "Message received. I'll reply to the email address you provided.";
    } catch (error) {
      console.error("Venus visitor message could not be submitted:", error);
      status.textContent = error?.message?.includes("Too many")
        ? "Please wait a little before sending another message."
        : "Your message could not be sent right now. Please email jarkpruden@gmail.com.";
    } finally {
      submit.disabled = false;
      submit.textContent = "Send message";
    }
  });
})();
