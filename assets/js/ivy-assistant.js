(() => {
  "use strict";
  if (!["/admin", "/admin/", "/admin/index.html"].includes(window.location.pathname)) return;
  if (!window.getVenusSupabaseClient || document.getElementById("ivy-root")) return;

  const supabase = window.getVenusSupabaseClient();
  const conversation = [];
  let busy = false;
  let readResponsesAloud = false;

  const root = document.createElement("div");
  root.id = "ivy-root";
  root.innerHTML =
    '<button id="ivy-launcher" type="button" aria-label="Open Ivy AI assistant" aria-expanded="false"><span class="ivy-launcher-orb"></span></button>' +
    '<section id="ivy-panel" aria-label="Ivy AI assistant" hidden>' +
      '<header class="ivy-head"><div class="ivy-head-orb" aria-hidden="true"></div><div class="ivy-head-copy"><strong>IVY AI</strong><small>Venus · Co-Founder Assistant</small></div><span class="ivy-head-status">ADMIN</span><button class="ivy-head-button" id="ivy-close" type="button" aria-label="Close Ivy">×</button></header>' +
      '<div class="ivy-toolbar"><label><input id="ivy-auto-read" type="checkbox"> Read responses aloud</label><button id="ivy-stop-read" type="button">Stop reading</button><button id="ivy-new-chat" type="button">New chat</button></div>' +
      '<div class="ivy-messages" id="ivy-messages" aria-live="polite" aria-relevant="additions text"></div>' +
      '<div class="ivy-hints" id="ivy-hints"><button type="button" data-prompt="Give me a brief of pending team applications.">Team applications</button><button type="button" data-prompt="What needs my attention in Venus today?">Today&#39;s priorities</button><button type="button" data-prompt="Show upcoming and requested career meetings.">Meetings</button></div>' +
      '<form class="ivy-composer" id="ivy-form"><textarea id="ivy-input" maxlength="4000" rows="1" placeholder="Ask Ivy to review, plan or prepare a task…" aria-label="Message Ivy"></textarea><button class="ivy-send" id="ivy-send" type="submit" aria-label="Send message">➤</button></form>' +
    '</section>';
  document.body.appendChild(root);

  const panel = root.querySelector("#ivy-panel");
  const launcher = root.querySelector("#ivy-launcher");
  const messages = root.querySelector("#ivy-messages");
  const form = root.querySelector("#ivy-form");
  const input = root.querySelector("#ivy-input");
  const sendButton = root.querySelector("#ivy-send");
  const hints = root.querySelector("#ivy-hints");

  function openPanel() {
    panel.hidden = false;
    launcher.setAttribute("aria-expanded", "true");
    input.focus();
  }
  function closePanel() {
    panel.hidden = true;
    launcher.setAttribute("aria-expanded", "false");
    launcher.focus();
  }
  launcher.addEventListener("click", () => panel.hidden ? openPanel() : closePanel());
  root.querySelector("#ivy-close").addEventListener("click", closePanel);

  function scrollToBottom() {
    messages.scrollTop = messages.scrollHeight;
  }

  function speak(text) {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      if (typeof toast === "function") toast("Read-aloud is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text || ""));
    utterance.lang = "en-KE";
    utterance.rate = 1;
    utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
  }

  function addMessage(role, text) {
    const wrap = document.createElement("div");
    wrap.className = "ivy-message " + role;
    const bubble = document.createElement("div");
    bubble.className = "ivy-bubble";
    bubble.textContent = String(text || "");
    wrap.appendChild(bubble);
    const meta = document.createElement("div");
    meta.className = "ivy-message-meta";
    const label = document.createElement("span");
    label.textContent = role === "user" ? "You" : "Ivy";
    meta.appendChild(label);
    if (role === "assistant") {
      const read = document.createElement("button");
      read.className = "ivy-read-button";
      read.type = "button";
      read.textContent = "Read aloud";
      read.addEventListener("click", () => speak(text));
      meta.appendChild(read);
    }
    wrap.appendChild(meta);
    messages.appendChild(wrap);
    scrollToBottom();
    if (role === "assistant" && readResponsesAloud) speak(text);
    return wrap;
  }

  function addTyping() {
    const item = document.createElement("div");
    item.className = "ivy-typing";
    item.innerHTML = "<i></i><i></i><i></i>";
    messages.appendChild(item);
    scrollToBottom();
    return item;
  }

  function setBusy(value) {
    busy = value;
    sendButton.disabled = value;
    input.disabled = value;
    sendButton.textContent = value ? "…" : "➤";
  }

  async function invoke(body) {
    const { data, error } = await supabase.functions.invoke("ivy-assistant", { body });
    if (error) {
      let message = error.message || "I could not complete that request.";
      try {
        const detail = await error.context?.json?.();
        if (detail?.message) message = detail.message;
      } catch (_) {}
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.message || data.error);
    return data;
  }

  function addApprovalCard(action) {
    const card = document.createElement("div");
    card.className = "ivy-pending";
    card.dataset.actionId = action.id;
    const title = document.createElement("strong");
    title.textContent = "Approval required";
    const summary = document.createElement("p");
    summary.textContent = action.summary || "Ivy has prepared an admin change.";
    const expires = document.createElement("small");
    expires.textContent = "Expires " + new Date(action.expires_at).toLocaleTimeString();
    const buttons = document.createElement("div");
    buttons.className = "ivy-pending-actions";
    const approve = document.createElement("button");
    approve.type = "button";
    approve.className = "approve";
    approve.textContent = "Approve change";
    const reject = document.createElement("button");
    reject.type = "button";
    reject.textContent = "Reject";
    approve.addEventListener("click", () => handleApproval(action, "approve", card));
    reject.addEventListener("click", () => handleApproval(action, "reject", card));
    buttons.append(approve, reject);
    card.append(title, summary, expires, buttons);
    messages.appendChild(card);
    scrollToBottom();
  }

  async function handleApproval(action, mode, card) {
    const buttons = Array.from(card.querySelectorAll("button"));
    buttons.forEach((button) => { button.disabled = true; });
    try {
      const result = await invoke({ mode, action_id: action.id });
      const status = mode === "approve" ? "Approved and completed" : "Rejected";
      card.querySelector("strong").textContent = status;
      card.querySelector("p").textContent = mode === "approve"
        ? (result.result?.summary || action.summary) + " The change was saved."
        : action.summary + " No change was made.";
      card.querySelector("small").textContent = mode === "approve" ? "Completed " + new Date().toLocaleTimeString() : "Rejected " + new Date().toLocaleTimeString();
      card.querySelector(".ivy-pending-actions").remove();
      addMessage("assistant", mode === "approve"
        ? "The approved change has been completed. I can refresh the dashboard records if needed."
        : "I rejected that request. No record was changed.");
      if (mode === "approve" && typeof window.VENUS_ADMIN_RELOAD_DATA === "function") {
        try { await window.VENUS_ADMIN_RELOAD_DATA(); } catch (_) {}
      }
    } catch (error) {
      card.querySelector("p").textContent = error.message || "I could not process this approval.";
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  async function sendMessage(value) {
    const text = String(value || "").trim();
    if (!text || busy) return;
    input.value = "";
    hints.hidden = true;
    conversation.push({ role: "user", content: text });
    while (conversation.length > 20) conversation.shift();
    addMessage("user", text);
    setBusy(true);
    const typing = addTyping();
    try {
      const data = await invoke({ mode: "chat", messages: conversation });
      typing.remove();
      const reply = String(data.reply || "I’m ready. What would you like me to work on?");
      conversation.push({ role: "assistant", content: reply });
      while (conversation.length > 20) conversation.shift();
      addMessage("assistant", reply);
      (data.pending_actions || []).forEach(addApprovalCard);
      (data.navigation || []).forEach((item) => {
        if (typeof window.VENUS_ADMIN_NAVIGATE === "function") window.VENUS_ADMIN_NAVIGATE(item.section);
      });
    } catch (error) {
      typing.remove();
      const message = error.message || "I could not connect to the Ivy service. Please try again.";
      addMessage("assistant", message);
      conversation.push({ role: "assistant", content: message });
    } finally {
      setBusy(false);
      input.focus();
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void sendMessage(input.value);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  hints.addEventListener("click", (event) => {
    const button = event.target.closest("[data-prompt]");
    if (button) void sendMessage(button.dataset.prompt);
  });
  root.querySelector("#ivy-auto-read").addEventListener("change", (event) => {
    readResponsesAloud = event.target.checked;
    if (readResponsesAloud && typeof toast === "function") toast("Ivy read-aloud enabled.");
  });
  root.querySelector("#ivy-stop-read").addEventListener("click", () => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  });
  root.querySelector("#ivy-new-chat").addEventListener("click", () => {
    conversation.length = 0;
    messages.replaceChildren();
    hints.hidden = false;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    addMessage("assistant", "New conversation started. I’m Ivy, your Venus admin co-founder assistant. What should we tackle?");
  });

  addMessage("assistant", "Hello, Mr. Pruden. I’m Ivy, your Venus admin co-founder assistant. I can review applications, messages, jobs, contracts and business activity; navigate your dashboard; prepare meeting updates; and draft admin changes for your approval. I will never apply a change until you approve it.");
})();
