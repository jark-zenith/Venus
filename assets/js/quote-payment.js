(() => {
  "use strict";
  const state = document.querySelector("#payment-state");
  const summary = document.querySelector("#payment-summary");
  const actions = document.querySelector("#payment-actions");
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token") || "";
  const reference = params.get("reference") || params.get("trxref") || "";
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
      headers: {
        "Content-Type": "application/json",
        apikey: config.publishableKey,
        Authorization: "Bearer " + config.publishableKey
      },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok && response.status !== 202 && response.status !== 402 && data.status !== "review_required") throw new Error(data.error || "The payment service could not complete this request.");
    return { data, status: response.status };
  };
  const showSummary = (amount, stage, percentage) => {
    if (!amount) return;
    summary.hidden = false;
    summary.innerHTML = '<span>Payment milestone</span><b>' + (labels[stage] || "Service payment") + '</b><span>Amount due</span><strong>KES ' + Number(amount).toLocaleString("en-KE") + '</strong><small>' + Number(percentage || 0) + '% of the accepted quote · Checkout currency KES</small>';
  };
  const showRetry = (label = "Try payment again", handler = startCheckout) => {
    actions.innerHTML = "";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "page-button";
    button.textContent = label;
    button.addEventListener("click", () => void handler());
    actions.appendChild(button);
  };

  async function verifyPayment() {
    setState("Checking the Paystack transaction…");
    actions.innerHTML = "";
    try {
      const { data, status } = await call("service-quote-verify", { token, reference });
      showSummary(data.amount_kes, data.stage, data.percentage);
      if (data.status === "paid") {
        setState("Payment confirmed. Thank you — Venus has recorded this milestone.", "success");
        return;
      }
      if (data.status === "failed") {
        setState("Paystack did not confirm this payment. You can try again using the same secure link.", "error");
        showRetry();
        return;
      }
      if (data.status === "review_required") {
        setState("The payment details need a manual check. Please contact Venus before trying again.", "error");
        return;
      }
      setState(status === 202 ? "Your payment is still being confirmed. Please check again shortly." : "Payment is not yet confirmed.");
      showRetry("Check payment status", verifyPayment);
    } catch (error) {
      setState(error.message || "We could not verify this payment yet.", "error");
      showRetry("Check payment status", verifyPayment);
    }
  }

  async function startCheckout() {
    if (!token) {
      setState("This payment link is incomplete. Please ask Venus for a new payment link.", "error");
      return;
    }
    setState("Preparing secure Paystack checkout…");
    actions.innerHTML = "";
    try {
      const { data } = await call("service-quote-checkout", { token });
      if (data.status === "paid") {
        setState("This installment has already been paid.", "success");
        return;
      }
      showSummary(data.amount_kes, data.stage, data.percentage);
      if (data.authorization_url) {
        setState("Redirecting you to Paystack…");
        window.location.assign(data.authorization_url);
        return;
      }
      setState("Paystack has not returned a checkout link. Please try again or contact Venus.", "error");
      showRetry();
    } catch (error) {
      const message = error.message || "Could not prepare the payment.";
      const providerMessages = {
        paystack_initialization_failed: "Paystack could not start this test checkout. No payment was taken. Venus must reactivate its Paystack test integration before this milestone can be paid.",
        paystack_test_mode_not_configured: "Venus Paystack test credentials are unavailable. No payment was taken.",
      };
      if (providerMessages[message]) {
        setState(providerMessages[message], "error");
        return;
      }
      if (message === "payment_link_expired") {
        setState("This payment link has expired. Please ask Venus for a new secure payment link.", "error");
        return;
      }
      if (message === "payment_review_required") {
        setState("This transaction needs a manual check. Please contact Venus before retrying or making another payment.", "error");
        return;
      }
      setState(message === "payment_not_configured"
        ? "Venus is finishing its payment-provider setup. Please contact Venus; do not send money through another link."
        : message, "error");
      if (message !== "payment_not_configured") showRetry();
    }
  }

  if (!token) {
    setState("This payment link is incomplete. Please ask Venus for a new payment link.", "error");
  } else if (reference) {
    void verifyPayment();
  } else {
    void startCheckout();
  }
})();
