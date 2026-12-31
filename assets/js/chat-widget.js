(function () {
  "use strict";

  var ROOT_ID = "venus-chat-root";
  var EDGE_FUNCTION = "ivy-public-assistant";
  var IVY_AGENT_ID = "agent_5501mb68hmkff5gtfrj1zdwfrgxp";
  var MAX_RECORDING_MS = 15000;
  var MAX_AUDIO_BYTES = 5 * 1024 * 1024;
  var root = null;
  var panel = null;
  var launcher = null;
  var messagesElement = null;
  var quickPrompts = null;
  var voicePanel = null;
  var voiceButton = null;
  var voiceStatus = null;
  var voiceNoteButton = null;
  var muteButton = null;
  var endCallButton = null;
  var liveConversation = null;
  var isLiveCall = false;
  var isConnecting = false;
  var isMuted = false;
  var chatForm = null;
  var messageInput = null;
  var sendButton = null;
  var statusElement = null;
  var clientPromise = null;
  var messages = [];
  var isOpen = false;
  var isBusy = false;
  var isRecording = false;
  var destroyed = false;
  var activeRecorder = null;
  var activeStream = null;
  var recordTimer = null;
  var audioContext = null;
  var activeAudioSource = null;
  var escapeHandler = null;

  function loadScript(src, integrity) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = src;
      script.async = true;
      if (integrity) {
        script.integrity = integrity;
        script.crossOrigin = "anonymous";
      }
      script.onload = resolve;
      script.onerror = function () {
        reject(new Error("A required Venus service could not be loaded."));
      };
      document.head.appendChild(script);
    });
  }

  function getClient() {
    if (!clientPromise) {
      clientPromise = (async function () {
        if (!window.supabase || !window.supabase.createClient) {
          await loadScript(
            "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0",
            "sha384-WNkkpSDVun++lc5olg6hk3UJoG6WIndnfdfLtjOTYBJYWqroRMUETn46wGgXAmM5"
          );
        }
        if (typeof window.getVenusSupabaseClient !== "function") {
          await loadScript("/assets/js/supabase-config.js");
        }
        if (typeof window.getVenusSupabaseClient !== "function") {
          throw new Error("Ivy is temporarily unavailable. Please refresh the page.");
        }
        return window.getVenusSupabaseClient();
      })();
    }
    return clientPromise;
  }

  async function request(payload, expectAudio) {
    var client = await getClient();
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;

    var config = window.VENUS_SUPABASE_CONFIG;
    if (!config || !config.url || !config.publishableKey) {
      throw new Error("Ivy is temporarily unavailable. Please refresh the page.");
    }

    var token = sessionResult.data && sessionResult.data.session
      ? sessionResult.data.session.access_token
      : config.publishableKey;
    var response = await fetch(config.url + "/functions/v1/" + EDGE_FUNCTION, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": config.publishableKey,
        "Authorization": "Bearer " + token
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      var failure = await response.json().catch(function () { return {}; });
      throw new Error(failure.message || "Ivy could not complete that request. Please try again.");
    }

    if (expectAudio) return response.arrayBuffer();

    var result = await response.json();
    if (result.error) throw new Error(result.message || "Ivy could not complete that request.");
    return result;
  }

  function setStatus(message) {
    if (statusElement) statusElement.textContent = message || "";
    if (voiceStatus && panel && panel.dataset.mode === "voice") {
      voiceStatus.textContent = message || "Tap the microphone to speak to Ivy.";
    }
  }

  function setBusy(value) {
    isBusy = value;
    if (sendButton) sendButton.disabled = value;
    if (messageInput) messageInput.disabled = value;
    if (voiceButton) voiceButton.disabled = value && !isRecording;
    if (root) root.classList.toggle("is-busy", value);
  }

  function addMessage(role, content) {
    if (!messagesElement) return;
    var message = document.createElement("article");
    message.className = "venus-chat-message venus-chat-message-" + role;
    var label = document.createElement("span");
    label.className = "venus-chat-message-label";
    label.textContent = role === "assistant" ? "Ivy" : "You";
    var text = document.createElement("p");
    text.textContent = String(content || "");
    message.appendChild(label);
    message.appendChild(text);
    messagesElement.appendChild(message);
    messagesElement.scrollTop = messagesElement.scrollHeight;
    if (role === "user" && quickPrompts) quickPrompts.hidden = true;
  }

  function updateVoiceButton() {
    if (!voiceButton) return;
    if (!voiceNoteButton) return;
    voiceNoteButton.textContent = isRecording ? "Stop voice note" : "Send a voice note";
    voiceNoteButton.classList.toggle("is-recording", isRecording);
    voiceNoteButton.setAttribute("aria-pressed", String(isRecording));
  }

  function setMode(mode) {
    if (!panel) return;
    panel.dataset.mode = mode;
    var tabs = panel.querySelectorAll("[data-ivy-mode]");
    tabs.forEach(function (tab) {
      var active = tab.getAttribute("data-ivy-mode") === mode;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    if (voicePanel) voicePanel.hidden = mode !== "voice";
    if (chatForm) chatForm.hidden = mode !== "chat";
    if (quickPrompts) quickPrompts.hidden = mode !== "chat" || messages.length > 0;
    if (mode === "voice") {
      setStatus("Start a live call with Ivy, or send a short voice note.");
    } else {
      setStatus("");
      if (messageInput) messageInput.focus();
    }
  }

  function setOpen(open) {
    isOpen = Boolean(open);
    if (!panel || !launcher) return;
    panel.hidden = !isOpen;
    document.body.classList.toggle("venus-ivy-open", isOpen);
    launcher.setAttribute("aria-expanded", String(isOpen));
    launcher.setAttribute("aria-label", isOpen ? "Close Ivy assistant" : "Open Ivy assistant");
    if (isOpen && panel.dataset.mode === "chat" && messageInput) {
      window.setTimeout(function () { messageInput.focus(); }, 40);
    }
    if (!isOpen && isRecording) stopRecording();
  }

  function ensureAudioContext() {
    var AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return Promise.reject(new Error("Audio playback is not supported."));
    if (!audioContext) audioContext = new AudioContextConstructor();
    if (audioContext.state === "suspended") return audioContext.resume();
    return Promise.resolve();
  }

  async function speak(text) {
    setStatus("Ivy is preparing a voice reply...");
    var audioData = await request({ mode: "speak", text: String(text).slice(0, 1200) }, true);
    await ensureAudioContext();
    if (activeAudioSource) {
      try { activeAudioSource.stop(); } catch (_) {}
      activeAudioSource = null;
    }
    var decoded = await audioContext.decodeAudioData(audioData.slice(0));
    var source = audioContext.createBufferSource();
    source.buffer = decoded;
    source.connect(audioContext.destination);
    activeAudioSource = source;
    source.onended = function () {
      if (activeAudioSource === source) activeAudioSource = null;
      setStatus("");
    };
    source.start(0);
  }

  async function sendMessage(rawText, speakReply) {
    var text = String(rawText || "").trim();
    if (!text || isBusy || destroyed) return;
    if (text.length > 2000) text = text.slice(0, 2000);

    messages.push({ role: "user", content: text });
    if (messages.length > 12) messages = messages.slice(-12);
    addMessage("user", text);
    if (messageInput) messageInput.value = "";
    setBusy(true);
    setStatus("Ivy is thinking...");

    try {
      var result = await request({ mode: "chat", messages: messages.slice(-12) }, false);
      var reply = String(result.reply || "").trim();
      if (!reply) throw new Error("Ivy returned an empty response.");
      messages.push({ role: "assistant", content: reply });
      if (messages.length > 12) messages = messages.slice(-12);
      addMessage("assistant", reply);
      setStatus("");
      if (speakReply) {
        try {
          await speak(reply);
        } catch (_) {
          setStatus("Ivy replied in text. Voice playback is temporarily unavailable.");
        }
      }
    } catch (error) {
      var fallback = "I’m having trouble connecting right now. Please try again, or contact the Venus team through the Contact Venus link below.";
      addMessage("assistant", fallback);
      setStatus(error && error.message ? error.message : "Ivy is temporarily unavailable.");
    } finally {
      setBusy(false);
      if (!isRecording && panel && panel.dataset.mode === "voice") {
        if (!statusElement || !statusElement.textContent) setStatus("Tap Start speaking to ask Ivy another question.");
      }
    }
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var value = String(reader.result || "");
        var comma = value.indexOf(",");
        resolve(comma >= 0 ? value.slice(comma + 1) : value);
      };
      reader.onerror = function () { reject(new Error("The recording could not be read.")); };
      reader.readAsDataURL(blob);
    });
  }

  async function transcribeRecording(blob) {
    if (!blob || !blob.size) {
      setStatus("I couldn't hear anything. Please try again.");
      return;
    }
    if (blob.size > MAX_AUDIO_BYTES) {
      setStatus("That recording is too large. Please keep voice messages under 15 seconds.");
      return;
    }

    setBusy(true);
    setStatus("Transcribing your voice...");
    try {
      var audioBase64 = await blobToBase64(blob);
      var result = await request({
        mode: "transcribe",
        audio_base64: audioBase64,
        mime_type: blob.type || "audio/webm"
      }, false);
      var transcript = String(result.text || "").trim();
      if (!transcript) {
        setStatus("I couldn't understand that recording. Please try again.");
        return;
      }
      setBusy(false);
      await sendMessage(transcript, true);
    } catch (error) {
      setStatus(error && error.message ? error.message : "Voice transcription is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function startRecording() {
    if (isBusy || isRecording || destroyed) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      setStatus("Voice recording is not supported in this browser. Please use chat.");
      return;
    }

    try {
      await ensureAudioContext();
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      var preferredType = "audio/webm;codecs=opus";
      var options = window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(preferredType)
        ? { mimeType: preferredType }
        : undefined;
      var recorder = new window.MediaRecorder(stream, options);
      var chunks = [];
      activeStream = stream;
      activeRecorder = recorder;

      recorder.ondataavailable = function (event) {
        if (event.data && event.data.size) chunks.push(event.data);
      };
      recorder.onerror = function () {
        setStatus("The microphone recording stopped unexpectedly. Please try again.");
      };
      recorder.onstop = function () {
        if (recordTimer) window.clearTimeout(recordTimer);
        recordTimer = null;
        if (activeStream) activeStream.getTracks().forEach(function (track) { track.stop(); });
        activeStream = null;
        activeRecorder = null;
        isRecording = false;
        updateVoiceButton();
        if (!destroyed) {
          var blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          void transcribeRecording(blob);
        }
      };

      recorder.start();
      isRecording = true;
      updateVoiceButton();
      setStatus("Listening. Speak clearly, then tap Stop recording.");
      recordTimer = window.setTimeout(stopRecording, MAX_RECORDING_MS);
    } catch (error) {
      setStatus(error && error.name === "NotAllowedError"
        ? "Microphone permission was denied. Allow microphone access to use voice mode."
        : "The microphone could not be started. Please check your browser permissions.");
    }
  }

  function stopRecording() {
    if (recordTimer) window.clearTimeout(recordTimer);
    recordTimer = null;
    if (activeRecorder && activeRecorder.state === "recording") {
      activeRecorder.stop();
    } else {
      isRecording = false;
      updateVoiceButton();
    }
  }

  function updateLiveCallControls() {
    if (voiceButton) {
      voiceButton.textContent = isLiveCall ? "Live call connected" : isConnecting ? "Connecting…" : "Start live call";
      voiceButton.disabled = isLiveCall || isConnecting || isBusy;
      voiceButton.classList.toggle("is-connected", isLiveCall);
    }
    if (muteButton) {
      muteButton.hidden = !isLiveCall;
      muteButton.textContent = isMuted ? "Unmute microphone" : "Mute microphone";
      muteButton.setAttribute("aria-pressed", String(isMuted));
    }
    if (endCallButton) endCallButton.hidden = !isLiveCall;
    if (voiceNoteButton) voiceNoteButton.hidden = isLiveCall;
  }

  function liveMessage(event) {
    if (!event) return;
    var text = String(event.message || event.text || "").trim();
    if (!text) return;
    var source = String(event.source || event.role || "").toLowerCase();
    var role = source === "user" || source === "user_transcript" ? "user" : "assistant";
    addMessage(role, text);
  }

  async function startLiveCall() {
    if (isLiveCall || destroyed) return;
    var sdk = window.VENUS_ELEVENLABS_CONVERSATION__;
    if (!sdk || typeof sdk.startSession !== "function") {
      setStatus("Live voice is still loading. Please refresh and try again.");
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus("This browser does not support microphone access. You can still use chat.");
      return;
    }
    isConnecting = true;
    updateLiveCallControls();
    setStatus("Connecting to Ivy. Allow microphone access when your browser asks.");
    try {
      var session = await sdk.startSession({
        agentId: IVY_AGENT_ID,
        connectionType: "webrtc",
        onConnect: function () {
          isLiveCall = true;
          isMuted = false;
          updateLiveCallControls();
          setStatus("You’re connected to Ivy. Speak naturally; you can close this panel and keep talking.");
        },
        onDisconnect: function () {
          liveConversation = null;
          isConnecting = false;
          isLiveCall = false;
          isMuted = false;
          updateLiveCallControls();
          setStatus("The live call has ended. Start another call whenever you’re ready.");
        },
        onMessage: liveMessage,
        onError: function (error) {
          var detail = typeof error === "string" ? error : (error && error.message) || "The live call encountered an error.";
          setStatus(detail);
        },
        onStatusChange: function (status) {
          if (status === "connecting") setStatus("Connecting securely to Ivy…");
          if (status === "connected") setStatus("Connected. Ivy is listening.");
          if (status === "disconnected" && !isLiveCall) updateLiveCallControls();
        },
        onModeChange: function (mode) {
          var value = typeof mode === "string" ? mode : mode && mode.mode;
          if (value === "speaking") setStatus("Ivy is speaking…");
          else if (value === "listening") setStatus("Ivy is listening. Go ahead.");
        }
      });
      if (destroyed) {
        try { await session.endSession(); } catch (_) {}
        isConnecting = false;
        return;
      }
      liveConversation = session;
      isConnecting = false;
      isLiveCall = true;
      updateLiveCallControls();
      setStatus("You’re connected to Ivy. Speak naturally; you can close this panel and keep talking.");
    } catch (error) {
      liveConversation = null;
      isConnecting = false;
      isLiveCall = false;
      updateLiveCallControls();
      var reason = error && error.message ? error.message : "The live call could not be started.";
      setStatus(reason + " You can still send a voice note or use chat.");
    }
  }

  async function endLiveCall() {
    var session = liveConversation;
    liveConversation = null;
    isConnecting = false;
    isLiveCall = false;
    isMuted = false;
    updateLiveCallControls();
    if (session && typeof session.endSession === "function") {
      try { await session.endSession(); } catch (_) {}
    }
    setStatus("The live call has ended.");
  }

  function toggleLiveMute() {
    if (!liveConversation || !isLiveCall || typeof liveConversation.setMicMuted !== "function") return;
    isMuted = !isMuted;
    liveConversation.setMicMuted(isMuted);
    updateLiveCallControls();
    setStatus(isMuted ? "Your microphone is muted." : "Your microphone is on. Ivy is listening.");
  }

  function addStylesheet() {
    if (document.getElementById("venus-chat-widget-styles")) return;
    var stylesheet = document.createElement("link");
    stylesheet.id = "venus-chat-widget-styles";
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/assets/css/chat-widget.css";
    document.head.appendChild(stylesheet);
  }

  function init() {
    if (destroyed) destroyed = false;
    if (window.location.pathname.startsWith("/admin") || document.getElementById(ROOT_ID)) return;
    addStylesheet();

    root = document.createElement("div");
    root.id = ROOT_ID;
    root.innerHTML =
      '<button class="venus-chat-launcher" type="button" aria-label="Open Ivy assistant" aria-expanded="false" aria-controls="venus-chat-panel">' +
        '<span class="venus-chat-launcher-icon" aria-hidden="true">✦</span>' +
        '<span class="venus-chat-launcher-label">Ask Ivy</span>' +
      '</button>' +
      '<section class="venus-chat-panel" id="venus-chat-panel" role="dialog" aria-label="Ivy, Venus digital assistant" aria-modal="false" hidden>' +
        '<header class="venus-chat-header">' +
          '<div class="venus-chat-brand">' +
            '<span class="venus-chat-avatar" aria-hidden="true">I</span>' +
            '<div><p>VENUS DIGITAL SOLUTIONS</p><h2>Meet Ivy</h2><span>Your guide to Venus services and support</span></div>' +
          '</div>' +
          '<button class="venus-chat-close" type="button" aria-label="Close Ivy assistant">×</button>' +
        '</header>' +
        '<div class="venus-chat-tabs" role="tablist" aria-label="Choose chat or voice mode">' +
          '<button type="button" class="is-active" data-ivy-mode="chat" role="tab" aria-selected="true">Chat</button>' +
          '<button type="button" data-ivy-mode="voice" role="tab" aria-selected="false">Voice</button>' +
        '</div>' +
        '<div class="venus-chat-messages" aria-live="polite" aria-relevant="additions text"></div>' +
        '<div class="venus-chat-quick-prompts">' +
          '<p>What can I help you with?</p>' +
          '<button type="button" data-ivy-prompt="What services does Venus offer?">Explore services</button>' +
          '<button type="button" data-ivy-prompt="Compare the Core, Growth and Advanced packages.">Compare packages</button>' +
          '<button type="button" data-ivy-prompt="How do I request a quotation from Venus?">Request a quotation</button>' +
          '<button type="button" data-ivy-prompt="How does the Venus 3D Host Meeting service work?">Host a meeting</button>' +
        '</div>' +
        '<div class="venus-chat-voice" hidden>' +
          '<div class="venus-chat-voice-orb" aria-hidden="true">✦</div>' +
          '<p class="venus-chat-live-eyebrow">REAL-TIME VOICE</p>' +
          '<h3>Talk to Ivy</h3>' +
          '<p>Start a live browser call. Ivy can hear you and respond naturally while you keep browsing Venus.</p>' +
          '<button class="venus-chat-voice-button" type="button">Start live call</button>' +
          '<div class="venus-chat-call-actions">' +
            '<button class="venus-chat-mute-button" type="button" hidden>Mute microphone</button>' +
            '<button class="venus-chat-end-button" type="button" hidden>End call</button>' +
          '</div>' +
          '<button class="venus-chat-voice-note" type="button">Send a voice note instead</button>' +
          '<span class="venus-chat-voice-status" role="status" aria-live="polite">Your microphone is only used after you start a call. Live calls are processed by ElevenLabs and may be recorded under ElevenLabs retention settings.</span>' +
        '</div>' +
        '<form class="venus-chat-form">' +
          '<label class="venus-chat-input-wrap"><span class="sr-only">Message Ivy</span><textarea rows="1" maxlength="2000" placeholder="Ask Ivy about Venus..." required></textarea></label>' +
          '<button class="venus-chat-send" type="submit" aria-label="Send message">➤</button>' +
        '</form>' +
        '<footer class="venus-chat-footer"><a href="/pages/contact">Contact Venus</a><span class="venus-chat-status" role="status" aria-live="polite"></span></footer>' +
      '</section>';

    document.body.appendChild(root);
    panel = root.querySelector(".venus-chat-panel");
    launcher = root.querySelector(".venus-chat-launcher");
    messagesElement = root.querySelector(".venus-chat-messages");
    quickPrompts = root.querySelector(".venus-chat-quick-prompts");
    voicePanel = root.querySelector(".venus-chat-voice");
    voiceButton = root.querySelector(".venus-chat-voice-button");
    voiceStatus = root.querySelector(".venus-chat-voice-status");
    voiceNoteButton = root.querySelector(".venus-chat-voice-note");
    muteButton = root.querySelector(".venus-chat-mute-button");
    endCallButton = root.querySelector(".venus-chat-end-button");
    chatForm = root.querySelector(".venus-chat-form");
    messageInput = root.querySelector("textarea");
    sendButton = root.querySelector(".venus-chat-send");
    statusElement = root.querySelector(".venus-chat-status");
    messages = [];
    isOpen = false;
    isBusy = false;
    isRecording = false;

    launcher.addEventListener("click", function () { setOpen(!isOpen); });
    root.querySelector(".venus-chat-close").addEventListener("click", function () { setOpen(false); });
    root.querySelectorAll("[data-ivy-mode]").forEach(function (tab) {
      tab.addEventListener("click", function () { setMode(tab.getAttribute("data-ivy-mode")); });
    });
    root.querySelectorAll("[data-ivy-prompt]").forEach(function (button) {
      button.addEventListener("click", function () { void sendMessage(button.getAttribute("data-ivy-prompt"), false); });
    });
    chatForm.addEventListener("submit", function (event) {
      event.preventDefault();
      void sendMessage(messageInput.value, false);
    });
    voiceButton.addEventListener("click", function () { void startLiveCall(); });
    voiceNoteButton.addEventListener("click", function () {
      if (isRecording) stopRecording();
      else void startRecording();
    });
    muteButton.addEventListener("click", toggleLiveMute);
    endCallButton.addEventListener("click", function () { void endLiveCall(); });
    updateLiveCallControls();

    escapeHandler = function (event) {
      if (event.key === "Escape" && isOpen) setOpen(false);
    };
    document.addEventListener("keydown", escapeHandler);

    addMessage("assistant", "Hello! I’m Ivy, your Venus assistant. I can explain our services, compare packages, and guide you through the website or your client workspace. What would you like to do?");
    window.__VENUS_CHAT_WIDGET_LOADED__ = true;
  }

  function destroy() {
    destroyed = true;
    if (liveConversation && typeof liveConversation.endSession === "function") {
      var sessionToEnd = liveConversation;
      liveConversation = null;
      try { void sessionToEnd.endSession(); } catch (_) {}
    }
    isConnecting = false;
    isLiveCall = false;
    isMuted = false;
    document.body.classList.remove("venus-ivy-open");
    if (recordTimer) window.clearTimeout(recordTimer);
    recordTimer = null;
    if (activeRecorder && activeRecorder.state === "recording") {
      try { activeRecorder.stop(); } catch (_) {}
    }
    if (activeStream) activeStream.getTracks().forEach(function (track) { track.stop(); });
    activeStream = null;
    activeRecorder = null;
    if (activeAudioSource) {
      try { activeAudioSource.stop(); } catch (_) {}
      activeAudioSource = null;
    }
    if (audioContext && audioContext.close) {
      try { void audioContext.close(); } catch (_) {}
      audioContext = null;
    }
    if (escapeHandler) document.removeEventListener("keydown", escapeHandler);
    escapeHandler = null;
    var existingRoot = document.getElementById(ROOT_ID);
    if (existingRoot) existingRoot.remove();
    root = null;
    panel = null;
    launcher = null;
    messagesElement = null;
    quickPrompts = null;
    voicePanel = null;
    voiceButton = null;
    voiceStatus = null;
    voiceNoteButton = null;
    muteButton = null;
    endCallButton = null;
    chatForm = null;
    messageInput = null;
    sendButton = null;
    statusElement = null;
    window.__VENUS_CHAT_WIDGET_LOADED__ = false;
  }

  window.VENUS_CHAT_WIDGET_INIT__ = init;
  window.VENUS_CHAT_WIDGET_DESTROY__ = destroy;
  init();
  window.addEventListener("pageshow", function () {
    if (!window.location.pathname.startsWith("/admin")) init();
  });
})();
