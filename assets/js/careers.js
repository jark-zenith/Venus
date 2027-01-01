(() => {
  "use strict";

  const config = window.VENUS_SUPABASE_CONFIG;
  const message = document.getElementById("careers-message");
  const authSection = document.getElementById("careers-auth");
  const signedInSection = document.getElementById("careers-signed-in");
  const authForm = document.getElementById("careers-auth-form");
  const applicationForm = document.getElementById("careers-application-form");
  const authSubmit = document.getElementById("careers-auth-submit");
  const googleButton = document.getElementById("careers-google");
  const nameFields = document.getElementById("careers-name-fields");
  const confirmWrap = document.getElementById("careers-confirm-wrap");
  const consentWrap = document.getElementById("careers-consent-wrap");
  const roleType = applicationForm.elements.application_type;
  const roleSelect = applicationForm.elements.role_slug;
  const managementConsent = document.getElementById("careers-management-consent");
  const timezoneField = applicationForm.elements.preferred_meeting_timezone;
  const dateField = applicationForm.elements.meeting_date;
  const timeField = applicationForm.elements.meeting_time;
  const applyButton = document.getElementById("careers-apply-submit");
  const computerOwnership = applicationForm.elements.computer_ownership_acknowledgement;
  const computerOwnershipPrefix = "Computer ownership: Applicant confirms personal ownership of a laptop or desktop computer.\n\n";

  if (!config?.url || !config?.publishableKey || !window.supabase?.createClient) {
    showMessage("The Venus careers service could not be loaded. Please refresh or contact Venus support.");
    return;
  }

  // Share Venus's persistent auth client with the rest of the site.
  const sb = window.getVenusSupabaseClient();

  const roles = {
    management: [
      ["operations-administration-manager", "Operations & Administration Manager"],
      ["business-development-partnerships-manager", "Business Development & Partnerships Manager"],
      ["project-delivery-manager", "Project Delivery Manager"],
      ["marketing-communications-manager", "Marketing & Communications Manager"],
      ["people-talent-manager", "People & Talent Manager"]
    ],
    freelancer: [
      ["web-developer", "Web Developer"],
      ["graphic-brand-designer", "Graphic & Brand Designer"],
      ["video-editor-content-creator", "Video Editor & Content Creator"],
      ["ai-automation-specialist", "AI & Automation Specialist"],
      ["digital-marketing-specialist", "Digital Marketing Specialist"],
      ["ui-ux-designer", "UI/UX Designer"],
      ["mobile-app-developer", "Mobile App Developer"],
      ["content-writer", "Content Writer"],
      ["it-technical-support", "IT & Technical Support"]
    ]
  };

  let authMode = "signup";
  let currentUser = null;
  let loadedApplications = [];

  function showMessage(text, isError = false) {
    message.textContent = text || "";
    message.classList.toggle("visible", Boolean(text));
    message.setAttribute("data-error", String(isError));
  }

  function setAuthMode(mode) {
    authMode = mode;
    const signup = mode === "signup";
    document.querySelectorAll("[data-auth-mode]").forEach((button) => {
      const active = button.dataset.authMode === mode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    nameFields.hidden = !signup;
    confirmWrap.hidden = !signup;
    consentWrap.hidden = !signup;
    authForm.elements.first_name.required = signup;
    authForm.elements.last_name.required = signup;
    authForm.elements.password_confirm.required = signup;
    authForm.elements.consent.required = signup;
    authForm.elements.first_name.disabled = !signup;
    authForm.elements.last_name.disabled = !signup;
    authForm.elements.password_confirm.disabled = !signup;
    authForm.elements.consent.disabled = !signup;
    authForm.elements.password.autocomplete = signup ? "new-password" : "current-password";
    authSubmit.textContent = signup ? "Create Venus account →" : "Sign in to Venus →";
    showMessage("");
  }

  function localDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return year + "-" + month + "-" + day;
  }

  function setMeetingDefaults() {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    timezoneField.value = detected || "Africa/Nairobi";
    dateField.min = localDateString();
  }

  function updateRoleOptions() {
    const type = roleType.value;
    roleSelect.replaceChildren();
    roles[type].forEach(([slug, title]) => {
      const option = document.createElement("option");
      option.value = slug;
      option.textContent = title;
      roleSelect.appendChild(option);
    });
    const management = type === "management";
    managementConsent.hidden = !management;
    managementConsent.querySelector("input").required = management;
    managementConsent.querySelector("input").checked = false;
    document.getElementById("careers-compensation-note").textContent = management
      ? "This is an early-stage, currently unpaid management collaboration opportunity. Responsibilities, time commitment and any future arrangements will be discussed before you commit."
      : "Project compensation, deliverables and payment terms will be discussed and agreed before work begins.";
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function safeHttpUrl(value) {
    try {
      const url = new URL(String(value ?? ""), "https://venuswork.co.ke");
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch {
      return "";
    }
  }

  function formatMeeting(value, timezone) {
    if (!value) return "Not confirmed";
    try {
      return new Intl.DateTimeFormat("en-KE", {
        dateStyle: "medium", timeStyle: "short", timeZone: timezone || "Africa/Nairobi"
      }).format(new Date(value)) + " (" + (timezone || "timezone not specified") + ")";
    } catch {
      return new Date(value).toLocaleString();
    }
  }

  function statusCard(application) {
    const canReschedule = ["requested", "rescheduled"].includes(application.meeting_status)
      && !["accepted", "rejected"].includes(application.application_status);
    const confirmed = ["confirmed", "completed"].includes(application.meeting_status);
    return '<article class="career-application-card">' +
      '<h4>' + escapeHtml(application.role_title) + '</h4>' +
      '<p>Submitted ' + escapeHtml(new Date(application.submitted_at).toLocaleDateString()) + '</p>' +
      '<div class="career-status-line"><span class="career-status-pill">Application: ' + escapeHtml(application.application_status.replaceAll("_", " ")) + '</span>' +
      '<span class="career-status-pill">Meeting: ' + escapeHtml(application.meeting_status.replaceAll("_", " ")) + '</span></div>' +
      '<p>Preferred time: ' + escapeHtml(formatMeeting(application.preferred_meeting_at, application.preferred_meeting_timezone)) + '</p>' +
      (confirmed ? '<p>Confirmed time: ' + escapeHtml(formatMeeting(application.confirmed_meeting_at, application.preferred_meeting_timezone)) + '</p>' : '') +
      (safeHttpUrl(application.meeting_link) ? '<p><a href="' + escapeHtml(safeHttpUrl(application.meeting_link)) + '" target="_blank" rel="noopener noreferrer">Open virtual meeting</a></p>' : '') +
      (application.founder_note ? '<p>Founder update: ' + escapeHtml(application.founder_note) + '</p>' : '') +
      (canReschedule ? '<p>Your preferred time is a request. A founder will confirm or propose another time.</p>' : '') +
      '</article>';
  }

  async function loadApplications() {
    const list = document.getElementById("careers-applications-list");
    list.innerHTML = '<p class="careers-auth-footnote">Loading your applications…</p>';
    const { data, error } = await sb.from("career_applications")
      .select("id,application_type,role_title,application_status,meeting_status,preferred_meeting_at,preferred_meeting_timezone,confirmed_meeting_at,meeting_link,founder_note,submitted_at")
      .eq("user_id", currentUser.id)
      .order("submitted_at", { ascending: false });
    if (error) {
      list.innerHTML = "";
      showMessage("Your account is signed in, but applications could not be loaded. " + error.message, true);
      return;
    }
    loadedApplications = data || [];
    list.innerHTML = loadedApplications.length
      ? '<h3>Your applications</h3>' + loadedApplications.map(statusCard).join("")
      : '<p class="careers-auth-footnote">You have not submitted a Careers application yet.</p>';
  }

  async function saveConsents(userId) {
    let pending = false;
    try { pending = localStorage.getItem("venus_careers_consent_pending") === "1"; } catch (_) {}
    if (!pending || !userId) return;
    const rows = ["terms", "privacy"].map((doc) => ({
      user_id: userId, doc, version: "2026-12-05"
    }));
    const { error } = await sb.from("consents").upsert(rows, {
      onConflict: "user_id,doc,version", ignoreDuplicates: true
    });
    if (!error) {
      try { localStorage.removeItem("venus_careers_consent_pending"); } catch (_) {}
    } else {
      console.error("Venus Careers consent could not be recorded:", error);
    }
  }

  async function handleSession(session) {
    if (!session?.user) {
      currentUser = null;
      authSection.hidden = false;
      signedInSection.hidden = true;
      return;
    }
    currentUser = session.user;
    authSection.hidden = true;
    signedInSection.hidden = false;
    document.getElementById("careers-user-email").textContent = currentUser.email || "Venus account";
    await saveConsents(currentUser.id);

    let googleSignup = false;
    try {
      googleSignup = sessionStorage.getItem("venus_careers_google_signup") === "1";
    } catch (_) {}
    if (googleSignup && currentUser.app_metadata?.provider === "google") {
      try {
        const { data: profile, error: profileError } = await sb.from("profiles")
          .select("account_type").eq("id", currentUser.id).single();
        if (profileError) throw profileError;
        if (!profile.account_type) {
          const { error } = await sb.rpc("submit_venus_team_application");
          if (error) throw error;
        }
        sessionStorage.removeItem("venus_careers_google_signup");
      } catch (error) {
        showMessage("Your Venus sign-in succeeded, but team onboarding needs attention: " + error.message, true);
      }
    }
    await loadApplications();
  }

  async function submitApplication(event) {
    event.preventDefault();
    if (!currentUser) {
      showMessage("Sign in to your Venus account before applying.", true);
      return;
    }
    if (!computerOwnership.checked) {
      showMessage("Please confirm that you personally own a laptop or desktop computer before applying.", true);
      computerOwnership.focus();
      return;
    }
    if (roleType.value === "management" && !managementConsent.querySelector("input").checked) {
      showMessage("Please acknowledge the unpaid early-stage management collaboration terms.", true);
      return;
    }
    const localMeeting = new Date(dateField.value + "T" + timeField.value + ":00");
    if (!dateField.value || !timeField.value || Number.isNaN(localMeeting.getTime()) || localMeeting.getTime() <= Date.now()) {
      showMessage("Choose a future meeting date and time.", true);
      return;
    }

    const selectedRole = roles[roleType.value].find(([slug]) => slug === roleSelect.value);
    if (!selectedRole) {
      showMessage("Choose a valid Venus opportunity.", true);
      return;
    }
    const data = new FormData(applicationForm);
    const portfolio = String(data.get("portfolio_url") || "").trim();
    if (portfolio && !/^https:\/\//i.test(portfolio)) {
      showMessage("Portfolio links must start with https://.", true);
      return;
    }

    applyButton.disabled = true;
    applyButton.textContent = "Submitting…";
    showMessage("");
    const payload = {
      user_id: currentUser.id,
      application_type: roleType.value,
      role_slug: selectedRole[0],
      role_title: selectedRole[1],
      experience_summary: computerOwnershipPrefix + String(data.get("experience_summary") || "").trim(),
      portfolio_url: portfolio || null,
      expected_compensation: String(data.get("expected_compensation") || "").trim() || null,
      preferred_meeting_at: localMeeting.toISOString(),
      preferred_meeting_timezone: timezoneField.value,
      applicant_note: String(data.get("applicant_note") || "").trim() || null
    };

    try {
      const { error } = await sb.from("career_applications").insert(payload);
      if (error) throw error;
      applicationForm.reset();
      setMeetingDefaults();
      updateRoleOptions();
      showMessage("Application submitted. Your meeting time is a request; a Venus founder will confirm or suggest another time.");
      await loadApplications();
    } catch (error) {
      showMessage("Your application could not be submitted: " + (error.message || "Please try again."), true);
    } finally {
      applyButton.disabled = false;
      applyButton.innerHTML = 'Submit application &amp; request meeting <span aria-hidden="true">→</span>';
    }
  }

  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.addEventListener("click", () => setAuthMode(button.dataset.authMode));
  });

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!authForm.reportValidity()) return;
    const data = new FormData(authForm);
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    authSubmit.disabled = true;
    showMessage("");
    try {
      if (authMode === "signup") {
        if (password !== data.get("password_confirm")) throw new Error("Your passwords do not match.");
        if (!data.get("consent")) throw new Error("Please agree to the Terms & Conditions and Privacy Policy.");
        try { localStorage.setItem("venus_careers_consent_pending", "1"); } catch (_) {}
        const { data: result, error } = await sb.auth.signUp({
          email,
          password,
          options: {
            data: {
              first_name: String(data.get("first_name") || "").trim(),
              last_name: String(data.get("last_name") || "").trim(),
              account_type: "team_applicant"
            },
            emailRedirectTo: window.location.origin + "/pages/careers"
          }
        });
        if (error) throw error;
        if (result.session) {
          await handleSession(result.session);
          showMessage("Your Venus account is ready. Complete your application below.");
        } else {
          showMessage("Your Venus account has been created. Check your email to verify it, then return here to apply.");
        }
      } else {
        const { data: result, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await handleSession(result.session);
        showMessage("Welcome back. Your Venus account is ready to use.");
      }
    } catch (error) {
      showMessage(error.message || "Your account request could not be completed.", true);
    } finally {
      authSubmit.disabled = false;
      authSubmit.textContent = authMode === "signup" ? "Create Venus account →" : "Sign in to Venus →";
    }
  });

  googleButton.addEventListener("click", async () => {
    if (authMode === "signup") {
      if (!authForm.elements.consent.checked) {
        showMessage("Please agree to the Terms & Conditions and Privacy Policy first.", true);
        return;
      }
      try {
        sessionStorage.setItem("venus_careers_google_signup", "1");
        localStorage.setItem("venus_careers_consent_pending", "1");
      } catch (_) {}
    }
    googleButton.disabled = true;
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin + "/pages/careers",
          queryParams: { prompt: "select_account" }
        }
      });
      if (error) throw error;
    } catch (error) {
      googleButton.disabled = false;
      showMessage(error.message || "Google sign-in could not be started.", true);
    }
  });

  document.getElementById("careers-signout").addEventListener("click", async () => {
    const { error } = await sb.auth.signOut();
    if (error) {
      showMessage("Could not sign out: " + error.message, true);
      return;
    }
    currentUser = null;
    authSection.hidden = false;
    signedInSection.hidden = true;
    setAuthMode("login");
    showMessage("You have signed out of Venus.");
  });

  document.querySelectorAll("[data-career-role]").forEach((button) => {
    button.addEventListener("click", () => {
      roleType.value = button.dataset.careerType;
      updateRoleOptions();
      roleSelect.value = button.dataset.careerRole;
      document.getElementById("careers-portal").scrollIntoView({ behavior: "smooth", block: "start" });
      if (!currentUser) {
        setAuthMode("signup");
        showMessage("Create or sign in to your Venus account, then complete your application for the selected role.");
      } else {
        applicationForm.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });

  roleType.addEventListener("change", updateRoleOptions);
  applicationForm.addEventListener("submit", submitApplication);

  sb.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => { void handleSession(session); }, 0);
  });

  setMeetingDefaults();
  updateRoleOptions();
  setAuthMode("signup");
  sb.auth.getSession().then(({ data, error }) => {
    if (error) {
      showMessage("Could not restore your Venus session: " + error.message, true);
      return;
    }
    void handleSession(data.session);
  }).catch((error) => {
    showMessage("Could not restore your Venus session: " + error.message, true);
  });
})();
