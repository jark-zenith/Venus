(() => {
  "use strict";
  const config = window.VENUS_SUPABASE_CONFIG;
  if (!config?.url || !config?.publishableKey || !window.supabase?.createClient) return;

  const sb = window.getVenusSupabaseClient();
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const safeHttpUrl = (value) => {
    try {
      const url = new URL(String(value ?? ""), "https://venuswork.co.ke");
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch {
      return "";
    }
  };
  const label = (value) => String(value || "").replaceAll("_", " ");
  const format = (value, timezone) => {
    if (!value) return "—";
    try {
      return new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: timezone || "Africa/Nairobi" }).format(new Date(value)) + " (" + (timezone || "timezone not specified") + ")";
    } catch {
      return new Date(value).toLocaleString();
    }
  };
  const localInputValue = (value) => {
    if (!value) return "";
    const date = new Date(value);
    const pad = (part) => String(part).padStart(2, "0");
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
  };

  NAV.push(["career-applications", "🗓", "Career applications"]);
  $("#nv").innerHTML = NAV.map((item) => '<button class="ni" data-n="' + esc(item[0]) + '"><span>' + item[1] + '</span><span class="lb">' + esc(item[2]) + '</span></button>').join("");

  const previousRenderer = window.VENUS_ADMIN_RENDER;
  window.VENUS_ADMIN_RENDER = (section, root) => {
    if (section === "career-applications") {
      void render(root);
      return true;
    }
    return previousRenderer ? previousRenderer(section, root) : false;
  };

  const searchInput = $("#q");
  const previousSearchHandler = searchInput.oninput;
  searchInput.oninput = function (event) {
    if (sec === "career-applications") {
      void render($("#v"));
      return;
    }
    if (previousSearchHandler) previousSearchHandler.call(this, event);
  };

  async function render(root) {
    root.innerHTML = '<div class="ch"><div><h1>Career applications</h1><div class="mu">Applications, founder meeting requests and compensation expectations.</div></div><span class="sp"></span><button class="b" id="career-refresh" type="button">Refresh</button></div><div class="cd"><p class="mu">Loading career applications…</p></div>';
    const { data, error } = await sb.from("career_applications")
      .select("id,user_id,applicant_email,application_type,role_title,experience_summary,portfolio_url,expected_compensation,preferred_meeting_at,preferred_meeting_timezone,meeting_status,confirmed_meeting_at,meeting_link,application_status,applicant_note,founder_note,submitted_at,profiles!career_applications_profile_id_fkey(first_name,last_name)")
      .order("submitted_at", { ascending: false })
      .limit(500);
    if (error) {
      root.innerHTML = '<div><h1>Career applications</h1></div><section class="cd"><p>Could not load career applications: ' + esc(error.message) + '</p></section>';
      return;
    }
    const query = ($("#q")?.value || "").trim().toLowerCase();
    const rows = (data || []).filter((item) => [
      item.applicant_email, item.role_title, item.application_type, item.application_status,
      item.meeting_status, item.profiles?.first_name, item.profiles?.last_name
    ].join(" ").toLowerCase().includes(query));
    const cards = rows.map((item) => {
      const name = [item.profiles?.first_name, item.profiles?.last_name].filter(Boolean).join(" ") || "Venus applicant";
      const eligibilityConfirmed = String(item.experience_summary || "").startsWith("Computer ownership: Applicant confirms personal ownership of a laptop or desktop computer.\n\n");
      const experienceText = eligibilityConfirmed ? item.experience_summary.slice(92) : item.experience_summary;
      const meetingTime = item.meeting_status === "confirmed" || item.meeting_status === "completed"
        ? item.confirmed_meeting_at : item.preferred_meeting_at;
      const editTime = item.meeting_status === "confirmed" || item.meeting_status === "completed"
        ? item.confirmed_meeting_at : item.preferred_meeting_at;
      return '<article class="cd" style="display:grid;gap:12px" data-career-card="' + esc(item.id) + '">' +
        '<div class="ch"><div><h2>' + esc(item.role_title) + '</h2><div class="mu">' + esc(name) + ' · ' + esc(item.applicant_email) + '</div><div class="mu">Submitted ' + esc(new Date(item.submitted_at).toLocaleString()) + ' · ' + esc(label(item.application_type)) + '</div></div><span class="sp"></span><span class="career-status-pill">' + esc(label(item.application_status)) + '</span></div>' +
        '<p><b>Computer ownership:</b> ' + (eligibilityConfirmed ? 'Confirmed at application submission' : 'Not recorded on this application') + '</p>' +
        '<div><b>Experience</b><p style="white-space:pre-wrap;margin:5px 0">' + esc(experienceText) + '</p></div>' +
        (safeHttpUrl(item.portfolio_url) ? '<p><b>Portfolio:</b> <a href="' + esc(safeHttpUrl(item.portfolio_url)) + '" target="_blank" rel="noopener noreferrer">' + esc(item.portfolio_url) + '</a></p>' : (item.portfolio_url ? '<p><b>Portfolio:</b> ' + esc(item.portfolio_url) + '</p>' : '')) +
        '<p><b>Expected compensation:</b> ' + esc(item.expected_compensation || "Not provided") + '</p>' +
        '<p><b>Applicant meeting preference:</b> ' + esc(format(item.preferred_meeting_at, item.preferred_meeting_timezone)) + '</p>' +
        '<p><b>Applicant note:</b> ' + esc(item.applicant_note || "None") + '</p>' +
        '<div class="admin-career-review" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">' +
          '<label>Application status<select data-field="application_status"><option value="pending">Pending</option><option value="under_review">Under review</option><option value="shortlisted">Shortlisted</option><option value="accepted">Accepted</option><option value="rejected">Rejected</option></select></label>' +
          '<label>Meeting status<select data-field="meeting_status"><option value="requested">Requested</option><option value="confirmed">Confirmed</option><option value="rescheduled">Rescheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>' +
          '<label style="grid-column:1/-1">Proposed / confirmed meeting time<input data-field="meeting_time" type="datetime-local" value="' + esc(localInputValue(editTime)) + '"></label>' +
          '<label style="grid-column:1/-1">Virtual meeting URL<input data-field="meeting_link" type="url" value="' + esc(item.meeting_link || '') + '" placeholder="https://"></label>' +
          '<label style="grid-column:1/-1">Founder note<textarea data-field="founder_note" rows="3" maxlength="2000">' + esc(item.founder_note || '') + '</textarea></label>' +
        '</div>' +
        '<p class="mu" style="font-size:12px">Current meeting state: ' + esc(label(item.meeting_status)) + (meetingTime ? ' · ' + esc(format(meetingTime, item.preferred_meeting_timezone)) : '') + '</p>' +
        '<div class="admin-actions"><button class="b p" type="button" data-career-save="' + esc(item.id) + '">Save review</button></div>' +
      '</article>';
    }).join("");
    root.innerHTML = '<div class="ch"><div><h1>Career applications</h1><div class="mu">' + rows.length + ' application(s) · Founder review only</div></div><span class="sp"></span><button class="b" id="career-refresh" type="button">Refresh</button></div>' +
      (rows.length ? '<section style="display:grid;gap:12px">' + cards + '</section>' : '<section class="cd"><p class="mu">' + ((data || []).length ? "No applications match your search." : "No career applications have been submitted yet.") + '</p></section>');
    (data || []).forEach((item) => {
      const card = $('[data-career-card="' + item.id + '"]', root);
      if (!card) return;
      $('[data-field="application_status"]', card).value = item.application_status;
      $('[data-field="meeting_status"]', card).value = item.meeting_status;
    });
  }

  document.addEventListener("click", async (event) => {
    const refresh = event.target.closest("#career-refresh");
    if (refresh) {
      refresh.disabled = true;
      await render($("#v"));
      return;
    }
    const save = event.target.closest("[data-career-save]");
    if (!save) return;
    const card = $('[data-career-card="' + save.dataset.careerSave + '"]');
    if (!card) return;
    const applicationStatus = $('[data-field="application_status"]', card).value;
    const meetingStatus = $('[data-field="meeting_status"]', card).value;
    const meetingTimeValue = $('[data-field="meeting_time"]', card).value;
    const meetingLink = $('[data-field="meeting_link"]', card).value.trim();
    const founderNote = $('[data-field="founder_note"]', card).value.trim();
    const parsedTime = meetingTimeValue ? new Date(meetingTimeValue) : null;
    if (["confirmed", "completed"].includes(meetingStatus)) {
      if (!parsedTime || Number.isNaN(parsedTime.getTime()) || !/^https:\/\//i.test(meetingLink)) {
        toast("To confirm a virtual meeting, provide a date/time and an https:// meeting link.");
        return;
      }
    }
    if (meetingStatus === "rescheduled" && (!parsedTime || Number.isNaN(parsedTime.getTime()))) {
      toast("Choose the proposed new meeting date and time.");
      return;
    }
    save.disabled = true;
    try {
      const { data: userResult, error: userError } = await sb.auth.getUser();
      if (userError || !userResult.user) throw userError || new Error("Administrator session expired.");
      const payload = {
        application_status: applicationStatus,
        meeting_status: meetingStatus,
        confirmed_meeting_at: ["confirmed", "completed"].includes(meetingStatus) ? parsedTime.toISOString() : null,
        meeting_link: meetingLink || null,
        founder_note: founderNote || null,
        reviewed_by: userResult.user.id
      };
      if (meetingStatus === "rescheduled") payload.preferred_meeting_at = parsedTime.toISOString();
      const { error } = await sb.from("career_applications").update(payload).eq("id", save.dataset.careerSave);
      if (error) throw error;
      toast("Career application updated.");
      await render($("#v"));
    } catch (error) {
      toast("Could not save career review: " + (error.message || "Please try again."));
      save.disabled = false;
    }
  });
})();
