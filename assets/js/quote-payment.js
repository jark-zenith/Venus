(() => {
  "use strict";
  const state = document.querySelector("#payment-state");
  const summary = document.querySelector("#payment-summary");
  const actions = document.querySelector("#payment-actions");
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token") || "";
  const callbackReference = params.get("reference") || params.get("trxref") || "";
  let activeReference = callbackReference;
  const config = window.VENUS_SUPABASE_CONFIG;
  const labels = {
    deposit: "40% deposit before work begins",
    completion: "40% when the project is completed",
    handover: "20% after you receive the service"
  };

  const setState = (message, kind = "") => {
    state.className = "payment-state" + (kind ? " " + kind : "");
    state.textContent = message;
  };
  const call = async (functionName, body) => {
    if (!config?.url || !config?.publishableKey) throw new Error("Venus payment configuration is unavailable.");
    const response = await fetch(config.url + "/functions/v1/" + functionName, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + config.publishableKey },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok && response.status !== 202 && response.status !== 402 && data.status !== "review_required") throw new Error(data.message || data.error || "The payment service could not complete this request.");
    return { data, status: response.status };
  };
  const showSummary = (amount, stage, percentage) => {
    if (!amount) return;
    summary.hidden = false;
    summary.innerHTML = '<span>Payment milestone</span><b>' + (labels[stage] || "Service payment") + '</b><span>Amount due</span><strong>KES ' + Number(amount).toLocaleString("en-KE") + '</strong><small>' + Number(percentage || 0) + '% of the accepted quote · Checkout currency KES</small>';
  };
  const showRetry = (label = "Check payment status", handler = verifyPayment) => {
    actions.innerHTML = "";
    const button = document.createElement("button");
    button.type = "button"; button.className = "page-button"; button.textContent = label;
    button.addEventListener("click", () => void handler());
    actions.appendChild(button);
  };

  function showPaymentOptions() {
    const wrap = document.createElement("div"); wrap.className = "quote-payment-options";
    const phoneLabel = document.createElement("label"); phoneLabel.textContent = "M-Pesa phone number"; phoneLabel.htmlFor = "quote-mpesa-phone";
    const phone = document.createElement("input"); phone.id = "quote-mpesa-phone"; phone.className = "page-input";
    phone.type = "tel"; phone.inputMode = "tel"; phone.autocomplete = "tel"; phone.placeholder = "0712345678";
    const note = document.createElement("small"); note.textContent = "Venus accepts M-Pesa only for new payments. Enter the Kenyan number that should receive the STK PIN prompt. Never share your PIN with Venus.";
    const button = document.createElement("button"); button.type = "button"; button.className = "page-button"; button.textContent = "Send M-Pesa prompt";
    button.addEventListener("click", () => void startCheckout(phone.value));
    wrap.append(phoneLabel, phone, note, button); actions.appendChild(wrap);
  }

  async function verifyPayment() {
    if (!activeReference) { showPaymentOptions(); return; }
    setState("Checking the payment confirmation…"); actions.innerHTML = "";
    try {
      const { data, status } = await call("service-quote-verify", { token, reference: activeReference });
      showSummary(data.amount_kes, data.stage, data.percentage);
      if (data.status === "paid") { setState("Payment confirmed. Thank you — Venus has recorded this milestone.", "success"); return; }
      if (data.status === "failed") { setState(data.message || "The payment was not completed. You can try again using this secure link.", "error"); showRetry("Choose payment method", showPaymentOptions); return; }
      if (data.status === "review_required") { setState("The payment details need a manual check. Please contact Venus before trying again.", "error"); return; }
      setState(status === 202 ? (data.message || "Your M-Pesa payment is still being confirmed. Check again shortly.") : "Payment is not yet confirmed.");
      showRetry("Check payment status", verifyPayment);
    } catch (error) { setState(error.message || "We could not verify this payment yet.", "error"); showRetry("Check payment status", verifyPayment); }
  }

  async function startCheckout(phone = "") {
    if (!token) { setState("This payment link is incomplete. Please ask Venus for a new payment link.", "error"); return; }
    setState("Preparing your M-Pesa prompt…"); actions.innerHTML = "";
    try {
      const { data } = await call("service-quote-checkout", { token, phone });
      if (data.status === "paid") { setState("This installment has already been paid.", "success"); return; }
      showSummary(data.amount_kes, data.stage, data.percentage);
      if (data.status === "pending" && data.provider === "mpesa" && data.reference) {
        activeReference = data.reference;
        setState(data.message || "M-Pesa prompt sent. Enter your PIN on your phone.");
        showRetry("Check payment status", verifyPayment);
        return;
      }
      setState("The payment request is not ready. Please check the message and contact Venus if it requires manual review.", "error");
      showRetry("Check payment status", verifyPayment);
    } catch (error) {
      const message = error.message || "Could not prepare the payment.";
      const providerMessages = {
        mpesa_initialization_failed: "Safaricom could not start the M-Pesa prompt. No payment was taken. Check the number and try again.",
        mpesa_provider_disabled: "M-Pesa is paused in Venus Admin. Contact Venus.",
        mpesa_transaction_limit_exceeded: "This milestone exceeds the KSh 250,000 M-Pesa limit. Contact Venus to arrange an approved split.",
        legacy_payment_requires_review: "An older payment attempt is still pending. Contact Venus to reconcile it before starting a new M-Pesa payment."
      };
      if (providerMessages[message]) setState(providerMessages[message], "error");
      else if (message === "payment_link_expired") setState("This payment link has expired. Please ask Venus for a new secure payment link.", "error");
      else if (message === "payment_review_required") setState("This transaction needs a manual check. Please contact Venus before retrying or making another payment.", "error");
      else setState(message, "error");
      showRetry("Check payment status", verifyPayment);
    }
  }

  if (!token) setState("This payment link is incomplete. Please ask Venus for a new payment link.", "error");
  else if (callbackReference) void verifyPayment();
  else showPaymentOptions();
})();
