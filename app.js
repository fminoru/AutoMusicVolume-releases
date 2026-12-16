(() => {
  "use strict";

  // 1. Hydrate release metadata & URLs from config.json
  fetch("config.json")
    .then((res) => (res.ok ? res.json() : null))
    .then((cfg) => {
      if (!cfg) return;
      for (const el of document.querySelectorAll("[data-version]")) {
        el.textContent = cfg.latestVersion;
      }
      for (const el of document.querySelectorAll("[data-price]")) {
        el.textContent = cfg.priceLabel;
      }
      if (cfg.downloadUrl) {
        for (const a of document.querySelectorAll("[data-download-link]")) {
          a.setAttribute("href", cfg.downloadUrl);
        }
      }
      if (cfg.checkoutUrl) {
        for (const a of document.querySelectorAll("[data-checkout-link]")) {
          a.setAttribute("href", cfg.checkoutUrl);
        }
      }
      if (cfg.supportUrl) {
        for (const a of document.querySelectorAll("[data-support-link]")) {
          a.setAttribute("href", cfg.supportUrl);
        }
      }
      if (cfg.githubRepoUrl) {
        for (const a of document.querySelectorAll("[data-repo-link]")) {
          a.setAttribute("href", `${cfg.githubRepoUrl}/releases`);
        }
      }
    })
    .catch(() => {});

  // 2. Interactive Web Audio API Fade / Duck Simulator
  const toggleMusicBtn = document.getElementById("toggle-music-btn");
  const toggleVideoBtn = document.getElementById("toggle-video-btn");
  const musicBar = document.getElementById("music-bar");
  const videoBar = document.getElementById("video-bar");
  const musicVolLabel = document.getElementById("music-vol-label");
  const videoStateLabel = document.getElementById("video-state-label");
  const demoStatus = document.getElementById("demo-status");
  const demoDot = document.getElementById("demo-dot");
  const modeButtons = Array.from(document.querySelectorAll(".mode-btn"));

  if (!toggleMusicBtn || !toggleVideoBtn) return;

  let audioCtx = null;
  let musicGain = null;
  let videoGain = null;
  let musicNodes = [];
  let videoNodes = [];
  let musicRunning = false;
  let videoRunning = false;
  let currentMode = "pause"; // "pause" | "duck"
  let currentVolumePct = 80;
  const originalVolumePct = 80;
  let fadeRaf = null;
  let resumeTimer = null;

  function ensureAudioContext() {
    if (!audioCtx) {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioContextCtor();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function startAmbientMusic() {
    ensureAudioContext();
    stopNodes(musicNodes);

    musicGain = audioCtx.createGain();
    musicGain.gain.value = (currentVolumePct / 100) * 0.12;
    musicGain.connect(audioCtx.destination);

    // Warm lush major-7th ambient chord (C4, E4, G4, B4)
    const freqs = [261.63, 329.63, 392.0, 493.88];
    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1100;
    filter.connect(musicGain);

    musicNodes = freqs.map((freq, idx) => {
      const osc = audioCtx.createOscillator();
      osc.type = idx % 2 === 0 ? "triangle" : "sine";
      osc.frequency.value = freq;
      osc.connect(filter);
      osc.start();
      return osc;
    });
  }

  function startVideoTone() {
    ensureAudioContext();
    stopNodes(videoNodes);

    videoGain = audioCtx.createGain();
    videoGain.gain.value = 0.08;
    videoGain.connect(audioCtx.destination);

    // Distinct soft rhythmic voice-like pulse so users hear video audio clearly
    const osc = audioCtx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 587.33; // D5

    const lfo = audioCtx.createOscillator();
    lfo.frequency.value = 3.2;
    const lfoGain = audioCtx.createGain();
    lfoGain.gain.value = 0.04;
    lfo.connect(lfoGain);
    lfoGain.connect(videoGain.gain);

    osc.connect(videoGain);
    osc.start();
    lfo.start();
    videoNodes = [osc, lfo];
  }

  function stopNodes(list) {
    for (const node of list) {
      try {
        node.stop();
        node.disconnect();
      } catch (_) {}
    }
    list.length = 0;
  }

  function setMusicVolumePct(pct) {
    const safePct = Number.isFinite(pct) ? pct : originalVolumePct;
    currentVolumePct = Math.max(0, Math.min(100, safePct));
    musicBar.style.width = `${currentVolumePct}%`;
    musicVolLabel.textContent = `${Math.round(currentVolumePct)}%`;
    if (musicGain && audioCtx) {
      musicGain.gain.setTargetAtTime((currentVolumePct / 100) * 0.12, audioCtx.currentTime, 0.02);
    }
  }

  function animateFade(targetPct, durationMs, isFadeOut, onComplete) {
    if (fadeRaf) cancelAnimationFrame(fadeRaf);
    const startPct = currentVolumePct;
    let startTime = null;

    function tick(now) {
      if (startTime === null) startTime = now;
      const progress = Math.max(0, Math.min(1, (now - startTime) / durationMs));
      // Matches AutoPauseEngine's perceptual curves: (1 - p)^1.6 out, p^1.35 in
      const eased = isFadeOut
        ? 1 - Math.pow(1 - progress, 1.6)
        : Math.pow(progress, 1.35);
      setMusicVolumePct(startPct + (targetPct - startPct) * eased);

      if (progress < 1) {
        fadeRaf = requestAnimationFrame(tick);
      } else {
        fadeRaf = null;
        if (onComplete) onComplete();
      }
    }

    fadeRaf = requestAnimationFrame(tick);
  }

  function updateUI(state, statusText) {
    demoDot.dataset.state = state;
    demoStatus.textContent = statusText;
    toggleMusicBtn.textContent = musicRunning ? "Stop Music" : "Start Music";
    toggleVideoBtn.disabled = !musicRunning;
    toggleVideoBtn.textContent = videoRunning ? "Pause YouTube Clip" : "Play YouTube Clip";
    videoBar.style.width = videoRunning ? "72%" : "0%";
    videoStateLabel.textContent = videoRunning ? "Playing" : "Paused";
  }

  toggleMusicBtn.addEventListener("click", () => {
    clearTimeout(resumeTimer);
    if (fadeRaf) cancelAnimationFrame(fadeRaf);

    if (!musicRunning) {
      musicRunning = true;
      setMusicVolumePct(originalVolumePct);
      startAmbientMusic();
      updateUI("playing", "Monitoring · Music playing");
    } else {
      musicRunning = false;
      videoRunning = false;
      stopNodes(musicNodes);
      stopNodes(videoNodes);
      if (audioCtx && audioCtx.state === "running") {
        audioCtx.suspend().catch(() => {});
      }
      setMusicVolumePct(originalVolumePct);
      updateUI("idle", 'Click "Start Music" to hear it in your browser');
    }
  });

  toggleVideoBtn.addEventListener("click", () => {
    if (!musicRunning) return;
    clearTimeout(resumeTimer);

    if (!videoRunning) {
      videoRunning = true;
      startVideoTone();

      if (currentMode === "pause") {
        updateUI("paused", "Fading out music (0.9s) → pausing...");
        animateFade(0, 900, true, () => {
          updateUI("paused", "Auto-paused music while YouTube plays");
        });
      } else {
        updateUI("ducked", "Ducking music smoothly to 20%...");
        animateFade(originalVolumePct * 0.2, 900, true, () => {
          updateUI("ducked", "Music ducked to 20% in background");
        });
      }
    } else {
      videoRunning = false;
      stopNodes(videoNodes);
      updateUI("paused", "Waiting resume delay (1.5s)...");
      resumeTimer = setTimeout(() => {
        if (!musicRunning || videoRunning) return;
        updateUI("playing", "Blooming music back up (2.0s)...");
        animateFade(originalVolumePct, 2000, false, () => {
          updateUI("playing", "Monitoring · Music playing");
        });
      }, 1500);
    }
  });

  for (const btn of modeButtons) {
    btn.addEventListener("click", () => {
      currentMode = btn.dataset.mode;
      for (const b of modeButtons) {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      }
      if (musicRunning && videoRunning) {
        if (currentMode === "pause") {
          updateUI("paused", "Escalating to Fade & Pause...");
          animateFade(0, 700, true, () => updateUI("paused", "Auto-paused music while YouTube plays"));
        } else {
          updateUI("ducked", "Switching to Duck 20%...");
          animateFade(originalVolumePct * 0.2, 700, false, () => updateUI("ducked", "Music ducked to 20% in background"));
        }
      }
    });
  }
})();
