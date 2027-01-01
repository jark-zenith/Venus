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
  const MPESA_LIMIT_KES = 250000;
  const labels = {
    deposit: "40% deposit before work begins",
    completion: "40% when the project is completed",
    handover: "20% after you receive the service"
  };

  const setState = (message, kind = "") => {
    state.className = "payment-state" + (kind ? " " + kind : "");
    state.textContent = message;
  };
  const kenyanPhone = (input) => {
    const digits = String(input || "").replace(/[^0-9]/g, "");
    if (/^254[17]\d{8}$/.test(digits)) return "0" + digits.slice(3);
    if (/^0[17]\d{8}$/.test(digits)) return digits;
    if (/^[17]\d{8}$/.test(digits)) return "0" + digits;
    return "";
  };
  const call = async (functionName, body) => {
    if (!config?.url || !config?.publishableKey) throw new Error("Venus payment configuration is unavailable.");
    const response = await fetch(config.url + "/functions/v1/" + functionName, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: config.publishableKey, Authorization: "Bearer " + config.publishableKey },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    return { data, status: response.status, ok: response.ok };
  };
  const showSummary = (amount, stage, percentage) => {
    if (!amount) return;
    summary.hidden = false;
    summary.innerHTML = '<span>Payment milestone</span><b>' + (labels[stage] || "Service payment") + '</b><span>Amount due</span><strong>KES ' + Number(amount).toLocaleString("en-KE") + '</strong><small>' + Number(percentage || 0) + '% of the accepted quote · Checkout currency KES · Payment link valid 7 days</small>';
  };
  const clearActions = () => { actions.innerHTML = ""; };
  const showRetry = (label = "Check payment status", handler = verifyPayment) => {
    clearActions();
    const button = document.createElement("button");
    button.type = "button"; button.className = "page-button"; button.textContent = label;
    button.addEventListener("click", () => void handler());
    actions.appendChild(button);
  };
  const friendlyError = (data, fallback) => {
    const code = String(data?.error || data?.message || "");
    const providerMessages = {
      mpesa_initialization_failed: data?.message || "Safaricom could not start the M-Pesa prompt. No payment was taken. Check the number and try again.",
      mpesa_provider_disabled: "M-Pesa is paused in Venus Admin. Contact Venus.",
      mpesa_transaction_limit_exceeded: "This milestone exceeds the KES 250,000 M-Pesa limit. Venus does not split a milestone automatically. Contact Venus so we can send split payment links that stay within the limit.",
      legacy_payment_requires_review: "An older payment attempt is still pending. Contact Venus to reconcile it before starting a new M-Pesa payment.",
      payment_link_expired: "This payment link has expired. Please ask Venus for a new secure payment link.",
      invalid_or_expired_payment_link: "This payment link is invalid or has expired. Please ask Venus for a new secure payment link.",
      invalid_payment_link: "This payment link is invalid or has expired. Please ask Venus for a new secure payment link.",
      payment_review_required: "This transaction needs a manual check. Please contact Venus before retrying or making another payment.",
      invalid_mpesa_phone: data?.message || "Enter the Kenyan M-Pesa number that should receive the STK prompt.",
      quote_not_payable: "This quotation is no longer payable. Contact Venus.",
      quote_not_accepted: "This quotation has not been accepted yet. Contact Venus.",
      milestone_not_payable: "This milestone is not ready for payment. Contact Venus.",
      checkout_initializing: data?.message || "A payment request is already being prepared. Retry shortly."
    };
    return providerMessages[code] || data?.message || fallback;
  };

  function showPaymentOptions() {
    clearActions();
    const wrap = document.createElement("div"); wrap.className = "quote-payment-options";
    const phoneLabel = document.createElement("label"); phoneLabel.textContent = "M-Pesa phone number"; phoneLabel.htmlFor = "quote-mpesa-phone";
    const phone = document.createElement("input"); phone.id = "quote-mpesa-phone"; phone.className = "page-input";
    phone.type = "tel"; phone.inputMode = "tel"; phone.autocomplete = "tel"; phone.placeholder = "0712345678";
    const note = document.createElement("small"); note.textContent = "Venus accepts M-Pesa only for new payments. Enter the Kenyan number that should receive the STK PIN prompt. Never share your PIN with Venus.";
    const button = document.createElement("button"); button.type = "button"; button.className = "page-button"; button.textContent = "Send M-Pesa prompt";
    button.addEventListener("click", () => void startCheckout(phone.value));
    wrap.append(phoneLabel, phone, note, button); actions.appendChild(wrap);
  }

  function showLimitSplit(amount) {
    const formatted = Number(amount || 0).toLocaleString("en-KE");
    setState("This milestone is KES " + formatted + ", which is above the M-Pesa limit of KES 250,000 per transaction. Venus does not split a milestone automatically. Contact Venus so we can send split payment links that stay within the limit.", "error");
    clearActions();
  }

  async function inspectLink() {
    setState("Checking your payment link…");
    clearActions();
    try {
      const { data, status } = await call("service-quote-checkout", { token, inspect: true });
      if (status === 410 || data.error === "payment_link_expired") {
        setState("This payment link has expired. Please ask Venus for a new secure payment link.", "error");
        return;
      }
      if (status === 404 || data.error === "invalid_or_expired_payment_link" || data.error === "invalid_payment_link") {
        setState("This payment link is invalid or has expired. Please ask Venus for a new secure payment link.", "error");
        return;
      }
      showSummary(data.amount_kes, data.stage, data.percentage);
      if (data.status === "paid") { setState("This installment has already been paid.", "success"); return; }
      if (data.status === "review_required" || data.error === "payment_review_required") {
        setState("This transaction needs a manual check. Please contact Venus before retrying or making another payment.", "error");
        return;
      }
      if (Number(data.amount_kes) > MPESA_LIMIT_KES || data.error === "mpesa_transaction_limit_exceeded") {
        showLimitSplit(data.amount_kes);
        return;
      }
      if (data.status === "pending") {
        if (data.reference) activeReference = data.reference;
        setState(data.message || "An M-Pesa prompt is already active. Check payment status before starting another.");
        if (activeReference) showRetry("Check payment status", verifyPayment);
        return;
      }
      if (data.status === "failed") {
        setState(data.message || "The previous M-Pesa prompt was cancelled or not completed. You can try again using this secure link.", "error");
        showPaymentOptions();
        return;
      }
      if (data.error === "invalid_mpesa_phone") {
        setState("Enter the Kenyan M-Pesa number that should receive the STK prompt.");
        showPaymentOptions();
        return;
      }
      if (data.error) {
        setState(friendlyError(data, "This payment link could not be opened. Contact Venus."), "error");
        return;
      }
      setState("Enter the Kenyan M-Pesa number that should receive the STK prompt.");
      showPaymentOptions();
    } catch (error) {
      setState(error.message || "We could not check this payment link.", "error");
    }
  }

  async function verifyPayment() {
    if (!activeReference) { showPaymentOptions(); return; }
    setState("Checking the payment confirmation…"); clearActions();
    try {
      const { data, status } = await call("service-quote-verify", { token, reference: activeReference });
      showSummary(data.amount_kes, data.stage, data.percentage);
      if (data.status === "paid") { setState("Payment confirmed. Thank you — Venus has recorded this milestone.", "success"); return; }
      if (data.status === "failed") {
        setState(data.message || "The M-Pesa prompt was cancelled or not completed. You can try again using this secure link.", "error");
        showRetry("Try M-Pesa again", showPaymentOptions);
        return;
      }
      if (data.status === "review_required") { setState("The payment details need a manual check. Please contact Venus before trying again.", "error"); return; }
      if (data.error) { setState(friendlyError(data, "We could not verify this payment yet."), "error"); showRetry("Check payment status", verifyPayment); return; }
      setState(status === 202 ? (data.message || "Your M-Pesa payment is still being confirmed. Check again shortly.") : "Payment is not yet confirmed.");
      showRetry("Check payment status", verifyPayment);
    } catch (error) { setState(error.message || "We could not verify this payment yet.", "error"); showRetry("Check payment status", verifyPayment); }
  }

  async function startCheckout(phone = "") {
    if (!token) { setState("This payment link is incomplete. Please ask Venus for a new payment link.", "error"); return; }
    const normalized = kenyanPhone(phone);
    if (!normalized) {
      setState("Enter a valid Kenyan M-Pesa number, such as 0712345678.", "error");
      showPaymentOptions();
      const field = document.querySelector("#quote-mpesa-phone");
      if (field) field.value = phone;
      return;
    }
    setState("Preparing your M-Pesa prompt…"); clearActions();
    try {
      const { data, status } = await call("service-quote-checkout", { token, phone: normalized });
      if (data.status === "paid") { setState("This installment has already been paid.", "success"); return; }
      showSummary(data.amount_kes, data.stage, data.percentage);
      if (data.status === "pending" && data.provider === "mpesa" && data.reference) {
        activeReference = data.reference;
        setState(data.message || "M-Pesa prompt sent. Enter your PIN on your phone.");
        showRetry("Check payment status", verifyPayment);
        return;
      }
      if (status === 410 || data.error === "payment_link_expired") {
        setState("This payment link has expired. Please ask Venus for a new secure payment link.", "error");
        return;
      }
      if (data.error === "mpesa_transaction_limit_exceeded" || Number(data.amount_kes) > MPESA_LIMIT_KES) {
        showLimitSplit(data.amount_kes);
        return;
      }
      setState(friendlyError(data, "The payment request is not ready. Please check the message and contact Venus if it requires manual review."), "error");
      if (data.error === "invalid_mpesa_phone" || data.error === "mpesa_initialization_failed") showPaymentOptions();
      else if (activeReference) showRetry("Check payment status", verifyPayment);
      else showPaymentOptions();
    } catch (error) {
      setState(error.message || "Could not prepare the payment.", "error");
      showPaymentOptions();
    }
  }

  if (!token) setState("This payment link is incomplete. Please ask Venus for a new payment link.", "error");
  else if (callbackReference) void verifyPayment();
  else void inspectLink();
})();
