/**
 * VICTORHAY HIGHSPEED - Jeu de course arcade 2D
 * Technologies : HTML5 Canvas API, JavaScript ES6, Web Audio API, LocalStorage
 */
(() => {
  "use strict";

  /* ==========================================================================
     CONFIGURATION & CONSTANTES DU JEU
     ========================================================================== */
  const CONFIG = {
    LOGICAL_WIDTH: 480,
    ROAD_X: 90,
    ROAD_WIDTH: 300,
    LANE_COUNT: 3,
    LANE_WIDTH: 100, // 300 / 3
    PLAYER_WIDTH: 44,
    PLAYER_HEIGHT: 82,
    PLAYER_STEER_SPEED: 370,
    BASE_START_SPEED: 330,
    MAX_BASE_SPEED: 740,
    SPEED_GROWTH_PER_SEC: 4.5,
    STORAGE_KEY: "victorhay_highspeed_best_score_v1",
    STATES: {
      MENU: "MENU",
      PLAYING: "PLAYING",
      PAUSED: "PAUSED",
      CRASHING: "CRASHING",
      GAMEOVER: "GAMEOVER",
    },
  };

  // Centres horizontaux des 3 voies
  const LANE_CENTERS = [
    CONFIG.ROAD_X + CONFIG.LANE_WIDTH * 0.5,
    CONFIG.ROAD_X + CONFIG.LANE_WIDTH * 1.5,
    CONFIG.ROAD_X + CONFIG.LANE_WIDTH * 2.5,
  ];

  // Palettes des véhicules adverses
  const TRAFFIC_TYPES = [
    {
      name: "sedan",
      w: 42,
      h: 78,
      minSpd: 120,
      maxSpd: 205,
      colors: ["#3b82f6", "#10b981", "#a855f7", "#f97316", "#ec4899"],
    },
    {
      name: "sport",
      w: 42,
      h: 76,
      minSpd: 175,
      maxSpd: 235,
      colors: ["#06b6d4", "#f43f5e", "#84cc16", "#eab308"],
    },
    {
      name: "taxi",
      w: 42,
      h: 78,
      minSpd: 135,
      maxSpd: 190,
      colors: ["#facc15"],
    },
    {
      name: "truck",
      w: 48,
      h: 104,
      minSpd: 85,
      maxSpd: 145,
      colors: ["#64748b", "#0284c7", "#d97706", "#475569"],
    },
  ];

  /* ==========================================================================
     UTILITAIRES
     ========================================================================== */
  const rand = (min, max) => Math.random() * (max - min) + min;
  const randInt = (min, max) => Math.floor(rand(min, max + 1));
  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
  const lerp = (a, b, t) => a + (b - a) * t;

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  /* ==========================================================================
     GESTIONNAIRE AUDIO PROCÉDURAL (Web Audio API)
     ========================================================================== */
  class AudioManager {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.musicGain = null;
      this.engineOsc = null;
      this.engineSubOsc = null;
      this.engineFilter = null;
      this.engineGain = null;

      this.soundEnabled = true;
      this.musicEnabled = true;
      this.musicTimer = null;
      this.musicStep = 0;
      this.noiseBuffer = null;
    }

    init() {
      if (this.ctx) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.soundEnabled ? 0.75 : 0;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.8;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.28 : 0;
      this.musicGain.connect(this.masterGain);

      // Buffer de bruit blanc pour les collisions et le hi-hat
      const bufferSize = this.ctx.sampleRate * 1.0;
      this.noiseBuffer = this.ctx.createBuffer(
        1,
        bufferSize,
        this.ctx.sampleRate,
      );
      const output = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      // Synthèse du moteur continu
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = "sawtooth";
      this.engineOsc.frequency.value = 60;

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = "triangle";
      this.engineSubOsc.frequency.value = 30;

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = "lowpass";
      this.engineFilter.frequency.value = 220;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc.connect(this.engineFilter);
      this.engineSubOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);

      this.engineOsc.start();
      this.engineSubOsc.start();
    }

    resume() {
      if (!this.ctx) this.init();
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    setSoundEnabled(enabled) {
      this.soundEnabled = enabled;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(
          enabled ? 0.75 : 0,
          this.ctx.currentTime,
          0.03,
        );
      }
    }

    setMusicEnabled(enabled) {
      this.musicEnabled = enabled;
      if (this.musicGain && this.ctx) {
        this.musicGain.gain.setTargetAtTime(
          enabled ? 0.28 : 0,
          this.ctx.currentTime,
          0.05,
        );
      }
    }

    updateEngine(active, speedRatio) {
      if (!this.ctx || !this.engineGain) return;
      const now = this.ctx.currentTime;
      if (!active || !this.soundEnabled) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.06);
        return;
      }
      const freq = 52 + speedRatio * 88;
      const cutoff = 180 + speedRatio * 520;
      this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
      this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.05);
      this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
      this.engineGain.gain.setTargetAtTime(0.08 + speedRatio * 0.05, now, 0.05);
    }

    playCrash() {
      if (!this.ctx || !this.soundEnabled) return;
      const now = this.ctx.currentTime;

      // Impact grave
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.45);
      gain.gain.setValueAtTime(0.65, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.52);

      // Bruit d'explosion métallique
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + 0.55);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.6, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.sfxGain);
      noise.start(now);
      noise.stop(now + 0.62);
    }

    playBonus(tier = 1) {
      if (!this.ctx || !this.soundEnabled) return;
      const now = this.ctx.currentTime;
      const notes =
        tier >= 3 ? [587.33, 739.99, 880, 1174.66] : [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "sine";
        const t = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.22, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.2);
      });
    }

    playNearMiss() {
      if (!this.ctx || !this.soundEnabled) return;
      const now = this.ctx.currentTime;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.16);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      noise.start(now);
      noise.stop(now + 0.2);
    }

    startMusic() {
      if (this.musicTimer) return;
      this.resume();
      this.musicStep = 0;

      // Séquenceur synthwave arcade à 128 BPM (double-croche = ~117 ms)
      const bassProgression = [110, 110, 130.81, 130.81, 87.31, 87.31, 98, 98];
      const leadNotes = [
        440, 523.25, 659.25, 523.25, 392, 493.88, 587.33, 493.88,
      ];

      this.musicTimer = setInterval(() => {
        if (!this.ctx || !this.musicEnabled || !this.soundEnabled) return;
        const now = this.ctx.currentTime;
        const step = this.musicStep % 16;
        const bar = Math.floor(this.musicStep / 16) % 4;

        // Kick sur les temps (0, 4, 8, 12)
        if (step % 4 === 0) {
          const kick = this.ctx.createOscillator();
          const kGain = this.ctx.createGain();
          kick.type = "sine";
          kick.frequency.setValueAtTime(115, now);
          kick.frequency.exponentialRampToValueAtTime(38, now + 0.11);
          kGain.gain.setValueAtTime(0.45, now);
          kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
          kick.connect(kGain);
          kGain.connect(this.musicGain);
          kick.start(now);
          kick.stop(now + 0.15);
        }

        // Hi-hat sur les contretemps
        if (step % 2 === 1) {
          const hat = this.ctx.createBufferSource();
          hat.buffer = this.noiseBuffer;
          const hFilter = this.ctx.createBiquadFilter();
          hFilter.type = "highpass";
          hFilter.frequency.value = 6500;
          const hGain = this.ctx.createGain();
          hGain.gain.setValueAtTime(0.08, now);
          hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
          hat.connect(hFilter);
          hFilter.connect(hGain);
          hGain.connect(this.musicGain);
          hat.start(now);
          hat.stop(now + 0.05);
        }

        // Basse synthétique pulsante
        const baseFreq = bassProgression[bar * 2 + (step >= 8 ? 1 : 0)];
        const bassFreq = step % 2 === 0 ? baseFreq : baseFreq * 2;
        const bass = this.ctx.createOscillator();
        const bFilter = this.ctx.createBiquadFilter();
        const bGain = this.ctx.createGain();
        bass.type = "sawtooth";
        bass.frequency.setValueAtTime(bassFreq, now);
        bFilter.type = "lowpass";
        bFilter.frequency.setValueAtTime(520, now);
        bGain.gain.setValueAtTime(0.18, now);
        bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        bass.connect(bFilter);
        bFilter.connect(bGain);
        bGain.connect(this.musicGain);
        bass.start(now);
        bass.stop(now + 0.11);

        // Arpège mélodique discret
        if (step % 2 === 0) {
          const leadFreq = leadNotes[(step / 2 + bar * 2) % leadNotes.length];
          const lead = this.ctx.createOscillator();
          const lGain = this.ctx.createGain();
          lead.type = "triangle";
          lead.frequency.setValueAtTime(leadFreq, now);
          lGain.gain.setValueAtTime(0.09, now);
          lGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
          lead.connect(lGain);
          lGain.connect(this.musicGain);
          lead.start(now);
          lead.stop(now + 0.18);
        }

        this.musicStep++;
      }, 117);
    }

    stopMusic() {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    }
  }

  /* ==========================================================================
     GESTIONNAIRE D'ENTRÉES (CLAVIER + TACTILE)
     ========================================================================== */
  class InputManager {
    constructor(onPauseToggle) {
      this.onPauseToggle = onPauseToggle;
      this.keys = new Set();
      this.touch = { left: false, right: false, up: false, down: false };
      this.isTouchDevice =
        "ontouchstart" in window || navigator.maxTouchPoints > 0;

      this.bindKeyboard();
      this.bindTouchButtons();
    }

    bindKeyboard() {
      window.addEventListener("keydown", (e) => {
        const key = e.key.toLowerCase();
        const code = e.code;

        if (
          ["arrowleft", "arrowright", "arrowup", "arrowdown", " "].includes(key)
        ) {
          e.preventDefault();
        }

        if ((key === "escape" || key === "p") && !e.repeat) {
          this.onPauseToggle();
          return;
        }

        this.keys.add(key);
        this.keys.add(code);
      });

      window.addEventListener("keyup", (e) => {
        this.keys.delete(e.key.toLowerCase());
        this.keys.delete(e.code);
      });

      window.addEventListener("blur", () => {
        this.clear();
      });
    }

    bindTouchButtons() {
      const mapping = [
        { id: "touch-left", dir: "left" },
        { id: "touch-right", dir: "right" },
        { id: "touch-up", dir: "up" },
        { id: "touch-down", dir: "down" },
      ];

      mapping.forEach(({ id, dir }) => {
        const el = document.getElementById(id);
        if (!el) return;

        const setState = (pressed, e) => {
          if (e) e.preventDefault();
          this.touch[dir] = pressed;
          el.classList.toggle("pressed", pressed);
        };

        el.addEventListener("pointerdown", (e) => {
          this.isTouchDevice = true;
          el.setPointerCapture(e.pointerId);
          setState(true, e);
        });
        el.addEventListener("pointerup", (e) => setState(false, e));
        el.addEventListener("pointercancel", (e) => setState(false, e));
        el.addEventListener("lostpointercapture", () => setState(false));
      });
    }

    clear() {
      this.keys.clear();
      this.touch.left = false;
      this.touch.right = false;
      this.touch.up = false;
      this.touch.down = false;
      document
        .querySelectorAll(".touch-btn.pressed")
        .forEach((b) => b.classList.remove("pressed"));
    }

    get left() {
      return (
        this.touch.left ||
        this.keys.has("arrowleft") ||
        this.keys.has("a") ||
        this.keys.has("q") ||
        this.keys.has("KeyA")
      );
    }
    get right() {
      return (
        this.touch.right ||
        this.keys.has("arrowright") ||
        this.keys.has("d") ||
        this.keys.has("KeyD")
      );
    }
    get up() {
      return (
        this.touch.up ||
        this.keys.has("arrowup") ||
        this.keys.has("w") ||
        this.keys.has("z") ||
        this.keys.has("KeyW")
      );
    }
    get down() {
      return (
        this.touch.down ||
        this.keys.has("arrowdown") ||
        this.keys.has("s") ||
        this.keys.has("KeyS")
      );
    }
  }

  /* ==========================================================================
     CLASSE PRINCIPALE DU JEU
     ========================================================================== */
  class RacingGame {
    constructor() {
      this.container = document.getElementById("game-container");
      this.canvas = document.getElementById("game-canvas");
      this.ctx = this.canvas.getContext("2d");

      // Éléments DOM du HUD & des écrans
      this.ui = {
        hud: document.getElementById("hud"),
        score: document.getElementById("hud-score"),
        distance: document.getElementById("hud-distance"),
        speed: document.getElementById("hud-speed"),
        speedFill: document.getElementById("speed-bar-fill"),
        screenStart: document.getElementById("screen-start"),
        screenPause: document.getElementById("screen-pause"),
        screenOver: document.getElementById("screen-gameover"),
        startBest: document.getElementById("start-best-score"),
        finalScore: document.getElementById("final-score"),
        finalDist: document.getElementById("final-distance"),
        finalBest: document.getElementById("final-best-score"),
        newRecord: document.getElementById("new-record-badge"),
        touchControls: document.getElementById("touch-controls"),
      };

      this.audio = new AudioManager();
      this.input = new InputManager(() => this.togglePause());

      this.state = CONFIG.STATES.MENU;
      this.logicalHeight = 800;
      this.scale = 1;
      this.bestScore = this.loadBestScore();

      // Données de partie
      this.elapsed = 0;
      this.score = 0;
      this.distanceMeters = 0;
      this.baseSpeed = CONFIG.BASE_START_SPEED;
      this.speed = CONFIG.BASE_START_SPEED;
      this.roadScroll = 0;
      this.shakeTime = 0;
      this.shakeMagnitude = 0;
      this.crashTimer = 0;

      // Joueur
      this.player = {
        x: LANE_CENTERS[1],
        y: 660,
        vx: 0,
        tilt: 0,
        w: CONFIG.PLAYER_WIDTH,
        h: CONFIG.PLAYER_HEIGHT,
        braking: false,
        boosting: false,
      };

      // Entités dynamiques
      this.traffic = [];
      this.obstacles = [];
      this.bonuses = [];
      this.scenery = [];
      this.particles = [];
      this.skidMarks = [];
      this.floatingTexts = [];
      this.speedLines = [];

      // Minuteurs d'apparition
      this.trafficTimer = 0.8;
      this.obstacleTimer = 2.4;
      this.bonusTimer = 2.0;

      this.lastTime = 0;

      this.setupResize();
      this.bindUI();
      this.syncAudioUI();
      this.updateBestScoreDisplay();
      this.seedScenery();

      // Démarrer la boucle de rendu
      requestAnimationFrame((t) => this.loop(t));
    }

    /* ------------------------------------------------------------------------
       SAUVEGARDE LOCALE & INTERFACE
       ------------------------------------------------------------------------ */
    loadBestScore() {
      try {
        return (
          parseInt(localStorage.getItem(CONFIG.STORAGE_KEY) || "0", 10) || 0
        );
      } catch {
        return 0;
      }
    }

    saveBestScore(val) {
      try {
        localStorage.setItem(CONFIG.STORAGE_KEY, String(val));
      } catch {
        // Ignorer si le stockage local est restreint
      }
    }

    updateBestScoreDisplay() {
      this.ui.startBest.textContent = this.bestScore.toLocaleString("fr-FR");
      this.ui.finalBest.textContent = this.bestScore.toLocaleString("fr-FR");
    }

    setupResize() {
      const resize = () => {
        const rect = this.container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
        this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));

        this.scale = rect.width / CONFIG.LOGICAL_WIDTH;
        this.logicalHeight = rect.height / this.scale;

        // Position verticale adaptée : laisse de l'espace en bas sur mobile pour le tactile
        const bottomOffset = this.shouldShowTouchControls() ? 155 : 120;
        this.player.y = this.logicalHeight - bottomOffset;

        this.ctx.setTransform(dpr * this.scale, 0, 0, dpr * this.scale, 0, 0);
      };

      window.addEventListener("resize", resize);
      resize();
    }

    shouldShowTouchControls() {
      return this.input.isTouchDevice || window.innerWidth <= 768;
    }

    bindUI() {
      document
        .getElementById("btn-play")
        .addEventListener("click", () => this.startNewGame());
      document
        .getElementById("btn-resume")
        .addEventListener("click", () => this.resumeGame());
      document
        .getElementById("btn-restart-pause")
        .addEventListener("click", () => this.startNewGame());
      document
        .getElementById("btn-menu-pause")
        .addEventListener("click", () => this.goToMenu());
      document
        .getElementById("btn-replay")
        .addEventListener("click", () => this.startNewGame());
      document
        .getElementById("btn-menu-over")
        .addEventListener("click", () => this.goToMenu());
      document
        .getElementById("btn-pause")
        .addEventListener("click", () => this.togglePause());

      document.querySelectorAll(".js-toggle-sound").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.audio.resume();
          this.audio.setSoundEnabled(!this.audio.soundEnabled);
          this.syncAudioUI();
        });
      });

      document.querySelectorAll(".js-toggle-music").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.audio.resume();
          this.audio.setMusicEnabled(!this.audio.musicEnabled);
          this.syncAudioUI();
        });
      });
    }

    syncAudioUI() {
      const sOn = this.audio.soundEnabled;
      const mOn = this.audio.musicEnabled;

      document
        .querySelectorAll(".icon-sound-on")
        .forEach((el) => el.classList.toggle("hidden", !sOn));
      document
        .querySelectorAll(".icon-sound-off")
        .forEach((el) => el.classList.toggle("hidden", sOn));
      document.querySelectorAll(".sound-label").forEach((el) => {
        el.textContent = sOn ? "🔊 Son : ACTIVÉ" : "🔇 Son : COUPÉ";
      });

      document
        .querySelectorAll(".icon-music-on")
        .forEach((el) => el.classList.toggle("hidden", !mOn));
      document
        .querySelectorAll(".icon-music-off")
        .forEach((el) => el.classList.toggle("hidden", mOn));
      document.querySelectorAll(".music-label").forEach((el) => {
        el.textContent = mOn ? "🎵 Musique : ACTIVÉE" : "🎶 Musique : COUPÉE";
      });
    }

    /* ------------------------------------------------------------------------
       GESTION DES ÉTATS DU JEU
       ------------------------------------------------------------------------ */
    setScreenOverlays() {
      this.ui.screenStart.classList.toggle(
        "active",
        this.state === CONFIG.STATES.MENU,
      );
      this.ui.screenPause.classList.toggle(
        "active",
        this.state === CONFIG.STATES.PAUSED,
      );
      this.ui.screenOver.classList.toggle(
        "active",
        this.state === CONFIG.STATES.GAMEOVER,
      );

      const inActiveRun =
        this.state === CONFIG.STATES.PLAYING ||
        this.state === CONFIG.STATES.CRASHING;
      this.ui.hud.classList.toggle(
        "hidden",
        !inActiveRun && this.state !== CONFIG.STATES.PAUSED,
      );

      const showTouch =
        this.state === CONFIG.STATES.PLAYING && this.shouldShowTouchControls();
      this.ui.touchControls.classList.toggle("hidden", !showTouch);
    }

    startNewGame() {
      this.audio.resume();
      this.input.clear();

      this.elapsed = 0;
      this.score = 0;
      this.distanceMeters = 0;
      this.baseSpeed = CONFIG.BASE_START_SPEED;
      this.speed = CONFIG.BASE_START_SPEED;
      this.shakeTime = 0;
      this.crashTimer = 0;

      this.player.x = LANE_CENTERS[1];
      this.player.vx = 0;
      this.player.tilt = 0;
      this.player.braking = false;
      this.player.boosting = false;
      const bottomOffset = this.shouldShowTouchControls() ? 155 : 120;
      this.player.y = this.logicalHeight - bottomOffset;

      this.traffic = [];
      this.obstacles = [];
      this.bonuses = [];
      this.particles = [];
      this.skidMarks = [];
      this.floatingTexts = [];
      this.speedLines = [];

      this.trafficTimer = 0.7;
      this.obstacleTimer = 2.6;
      this.bonusTimer = 1.8;

      this.seedScenery();

      this.state = CONFIG.STATES.PLAYING;
      this.setScreenOverlays();
      this.audio.startMusic();
      this.updateHUD();
    }

    togglePause() {
      if (this.state === CONFIG.STATES.PLAYING) {
        this.state = CONFIG.STATES.PAUSED;
        this.input.clear();
        this.audio.updateEngine(false, 0);
        this.audio.stopMusic();
        this.setScreenOverlays();
      } else if (this.state === CONFIG.STATES.PAUSED) {
        this.resumeGame();
      }
    }

    resumeGame() {
      if (this.state !== CONFIG.STATES.PAUSED) return;
      this.audio.resume();
      this.state = CONFIG.STATES.PLAYING;
      this.lastTime = performance.now();
      this.audio.startMusic();
      this.setScreenOverlays();
    }

    goToMenu() {
      this.input.clear();
      this.audio.updateEngine(false, 0);
      this.audio.stopMusic();
      this.state = CONFIG.STATES.MENU;
      this.updateBestScoreDisplay();
      this.setScreenOverlays();
    }

    triggerCollision(hitX, hitY) {
      if (this.state !== CONFIG.STATES.PLAYING) return;

      this.state = CONFIG.STATES.CRASHING;
      this.crashTimer = 0.85;
      this.shakeTime = 0.55;
      this.shakeMagnitude = 12;
      this.input.clear();

      this.audio.updateEngine(false, 0);
      this.audio.stopMusic();
      this.audio.playCrash();

      // Explosion de particules (étincelles, fumée, flammes)
      for (let i = 0; i < 42; i++) {
        const angle = rand(0, Math.PI * 2);
        const spd = rand(60, 340);
        const isFire = Math.random() < 0.55;
        this.particles.push({
          x: hitX + rand(-12, 12),
          y: hitY + rand(-12, 12),
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd,
          size: rand(3, isFire ? 9 : 6),
          life: rand(0.35, 0.85),
          maxLife: 0.85,
          color: isFire
            ? Math.random() < 0.5
              ? "#ff5400"
              : "#ffd166"
            : Math.random() < 0.5
              ? "#94a3b8"
              : "#e2e8f0",
        });
      }

      // Traces de dérapage
      this.skidMarks.push(
        { x: this.player.x - 14, y: this.player.y - 20, h: 65, alpha: 0.7 },
        { x: this.player.x + 14, y: this.player.y - 20, h: 65, alpha: 0.7 },
      );
    }

    finishGameOver() {
      this.state = CONFIG.STATES.GAMEOVER;
      const finalScore = Math.floor(this.score);
      const isNewRecord = finalScore > this.bestScore;

      if (isNewRecord) {
        this.bestScore = finalScore;
        this.saveBestScore(this.bestScore);
      }

      this.ui.finalScore.textContent = finalScore.toLocaleString("fr-FR");
      this.ui.finalDist.textContent = this.formatDistance(this.distanceMeters);
      this.ui.finalBest.textContent = this.bestScore.toLocaleString("fr-FR");
      this.ui.newRecord.classList.toggle("hidden", !isNewRecord);

      this.setScreenOverlays();
    }

    formatDistance(meters) {
      if (meters >= 1000) {
        return `${(meters / 1000).toFixed(2)} km`;
      }
      return `${Math.floor(meters)} m`;
    }

    /* ------------------------------------------------------------------------
       GÉNÉRATION DU DÉCOR & DES ENTITÉS
       ------------------------------------------------------------------------ */
    seedScenery() {
      this.scenery = [];
      for (let y = -60; y < this.logicalHeight + 80; y += 75) {
        this.spawnSceneryRow(y);
      }
    }

    spawnSceneryRow(y) {
      // Côté gauche (x entre 12 et 68) et côté droit (x entre 412 et 468)
      const sides = [
        { x: rand(16, 62), side: "left" },
        { x: rand(418, 464), side: "right" },
      ];
      sides.forEach((s) => {
        if (Math.random() < 0.78) {
          const roll = Math.random();
          let kind = "tree";
          if (roll > 0.72) kind = "bush";
          if (roll > 0.9) kind = "lamp";

          this.scenery.push({
            x:
              kind === "lamp"
                ? s.side === "left"
                  ? CONFIG.ROAD_X - 18
                  : CONFIG.ROAD_X + CONFIG.ROAD_WIDTH + 18
                : s.x,
            y: y + rand(-18, 18),
            kind,
            scale: rand(0.85, 1.25),
            side: s.side,
            hue: randInt(115, 148),
          });
        }
      });
    }

    // Vérifie si une voie est libre et garantit qu'au moins 1 voie reste toujours franchissable
    canSpawnInLane(lane, spawnY, minGap = 200) {
      const blockers = [...this.traffic, ...this.obstacles];

      // 1. Vérifier l'espace libre dans cette même voie
      for (const item of blockers) {
        if (item.lane === lane && Math.abs(item.y - spawnY) < minGap) {
          return false;
        }
      }

      // 2. Compter combien d'autres voies sont occupées dans la zone verticale critique
      const blockedOtherLanes = new Set();
      for (const item of blockers) {
        if (item.lane !== lane && Math.abs(item.y - spawnY) < 195) {
          blockedOtherLanes.add(item.lane);
        }
      }

      // Si les 2 autres voies sont déjà occupées à cette hauteur, on interdit l'apparition (pas de mur infranchissable)
      return blockedOtherLanes.size < CONFIG.LANE_COUNT - 1;
    }

    spawnTraffic() {
      const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);
      const spawnY = -120;

      for (const lane of lanes) {
        if (this.canSpawnInLane(lane, spawnY, 210)) {
          const type = TRAFFIC_TYPES[randInt(0, TRAFFIC_TYPES.length - 1)];
          const color = type.colors[randInt(0, type.colors.length - 1)];
          this.traffic.push({
            lane,
            x: LANE_CENTERS[lane],
            y: spawnY,
            w: type.w,
            h: type.h,
            type: type.name,
            color,
            speed: rand(type.minSpd, type.maxSpd),
            braking: false,
            nearMissed: false,
          });
          return;
        }
      }
    }

    spawnObstacle() {
      const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);
      const spawnY = -80;

      for (const lane of lanes) {
        if (this.canSpawnInLane(lane, spawnY, 220)) {
          const kinds = ["cone", "barrier", "rock"];
          const kind = kinds[randInt(0, kinds.length - 1)];
          const dims =
            kind === "barrier"
              ? { w: 58, h: 24 }
              : kind === "rock"
                ? { w: 38, h: 34 }
                : { w: 28, h: 28 };

          this.obstacles.push({
            lane,
            x: LANE_CENTERS[lane] + (kind === "cone" ? rand(-16, 16) : 0),
            y: spawnY,
            w: dims.w,
            h: dims.h,
            kind,
            pulse: rand(0, Math.PI * 2),
          });
          return;
        }
      }
    }

    spawnBonus() {
      const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);
      const spawnY = -70;

      for (const lane of lanes) {
        // Ne pas poser un bonus directement sur un obstacle ou une voiture
        const overlaps = [...this.traffic, ...this.obstacles].some(
          (item) => item.lane === lane && Math.abs(item.y - spawnY) < 120,
        );
        if (!overlaps) {
          const roll = Math.random();
          let tier = 1;
          let points = 50;
          let color = "#ffd166";
          if (roll > 0.65) {
            tier = 2;
            points = 150;
            color = "#00e5ff";
          }
          if (roll > 0.9) {
            tier = 3;
            points = 250;
            color = "#ff4ecd";
          }

          this.bonuses.push({
            lane,
            x: LANE_CENTERS[lane],
            y: spawnY,
            r: 16,
            tier,
            points,
            color,
            angle: 0,
          });
          return;
        }
      }
    }

    /* ------------------------------------------------------------------------
       MISE À JOUR DE LA SIMULATION
       ------------------------------------------------------------------------ */
    loop(now) {
      if (!this.lastTime) this.lastTime = now;
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;

      this.update(dt);
      this.render();

      requestAnimationFrame((t) => this.loop(t));
    }

    update(dt) {
      // Légère animation de route en arrière-plan sur l'écran d'accueil
      if (this.state === CONFIG.STATES.MENU) {
        this.roadScroll = (this.roadScroll + 160 * dt) % 80;
        this.updateScenery(160, dt);
        return;
      }

      if (
        this.state === CONFIG.STATES.PAUSED ||
        this.state === CONFIG.STATES.GAMEOVER
      ) {
        return;
      }

      // Effet de secousse d'écran
      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
      }

      // Séquence d'impact avant l'écran Game Over
      if (this.state === CONFIG.STATES.CRASHING) {
        this.crashTimer -= dt;
        this.speed = lerp(this.speed, 0, dt * 5);
        this.roadScroll = (this.roadScroll + this.speed * dt) % 80;
        this.updateParticles(dt);
        this.updateFloatingTexts(dt);
        if (this.crashTimer <= 0) {
          this.finishGameOver();
        }
        return;
      }

      // --- ÉTAT : PLAYING ---
      this.elapsed += dt;

      // Difficulté progressive : la vitesse de base augmente avec le temps
      this.baseSpeed = Math.min(
        CONFIG.MAX_BASE_SPEED,
        CONFIG.BASE_START_SPEED + this.elapsed * CONFIG.SPEED_GROWTH_PER_SEC,
      );

      // Contrôle d'accélération / freinage du joueur
      this.player.boosting = this.input.up && !this.input.down;
      this.player.braking = this.input.down && !this.input.up;

      let targetSpeed = this.baseSpeed;
      if (this.player.boosting) targetSpeed = this.baseSpeed * 1.42;
      if (this.player.braking)
        targetSpeed = Math.max(190, this.baseSpeed * 0.62);

      this.speed = lerp(this.speed, targetSpeed, dt * 4.5);

      // Direction gauche / droite
      let dir = 0;
      if (this.input.left) dir -= 1;
      if (this.input.right) dir += 1;

      const targetVx = dir * CONFIG.PLAYER_STEER_SPEED;
      this.player.vx = lerp(this.player.vx, targetVx, dt * 13);
      this.player.x += this.player.vx * dt;

      // Maintenir le véhicule dans les limites de la chaussée
      const minX = CONFIG.ROAD_X + this.player.w * 0.5 + 4;
      const maxX = CONFIG.ROAD_X + CONFIG.ROAD_WIDTH - this.player.w * 0.5 - 4;
      if (this.player.x < minX) {
        this.player.x = minX;
        this.player.vx = 0;
      } else if (this.player.x > maxX) {
        this.player.x = maxX;
        this.player.vx = 0;
      }

      // Inclinaison visuelle du châssis lors des virages
      this.player.tilt = lerp(
        this.player.tilt,
        (this.player.vx / CONFIG.PLAYER_STEER_SPEED) * 0.14,
        dt * 12,
      );

      // Défilement de la route, distance et score
      this.roadScroll = (this.roadScroll + this.speed * dt) % 80;
      const kmh = this.speed * 0.3;
      this.distanceMeters += (kmh / 3.6) * dt;
      this.score += this.speed * 0.045 * dt * (this.player.boosting ? 1.3 : 1);

      // Audio moteur dynamique
      const speedRatio = clamp(
        (this.speed - 190) / (CONFIG.MAX_BASE_SPEED * 1.42 - 190),
        0,
        1,
      );
      this.audio.updateEngine(true, speedRatio);

      // Particules d'échappement / nitro lors de l'accélération
      if (this.player.boosting && Math.random() < 0.75) {
        this.particles.push({
          x: this.player.x + (Math.random() < 0.5 ? -10 : 10) + rand(-2, 2),
          y: this.player.y + this.player.h * 0.5 + 2,
          vx: rand(-18, 18),
          vy: rand(90, 180),
          size: rand(2.5, 5.5),
          life: 0.22,
          maxLife: 0.22,
          color: Math.random() < 0.5 ? "#00e5ff" : "#ffd166",
        });
      }

      // Lignes de vitesse sur les côtés à haute allure
      if (speedRatio > 0.35 && Math.random() < speedRatio * 0.65) {
        const isLeft = Math.random() < 0.5;
        this.speedLines.push({
          x: isLeft
            ? rand(8, CONFIG.ROAD_X - 10)
            : rand(
                CONFIG.ROAD_X + CONFIG.ROAD_WIDTH + 10,
                CONFIG.LOGICAL_WIDTH - 8,
              ),
          y: -40,
          len: rand(35, 85),
          alpha: rand(0.25, 0.55),
        });
      }

      // Mise à jour du décor
      this.updateScenery(this.speed, dt);

      // Apparition progressive du trafic, des obstacles et des bonus
      const difficulty = clamp(this.elapsed / 90, 0, 1);

      this.trafficTimer -= dt;
      if (this.trafficTimer <= 0) {
        this.spawnTraffic();
        this.trafficTimer = rand(
          lerp(1.25, 0.52, difficulty),
          lerp(1.85, 0.85, difficulty),
        );
      }

      this.obstacleTimer -= dt;
      if (this.obstacleTimer <= 0) {
        this.spawnObstacle();
        this.obstacleTimer = rand(
          lerp(3.2, 1.35, difficulty),
          lerp(4.8, 2.2, difficulty),
        );
      }

      this.bonusTimer -= dt;
      if (this.bonusTimer <= 0) {
        this.spawnBonus();
        this.bonusTimer = rand(2.2, 4.0);
      }

      this.updateTraffic(dt);
      this.updateObstacles(dt);
      this.updateBonuses(dt);
      this.updateParticles(dt);
      this.updateFloatingTexts(dt);
      this.updateHUD();
    }

    updateScenery(scrollSpeed, dt) {
      for (let i = this.scenery.length - 1; i >= 0; i--) {
        const s = this.scenery[i];
        s.y += scrollSpeed * dt;
        if (s.y > this.logicalHeight + 80) {
          this.scenery.splice(i, 1);
        }
      }

      // Maintenir une densité régulière en haut de l'écran
      let minY = this.logicalHeight;
      for (const s of this.scenery) {
        if (s.y < minY) minY = s.y;
      }
      if (minY > -40) {
        this.spawnSceneryRow(minY - 75);
      }

      for (let i = this.speedLines.length - 1; i >= 0; i--) {
        const line = this.speedLines[i];
        line.y += this.speed * 1.65 * dt;
        if (line.y > this.logicalHeight + 100) {
          this.speedLines.splice(i, 1);
        }
      }

      for (let i = this.skidMarks.length - 1; i >= 0; i--) {
        this.skidMarks[i].y += scrollSpeed * dt;
        if (this.skidMarks[i].y > this.logicalHeight + 100) {
          this.skidMarks.splice(i, 1);
        }
      }
    }

    updateTraffic(dt) {
      for (let i = this.traffic.length - 1; i >= 0; i--) {
        const car = this.traffic[i];
        car.braking = false;

        // Éviter que les voitures IA ne se chevauchent dans la même voie
        for (const other of this.traffic) {
          if (other !== car && other.lane === car.lane && other.y < car.y) {
            const gap = car.y - car.h * 0.5 - (other.y + other.h * 0.5);
            if (gap < 36 && car.speed > other.speed) {
              car.speed = other.speed;
              car.braking = true;
            }
          }
        }

        const relativeSpeed = this.speed - car.speed;
        car.y += relativeSpeed * dt;

        // Détection de collision avec une hitbox légèrement tolérante (82%)
        const hitW = (this.player.w + car.w) * 0.41;
        const hitH = (this.player.h + car.h) * 0.42;
        const dx = Math.abs(this.player.x - car.x);
        const dy = Math.abs(this.player.y - car.y);

        if (dx < hitW && dy < hitH) {
          this.triggerCollision(
            (this.player.x + car.x) * 0.5,
            (this.player.y + car.y) * 0.5,
          );
          return;
        }

        // Bonus de frôlement ("Near Miss") si le joueur passe tout près sans toucher
        if (
          !car.nearMissed &&
          dy < hitH + 14 &&
          dx < hitW + 18 &&
          car.y > this.player.y - 10
        ) {
          car.nearMissed = true;
          this.score += 25;
          this.audio.playNearMiss();
          this.floatingTexts.push({
            x: this.player.x,
            y: this.player.y - 45,
            text: "FRÔLEMENT +25",
            color: "#38bdf8",
            life: 0.75,
          });
        }

        if (car.y > this.logicalHeight + 140) {
          this.traffic.splice(i, 1);
        }
      }
    }

    updateObstacles(dt) {
      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const obs = this.obstacles[i];
        obs.y += this.speed * dt;
        obs.pulse += dt * 7;

        const hitW = (this.player.w + obs.w) * 0.4;
        const hitH = (this.player.h + obs.h) * 0.4;

        if (
          Math.abs(this.player.x - obs.x) < hitW &&
          Math.abs(this.player.y - obs.y) < hitH
        ) {
          this.triggerCollision(obs.x, obs.y);
          return;
        }

        if (obs.y > this.logicalHeight + 100) {
          this.obstacles.splice(i, 1);
        }
      }
    }

    updateBonuses(dt) {
      for (let i = this.bonuses.length - 1; i >= 0; i--) {
        const b = this.bonuses[i];
        b.y += this.speed * dt;
        b.angle += dt * 4.5;

        const dx = Math.abs(this.player.x - b.x);
        const dy = Math.abs(this.player.y - b.y);
        if (dx < this.player.w * 0.5 + b.r && dy < this.player.h * 0.5 + b.r) {
          // Bonus récupéré !
          this.score += b.points;
          this.audio.playBonus(b.tier);

          // Effet visuel de collecte
          for (let p = 0; p < 14; p++) {
            const ang = (Math.PI * 2 * p) / 14;
            const spd = rand(65, 160);
            this.particles.push({
              x: b.x,
              y: b.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              size: rand(3, 5.5),
              life: 0.45,
              maxLife: 0.45,
              color: b.color,
            });
          }

          this.floatingTexts.push({
            x: b.x,
            y: b.y - 16,
            text: `+${b.points}`,
            color: b.color,
            life: 0.85,
          });

          this.bonuses.splice(i, 1);
          continue;
        }

        if (b.y > this.logicalHeight + 80) {
          this.bonuses.splice(i, 1);
        }
      }
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
        }
      }
    }

    updateFloatingTexts(dt) {
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ft = this.floatingTexts[i];
        ft.y -= 52 * dt;
        ft.life -= dt;
        if (ft.life <= 0) {
          this.floatingTexts.splice(i, 1);
        }
      }
    }

    updateHUD() {
      this.ui.score.textContent = Math.floor(this.score).toLocaleString(
        "fr-FR",
      );
      this.ui.distance.textContent = this.formatDistance(this.distanceMeters);
      const kmh = Math.round(this.speed * 0.3);
      this.ui.speed.textContent = `${kmh} km/h`;
      const barPct = clamp(((kmh - 55) / 260) * 100, 10, 100);
      this.ui.speedFill.style.width = `${barPct}%`;
    }

    /* ------------------------------------------------------------------------
       RENDU GRAPHIQUE SUR CANVAS
       ------------------------------------------------------------------------ */
    render() {
      const ctx = this.ctx;
      const w = CONFIG.LOGICAL_WIDTH;
      const h = this.logicalHeight;

      ctx.save();

      // Appliquer la secousse lors d'une collision
      if (this.shakeTime > 0) {
        const intensity = (this.shakeTime / 0.55) * this.shakeMagnitude;
        ctx.translate(rand(-intensity, intensity), rand(-intensity, intensity));
      }

      this.drawEnvironment(ctx, w, h);
      this.drawSkidMarks(ctx);
      this.drawObstacles(ctx);
      this.drawBonuses(ctx);
      this.drawTraffic(ctx);
      this.drawPlayer(ctx);
      this.drawSceneryObjects(ctx);
      this.drawSpeedLines(ctx);
      this.drawParticles(ctx);
      this.drawFloatingTexts(ctx);

      ctx.restore();
    }

    drawEnvironment(ctx, w, h) {
      // Herbe de base
      ctx.fillStyle = "#1f5e2c";
      ctx.fillRect(0, 0, w, h);

      // Bandes d'herbe alternées pour accentuer l'impression de vitesse
      ctx.fillStyle = "#256d34";
      const bandH = 80;
      const startY = (this.roadScroll % (bandH * 2)) - bandH * 2;
      for (let y = startY; y < h; y += bandH * 2) {
        ctx.fillRect(0, y, CONFIG.ROAD_X, bandH);
        ctx.fillRect(
          CONFIG.ROAD_X + CONFIG.ROAD_WIDTH,
          y,
          w - (CONFIG.ROAD_X + CONFIG.ROAD_WIDTH),
          bandH,
        );
      }

      // Bordures / Vibreurs rouge et blanc
      const curbW = 10;
      const curbH = 40;
      const curbStart = (this.roadScroll % (curbH * 2)) - curbH * 2;
      for (let y = curbStart; y < h; y += curbH) {
        const isRed = Math.floor((y - curbStart) / curbH) % 2 === 0;
        ctx.fillStyle = isRed ? "#ef4444" : "#f8fafc";
        ctx.fillRect(CONFIG.ROAD_X - curbW, y, curbW, curbH + 1);
        ctx.fillRect(CONFIG.ROAD_X + CONFIG.ROAD_WIDTH, y, curbW, curbH + 1);
      }

      // Asphalte de la route
      ctx.fillStyle = "#272b36";
      ctx.fillRect(CONFIG.ROAD_X, 0, CONFIG.ROAD_WIDTH, h);

      // Légères bandes de roulement sombres dans chaque voie
      ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
      for (let i = 0; i < CONFIG.LANE_COUNT; i++) {
        ctx.fillRect(LANE_CENTERS[i] - 24, 0, 48, h);
      }

      // Lignes continues blanches sur les bords de la route
      ctx.fillStyle = "rgba(248, 250, 252, 0.85)";
      ctx.fillRect(CONFIG.ROAD_X + 4, 0, 4, h);
      ctx.fillRect(CONFIG.ROAD_X + CONFIG.ROAD_WIDTH - 8, 0, 4, h);

      // Marquages pointillés animés entre les 3 voies
      ctx.fillStyle = "rgba(248, 250, 252, 0.78)";
      const dashPeriod = 80;
      const dashLen = 42;
      const dashStart = (this.roadScroll % dashPeriod) - dashPeriod;

      for (let laneDiv = 1; laneDiv < CONFIG.LANE_COUNT; laneDiv++) {
        const x = CONFIG.ROAD_X + laneDiv * CONFIG.LANE_WIDTH - 2.5;
        for (let y = dashStart; y < h; y += dashPeriod) {
          drawRoundedRect(ctx, x, y, 5, dashLen, 2);
          ctx.fill();
        }
      }
    }

    drawSkidMarks(ctx) {
      for (const sm of this.skidMarks) {
        ctx.fillStyle = `rgba(15, 17, 21, ${sm.alpha})`;
        ctx.fillRect(sm.x - 3, sm.y, 6, sm.h);
      }
    }

    drawSceneryObjects(ctx) {
      for (const s of this.scenery) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.scale(s.scale, s.scale);

        if (s.kind === "tree") {
          // Ombre portée
          ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
          ctx.beginPath();
          ctx.ellipse(6, 8, 20, 17, 0, 0, Math.PI * 2);
          ctx.fill();

          // Feuillage externe
          ctx.fillStyle = `hsl(${s.hue}, 58%, 26%)`;
          ctx.beginPath();
          ctx.arc(0, 0, 20, 0, Math.PI * 2);
          ctx.fill();

          // Feuillage intermédiaire
          ctx.fillStyle = `hsl(${s.hue}, 62%, 36%)`;
          ctx.beginPath();
          ctx.arc(-3, -3, 14, 0, Math.PI * 2);
          ctx.fill();

          // Reflet
          ctx.fillStyle = `hsl(${s.hue}, 68%, 46%)`;
          ctx.beginPath();
          ctx.arc(-6, -6, 7, 0, Math.PI * 2);
          ctx.fill();
        } else if (s.kind === "bush") {
          ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
          ctx.beginPath();
          ctx.ellipse(3, 4, 13, 10, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `hsl(${s.hue}, 55%, 32%)`;
          ctx.beginPath();
          ctx.arc(-4, 0, 9, 0, Math.PI * 2);
          ctx.arc(5, 1, 8, 0, Math.PI * 2);
          ctx.arc(0, -4, 8, 0, Math.PI * 2);
          ctx.fill();
        } else if (s.kind === "lamp") {
          // Lampadaire en bord de chaussée
          ctx.fillStyle = "#64748b";
          const dir = s.side === "left" ? 1 : -1;
          ctx.fillRect(-2, -2, dir * 16, 4);
          ctx.beginPath();
          ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = "rgba(253, 224, 71, 0.22)";
          ctx.beginPath();
          ctx.arc(dir * 14, 0, 16, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = "#fef08a";
          ctx.beginPath();
          ctx.arc(dir * 14, 0, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }
    }

    drawCar(ctx, x, y, w, h, color, options = {}) {
      const {
        tilt = 0,
        isPlayer = false,
        isTruck = false,
        isTaxi = false,
        braking = false,
      } = options;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);

      const hw = w / 2;
      const hh = h / 2;

      // Faisceaux de phares vers l'avant
      const beamGrad = ctx.createLinearGradient(
        0,
        -hh,
        0,
        -hh - (isPlayer ? 95 : 55),
      );
      beamGrad.addColorStop(
        0,
        isPlayer ? "rgba(224, 242, 254, 0.36)" : "rgba(254, 249, 195, 0.22)",
      );
      beamGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(-hw + 5, -hh + 2);
      ctx.lineTo(-hw - 16, -hh - (isPlayer ? 95 : 55));
      ctx.lineTo(hw + 16, -hh - (isPlayer ? 95 : 55));
      ctx.lineTo(hw - 5, -hh + 2);
      ctx.closePath();
      ctx.fill();

      // Ombre portée du véhicule
      ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
      drawRoundedRect(ctx, -hw + 4, -hh + 6, w, h, 10);
      ctx.fill();

      // 4 roues
      ctx.fillStyle = "#0f172a";
      const wheelH = isTruck ? 16 : 13;
      ctx.fillRect(-hw - 3, -hh + 11, 5, wheelH);
      ctx.fillRect(hw - 2, -hh + 11, 5, wheelH);
      ctx.fillRect(-hw - 3, hh - 11 - wheelH, 5, wheelH);
      ctx.fillRect(hw - 2, hh - 11 - wheelH, 5, wheelH);

      // Carrosserie principale
      ctx.fillStyle = color;
      drawRoundedRect(ctx, -hw, -hh, w, h, isTruck ? 7 : 11);
      ctx.fill();

      // Détails spécifiques joueur : doubles bandes de course + aileron
      if (isPlayer) {
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(-5.5, -hh + 1, 4, h - 2);
        ctx.fillRect(1.5, -hh + 1, 4, h - 2);
      }

      if (isTruck) {
        // Cabine + remorque
        ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
        drawRoundedRect(ctx, -hw + 4, -hh + 28, w - 8, h - 34, 4);
        ctx.fill();
        // Pare-brise camion
        ctx.fillStyle = "#0f172a";
        drawRoundedRect(ctx, -hw + 5, -hh + 7, w - 10, 14, 3);
        ctx.fill();
      } else {
        // Habitacle / vitres
        ctx.fillStyle = "#0f172a";
        drawRoundedRect(ctx, -hw + 5, -hh + 17, w - 10, h - 34, 7);
        ctx.fill();

        // Toit
        ctx.fillStyle = color;
        drawRoundedRect(ctx, -hw + 7, -hh + 28, w - 14, h - 56, 4);
        ctx.fill();

        if (isPlayer) {
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(-5.5, -hh + 28, 4, h - 56);
          ctx.fillRect(1.5, -hh + 28, 4, h - 56);
        }

        // Reflet pare-brise avant
        ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
        ctx.beginPath();
        ctx.moveTo(-hw + 8, -hh + 19);
        ctx.lineTo(hw - 12, -hh + 19);
        ctx.lineTo(-hw + 14, -hh + 26);
        ctx.closePath();
        ctx.fill();
      }

      // Signe de Taxi sur le toit
      if (isTaxi) {
        ctx.fillStyle = "#0f172a";
        drawRoundedRect(ctx, -8, -4, 16, 8, 2);
        ctx.fill();
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(-5, -2, 10, 4);
      }

      // Aileron arrière du joueur
      if (isPlayer) {
        ctx.fillStyle = "#0f172a";
        drawRoundedRect(ctx, -hw + 2, hh - 7, w - 4, 5, 2);
        ctx.fill();
      }

      // Phares avant
      ctx.fillStyle = "#fef9c3";
      drawRoundedRect(ctx, -hw + 4, -hh + 1, 8, 4, 1.5);
      ctx.fill();
      drawRoundedRect(ctx, hw - 12, -hh + 1, 8, 4, 1.5);
      ctx.fill();

      // Feux arrière (plus lumineux en freinage)
      ctx.fillStyle = braking ? "#ff1e42" : "#991b1b";
      drawRoundedRect(ctx, -hw + 4, hh - 4, 8, 3.5, 1.5);
      ctx.fill();
      drawRoundedRect(ctx, hw - 12, hh - 4, 8, 3.5, 1.5);
      ctx.fill();

      if (braking) {
        ctx.fillStyle = "rgba(255, 30, 66, 0.45)";
        ctx.beginPath();
        ctx.arc(-hw + 8, hh, 10, 0, Math.PI * 2);
        ctx.arc(hw - 8, hh, 10, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    drawPlayer(ctx) {
      this.drawCar(
        ctx,
        this.player.x,
        this.player.y,
        this.player.w,
        this.player.h,
        "#ef233c",
        {
          tilt: this.player.tilt,
          isPlayer: true,
          braking: this.player.braking,
        },
      );
    }

    drawTraffic(ctx) {
      for (const car of this.traffic) {
        this.drawCar(ctx, car.x, car.y, car.w, car.h, car.color, {
          isTruck: car.type === "truck",
          isTaxi: car.type === "taxi",
          braking: car.braking,
        });
      }
    }

    drawObstacles(ctx) {
      for (const obs of this.obstacles) {
        ctx.save();
        ctx.translate(obs.x, obs.y);

        if (obs.kind === "cone") {
          // Ombre
          ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
          ctx.beginPath();
          ctx.arc(3, 4, 13, 0, Math.PI * 2);
          ctx.fill();
          // Socle orange
          ctx.fillStyle = "#ea580c";
          drawRoundedRect(ctx, -12, -12, 24, 24, 4);
          ctx.fill();
          // Anneau blanc puis sommet orange
          ctx.fillStyle = "#f8fafc";
          ctx.beginPath();
          ctx.arc(0, 0, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fb923c";
          ctx.beginPath();
          ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (obs.kind === "barrier") {
          // Ombre
          ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
          drawRoundedRect(ctx, -obs.w / 2 + 3, -obs.h / 2 + 5, obs.w, obs.h, 4);
          ctx.fill();

          // Barrière rayée rouge & blanc
          ctx.fillStyle = "#f8fafc";
          drawRoundedRect(ctx, -obs.w / 2, -obs.h / 2, obs.w, obs.h, 4);
          ctx.fill();

          ctx.fillStyle = "#ef4444";
          for (let sx = -obs.w / 2 + 4; sx < obs.w / 2 - 6; sx += 16) {
            ctx.fillRect(sx, -obs.h / 2, 8, obs.h);
          }

          // Gyrophare clignotant
          const blink = Math.sin(obs.pulse) > 0;
          ctx.fillStyle = blink ? "#facc15" : "#92400e";
          ctx.beginPath();
          ctx.arc(0, 0, 5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Rocher / Débris de chaussée
          ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
          ctx.beginPath();
          ctx.ellipse(3, 5, 18, 15, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = "#64748b";
          ctx.beginPath();
          ctx.moveTo(-16, 4);
          ctx.lineTo(-10, -13);
          ctx.lineTo(6, -15);
          ctx.lineTo(17, -2);
          ctx.lineTo(12, 13);
          ctx.lineTo(-8, 15);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = "#94a3b8";
          ctx.beginPath();
          ctx.moveTo(-8, -9);
          ctx.lineTo(5, -11);
          ctx.lineTo(10, -2);
          ctx.lineTo(-4, 1);
          ctx.closePath();
          ctx.fill();
        }

        ctx.restore();
      }
    }

    drawBonuses(ctx) {
      for (const b of this.bonuses) {
        ctx.save();
        ctx.translate(b.x, b.y);

        // Halo lumineux pulsant
        const pulse = 1 + Math.sin(b.angle * 1.5) * 0.14;
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        ctx.arc(0, 0, b.r * 1.45 * pulse, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 1;
        ctx.rotate(b.angle * 0.45);

        if (b.tier === 1) {
          // Pièce d'or (+50)
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.arc(0, 0, b.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = "#78350f";
          ctx.font = "bold 14px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("★", 0, 1);
        } else {
          // Étoile / Gemme Turbo (+150 ou +250)
          ctx.fillStyle = b.color;
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const rad = i % 2 === 0 ? b.r * 1.1 : b.r * 0.5;
            const ang = (Math.PI * i) / 4;
            const px = Math.cos(ang) * rad;
            const py = Math.sin(ang) * rad;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }

        ctx.restore();
      }
    }

    drawSpeedLines(ctx) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      for (const line of this.speedLines) {
        ctx.globalAlpha = line.alpha;
        ctx.beginPath();
        ctx.moveTo(line.x, line.y);
        ctx.lineTo(line.x, line.y + line.len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    drawParticles(ctx) {
      for (const p of this.particles) {
        ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawFloatingTexts(ctx) {
      ctx.font = "900 16px sans-serif";
      ctx.textAlign = "center";
      for (const ft of this.floatingTexts) {
        ctx.globalAlpha = clamp(ft.life / 0.85, 0, 1);
        ctx.fillStyle = "#090d16";
        ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
      }
      ctx.globalAlpha = 1;
    }
  }

  /* ==========================================================================
     INITIALISATION AU CHARGEMENT DE LA PAGE
     ========================================================================== */
  window.addEventListener("DOMContentLoaded", () => {
    new RacingGame();
  });
})();
