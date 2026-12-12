/* ============================================================
   Волны времени — самодостаточная версия без сборщика.
   Всё приложение: экраны, звук (Web Audio), виброотклик,
   Telegram Mini App, сохранение артефакта в PNG.
   ============================================================ */
(function () {
  "use strict";

  var DATA = window.__VOLNY_DATA__ || {};
  var EPOCHS = DATA.epochs || [];
  var QUESTIONS = DATA.questions || [];
  var PLATZKART_EVENTS = DATA.platzkartEvents || [];
  var DILEMMA_PAIRS = DATA.dilemmaPairs || [];
  var GAME_MODES = DATA.gameModes || [];
  var GAME_SETTINGS = DATA.gameSettings || [];
  var SECRET_ROLES = DATA.secretRoles || [];
  var TIME_CAPSULE_SEEDS = DATA.timeCapsuleSeeds || [];

  var MIN_PLAYERS = 2;
  var MAX_PLAYERS = 10;
  var TUNER_MIN = 88;
  var TUNER_MAX = 108;
  var TUNER_STEP = 0.1;
  var HOLD_DURATION = 2000;

  var CONFIG_KEY = "volny-vremeni:game-config";
  var SESSION_KEY = "volny-vremeni:session";
  var SOUND_KEY = "volny-vremeni:sound-enabled";

  /* ---------- Утилиты ---------- */
  function el(tag, props, children) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        var value = props[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "class") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key === "html") node.innerHTML = value;
        else if (key === "style" && typeof value === "object") {
          Object.assign(node.style, value);
        } else if (key.indexOf("on") === 0 && typeof value === "function") {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (value === true) node.setAttribute(key, "");
        else node.setAttribute(key, value);
      });
    }
    appendChildren(node, children);
    return node;
  }

  function appendChildren(node, children) {
    if (children === null || children === undefined) return;
    if (Array.isArray(children)) {
      children.forEach(function (child) {
        appendChildren(node, child);
      });
      return;
    }
    if (typeof children === "string" || typeof children === "number") {
      node.appendChild(document.createTextNode(String(children)));
      return;
    }
    if (children instanceof Node) node.appendChild(children);
  }

  function shuffle(items) {
    var result = items.slice();
    for (var i = result.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = result[i];
      result[i] = result[j];
      result[j] = tmp;
    }
    return result;
  }

  function uid(prefix) {
    return (
      prefix + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8)
    );
  }

  function plural(count, one, few, many) {
    var mod10 = count % 10;
    var mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
    return many;
  }

  /* ---------- Telegram Mini App ---------- */
  var tg = null;
  function initTelegram() {
    try {
      var sdk = window.Telegram && window.Telegram.WebApp;
      if (!sdk) return;
      tg = sdk;
      tg.ready();
      if (typeof tg.expand === "function") tg.expand();
      if (typeof tg.setHeaderColor === "function") tg.setHeaderColor("#1d130a");
    } catch (err) {
      tg = null;
    }
  }

  function haptic(pattern) {
    try {
      if (tg && tg.HapticFeedback) {
        if (pattern === "spin" || pattern === "tick") {
          tg.HapticFeedback.selectionChanged();
        } else if (pattern === "medium") {
          tg.HapticFeedback.impactOccurred("medium");
        } else {
          tg.HapticFeedback.impactOccurred("light");
        }
        return;
      }
    } catch (err) {
      /* ignore */
    }
    var patterns = {
      light: 10,
      medium: 24,
      tick: 6,
      spin: [4, 12, 4, 12],
    };
    try {
      if (navigator.vibrate) navigator.vibrate(patterns[pattern] || 10);
    } catch (err) {
      /* ignore */
    }
  }

  /* ---------- Звук (Web Audio, без mp3) ---------- */
  var audioEngine = null;
  function getAudio() {
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioEngine || audioEngine.ctx.state === "closed") {
      var ctx = new Ctor();
      var master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      audioEngine = { ctx: ctx, master: master };
    }
    return audioEngine;
  }

  function unlockAudio() {
    var engine = getAudio();
    if (engine && engine.ctx.state === "suspended") engine.ctx.resume();
  }

  function noiseBuffer(ctx, seconds) {
    var length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function playNoise(ctx, dest, o) {
    var source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, o.duration);
    var filter = ctx.createBiquadFilter();
    filter.type = o.type || "lowpass";
    filter.frequency.setValueAtTime(o.frequency || 1200, o.start);
    if (o.frequencyEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, o.frequencyEnd),
        o.start + o.duration
      );
    }
    filter.Q.value = o.q || 0.7;
    var amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, o.start);
    amp.gain.exponentialRampToValueAtTime(
      o.gain,
      o.start + Math.min(0.01, o.duration / 4)
    );
    amp.gain.exponentialRampToValueAtTime(0.0001, o.start + o.duration);
    source.connect(filter);
    filter.connect(amp);
    amp.connect(dest);
    source.start(o.start);
    source.stop(o.start + o.duration);
  }

  function playTone(ctx, dest, o) {
    var osc = ctx.createOscillator();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.frequency, o.start);
    if (o.frequencyEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, o.frequencyEnd),
        o.start + o.duration
      );
    }
    var amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, o.start);
    amp.gain.exponentialRampToValueAtTime(
      o.gain,
      o.start + Math.min(0.012, o.duration / 3)
    );
    amp.gain.exponentialRampToValueAtTime(0.0001, o.start + o.duration);
    osc.connect(amp);
    amp.connect(dest);
    osc.start(o.start);
    osc.stop(o.start + o.duration);
  }

  var SYNTHS = {
    "mouse-click": function (ctx, d, n) {
      playNoise(ctx, d, {
        start: n,
        duration: 0.045,
        gain: 0.5,
        type: "bandpass",
        frequency: 2400,
        frequencyEnd: 900,
        q: 1.2,
      });
      playTone(ctx, d, {
        start: n,
        duration: 0.03,
        gain: 0.15,
        frequency: 1800,
        frequencyEnd: 600,
        type: "square",
      });
    },
    icq: function (ctx, d, n) {
      playTone(ctx, d, {
        start: n,
        duration: 0.14,
        gain: 0.28,
        frequency: 1180,
        type: "sine",
      });
      playTone(ctx, d, {
        start: n + 0.16,
        duration: 0.18,
        gain: 0.26,
        frequency: 880,
        frequencyEnd: 620,
        type: "sine",
      });
      playTone(ctx, d, {
        start: n + 0.16,
        duration: 0.18,
        gain: 0.1,
        frequency: 1760,
        frequencyEnd: 1240,
        type: "triangle",
      });
    },
    "tape-rewind": function (ctx, d, n) {
      playNoise(ctx, d, {
        start: n,
        duration: 0.75,
        gain: 0.28,
        type: "bandpass",
        frequency: 700,
        frequencyEnd: 3200,
        q: 0.9,
      });
      playNoise(ctx, d, {
        start: n,
        duration: 0.75,
        gain: 0.12,
        type: "highpass",
        frequency: 1500,
      });
      playTone(ctx, d, {
        start: n,
        duration: 0.7,
        gain: 0.06,
        frequency: 120,
        frequencyEnd: 520,
        type: "sawtooth",
      });
    },
    "vhs-noise": function (ctx, d, n) {
      playNoise(ctx, d, {
        start: n,
        duration: 0.6,
        gain: 0.14,
        type: "lowpass",
        frequency: 900,
      });
      playNoise(ctx, d, {
        start: n + 0.1,
        duration: 0.5,
        gain: 0.1,
        type: "bandpass",
        frequency: 4200,
        frequencyEnd: 2600,
        q: 0.6,
      });
      playTone(ctx, d, {
        start: n,
        duration: 0.5,
        gain: 0.05,
        frequency: 60,
        type: "sine",
      });
    },
    "vinyl-crackle": function (ctx, d, n) {
      for (var i = 0; i < 14; i += 1) {
        playNoise(ctx, d, {
          start: n + Math.random() * 0.9,
          duration: 0.012 + Math.random() * 0.02,
          gain: 0.12 + Math.random() * 0.18,
          type: "bandpass",
          frequency: 1800 + Math.random() * 3200,
          q: 1.4,
        });
      }
      playNoise(ctx, d, {
        start: n,
        duration: 1.0,
        gain: 0.05,
        type: "lowpass",
        frequency: 1400,
      });
    },
    "phone-click": function (ctx, d, n) {
      playNoise(ctx, d, {
        start: n,
        duration: 0.05,
        gain: 0.45,
        type: "bandpass",
        frequency: 1600,
        frequencyEnd: 500,
        q: 1.0,
      });
      playTone(ctx, d, {
        start: n,
        duration: 0.09,
        gain: 0.18,
        frequency: 320,
        frequencyEnd: 180,
        type: "square",
      });
      playNoise(ctx, d, {
        start: n + 0.09,
        duration: 0.04,
        gain: 0.22,
        type: "bandpass",
        frequency: 900,
        q: 1.2,
      });
    },
  };

  var soundEnabled = true;
  function loadSoundPref() {
    try {
      var stored = localStorage.getItem(SOUND_KEY);
      if (stored !== null) soundEnabled = stored === "true";
    } catch (err) {
      /* ignore */
    }
  }
  function toggleSound() {
    soundEnabled = !soundEnabled;
    try {
      localStorage.setItem(SOUND_KEY, String(soundEnabled));
    } catch (err) {
      /* ignore */
    }
    if (soundEnabled) unlockAudio();
    updateSoundButton();
    return soundEnabled;
  }
  function play(name, pattern) {
    haptic(pattern || "light");
    if (!soundEnabled) return;
    var engine = getAudio();
    if (!engine) return;
    if (engine.ctx.state === "suspended") engine.ctx.resume();
    var synth = SYNTHS[name];
    if (!synth) return;
    synth(engine.ctx, engine.master, engine.ctx.currentTime);
  }

  /* ---------- Тосты ---------- */
  function toast(title, description, kind) {
    var root = document.getElementById("toast-root");
    if (!root) return;
    var node = el("div", { class: "toast " + (kind || "") }, [
      el("div", { class: "toast-title", text: title }),
      description
        ? el("div", { class: "toast-desc", text: description })
        : null,
    ]);
    root.appendChild(node);
    setTimeout(function () {
      node.style.opacity = "0";
      node.style.transform = "translateY(-6px)";
      setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 250);
    }, 3200);
  }

  /* ---------- Хранилище ---------- */
  function saveConfig(config) {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    } catch (err) {
      /* ignore */
    }
  }
  function loadConfig() {
    try {
      var raw = localStorage.getItem(CONFIG_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function emptySession() {
    return {
      startedAt: null,
      roleAssignments: [],
      quotes: [],
      impulses: [],
      events: [],
      provocateurUsedBy: null,
    };
  }
  var session = emptySession();
  function loadSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      session = {
        startedAt: parsed.startedAt || null,
        roleAssignments: parsed.roleAssignments || [],
        quotes: parsed.quotes || [],
        impulses: parsed.impulses || [],
        events: parsed.events || [],
        provocateurUsedBy: parsed.provocateurUsedBy || null,
      };
    } catch (err) {
      session = emptySession();
    }
  }
  function commitSession(next) {
    session = next;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    } catch (err) {
      /* ignore */
    }
  }
  function roleFor(player) {
    for (var i = 0; i < session.roleAssignments.length; i += 1) {
      if (session.roleAssignments[i].player === player) {
        return session.roleAssignments[i].roleId;
      }
    }
    return null;
  }
  function ensureTimerStarted() {
    if (session.startedAt === null) {
      commitSession(Object.assign({}, session, { startedAt: Date.now() }));
    }
  }
  function pushEvent(text, roleId) {
    var event = {
      id: uid("event"),
      text: text,
      roleId: roleId,
      createdAt: Date.now(),
    };
    return [event].concat(session.events).slice(0, 50);
  }
  function addQuote(text, author, savedBy) {
    text = (text || "").trim();
    if (!text) return false;
    var byArchivist = roleFor(savedBy) === "archivist";
    var quote = {
      id: uid("quote"),
      text: text,
      author: (author || "").trim() || savedBy,
      savedBy: savedBy,
      byArchivist: byArchivist,
      createdAt: Date.now(),
    };
    commitSession(
      Object.assign({}, session, {
        quotes: session.quotes.concat([quote]),
        events: pushEvent(
          byArchivist
            ? "Архивариус " + savedBy + " сохранил цитату в «Золотой фонд»"
            : savedBy + " сохранил цитату в «Золотой фонд»",
          byArchivist ? "archivist" : undefined
        ),
      })
    );
    return true;
  }
  function removeQuote(id) {
    commitSession(
      Object.assign({}, session, {
        quotes: session.quotes.filter(function (q) {
          return q.id !== id;
        }),
      })
    );
  }
  function sendImpulse(from, to, note) {
    if (!to || from === to) return false;
    var fromKeeper = roleFor(from) === "keeper";
    var impulse = {
      id: uid("impulse"),
      from: from,
      to: to,
      note: (note || "").trim(),
      fromKeeper: fromKeeper,
      seen: false,
      createdAt: Date.now(),
    };
    commitSession(
      Object.assign({}, session, {
        impulses: session.impulses.concat([impulse]),
        events: pushEvent(
          fromKeeper
            ? "Хранитель тепла " + from + " тайно поддержал " + to
            : from + " отправил тайный «Тёплый импульс» игроку " + to,
          fromKeeper ? "keeper" : undefined
        ),
      })
    );
    return true;
  }
  function markImpulsesSeen(to) {
    var changed = false;
    var next = session.impulses.map(function (imp) {
      if (imp.to === to && !imp.seen) {
        changed = true;
        return Object.assign({}, imp, { seen: true });
      }
      return imp;
    });
    if (changed) commitSession(Object.assign({}, session, { impulses: next }));
  }
  function activateProvocateur(player) {
    if (!player || session.provocateurUsedBy !== null) return false;
    if (roleFor(player) !== "provocateur") return false;
    commitSession(
      Object.assign({}, session, {
        provocateurUsedBy: player,
        events: pushEvent(
          "Провокатор искренности " +
            player +
            " активировал «А теперь по-настоящему»",
          "provocateur"
        ),
      })
    );
    return true;
  }

  /* ---------- Логика лобби ---------- */
  function getAvailableModes(count) {
    return GAME_MODES.filter(function (mode) {
      return count >= mode.minPlayers && count <= mode.maxPlayers;
    });
  }
  function getSettingById(id) {
    for (var i = 0; i < GAME_SETTINGS.length; i += 1) {
      if (GAME_SETTINGS[i].id === id) return GAME_SETTINGS[i];
    }
    return GAME_SETTINGS[0];
  }
  function getSecretRoleById(id) {
    for (var i = 0; i < SECRET_ROLES.length; i += 1) {
      if (SECRET_ROLES[i].id === id) return SECRET_ROLES[i];
    }
    return SECRET_ROLES[0];
  }
  function validateLobby(players, modeId) {
    if (players.length < MIN_PLAYERS) return "Нужно минимум 2 игрока";
    if (players.length > MAX_PLAYERS) return "Не больше 10 игроков";
    for (var i = 0; i < players.length; i += 1) {
      if (!players[i].trim()) return "Заполните все имена";
      if (players[i].trim().length > 20) return "Имя не длиннее 20 символов";
    }
    var modes = getAvailableModes(players.length);
    if (!modes.length) return "Для " + players.length + " игроков нет режима";
    var found = modes.some(function (mode) {
      return mode.id === modeId;
    });
    if (!found) return "Выбранный режим недоступен для этого состава";
    return "";
  }
  function assignSecretRoles(players) {
    if (!players.length) return [];
    var pool = [];
    for (var i = 0; i < players.length; i += 1) {
      pool.push(SECRET_ROLES[i % SECRET_ROLES.length].id);
    }
    var shuffledPool = shuffle(pool);
    var shuffledPlayers = shuffle(players.slice());
    return shuffledPlayers.map(function (player, index) {
      return { player: player, roleId: shuffledPool[index] };
    });
  }

  /* ---------- Колоды вопросов ---------- */
  function deckFor(epoch) {
    var deck = QUESTIONS.filter(function (q) {
      return q.epoch === epoch;
    });
    return shuffle(deck);
  }
  function getDilemmaForFrequency(frequency) {
    var clamped = Math.min(TUNER_MAX, Math.max(TUNER_MIN, frequency));
    var ratio = (clamped - TUNER_MIN) / (TUNER_MAX - TUNER_MIN);
    var index = Math.min(
      DILEMMA_PAIRS.length - 1,
      Math.floor(ratio * DILEMMA_PAIRS.length)
    );
    return DILEMMA_PAIRS[index];
  }
  function formatFrequency(f) {
    return f.toFixed(1) + " FM";
  }
  function pickPlatzkartEvent() {
    return PLATZKART_EVENTS[
      Math.floor(Math.random() * PLATZKART_EVENTS.length)
    ];
  }

  /* ============================================================
     Роутер и общий каркас
     ============================================================ */
  var app = document.getElementById("app");
  var currentScreen = "start";
  var cleanup = null;

  function navigate(screen, options) {
    if (typeof cleanup === "function") {
      cleanup();
      cleanup = null;
    }
    currentScreen = screen;
    app.innerHTML = "";
    var node;
    if (screen === "start") node = renderStart();
    else if (screen === "lobby") node = renderLobby();
    else if (screen === "roles") node = renderRoles();
    else if (screen === "round-2000s") node = renderRound2000s();
    else if (screen === "round-90s") node = renderRound90s();
    else if (screen === "round-60-80s") node = renderRound60s80s();
    else if (screen === "finale") node = renderFinale();
    else node = renderStart();
    app.appendChild(node);
    window.scrollTo(0, 0);
    void options;
  }

  function shell(className, content) {
    return el("div", { class: className + " min-h-[100vh] w-full" }, content);
  }

  function screenHead(kicker, title, subtitle, kickerClass, titleClass) {
    return el("div", { class: "text-center" }, [
      el("p", { class: kickerClass, text: kicker }),
      el("h1", { class: titleClass, text: title }),
      subtitle ? el("p", { class: "mt-1 text-sm", text: subtitle }) : null,
    ]);
  }

  /* ============================================================
     Экран 1: старт
     ============================================================ */
  function renderStart() {
    var button = el(
      "button",
      {
        class:
          "primary-btn h-14 w-full rounded-2xl text-base font-semibold card-hover",
        type: "button",
        onclick: function () {
          play("mouse-click", "medium");
          navigate("lobby");
        },
      },
      "▶ Начать вечер"
    );
    return shell("gradient-hero-vibrant", [
      el(
        "div",
        {
          class:
            "pattern-grid flex min-h-[100vh] items-center justify-center px-5 py-12",
        },
        [
          el(
            "div",
            {
              class: "w-full max-w-md text-center space-y-8 anim-in",
            },
            [
              el("div", { class: "flex flex-col items-center gap-5" }, [
                el("div", {
                  class:
                    "inline-flex h-20 w-20 items-center justify-center rounded-3xl bg-primary text-primary-foreground shadow-lg",
                  text: "◎",
                  style: { fontSize: "40px" },
                }),
                el("div", { class: "space-y-2" }, [
                  el("h1", {
                    class: "text-4xl font-bold tracking-tight sm:text-5xl",
                    text: "Волны времени",
                  }),
                  el("p", {
                    class: "text-base text-muted-foreground",
                    text: "Путешествие по трём эпохам за один вечер",
                  }),
                ]),
              ]),
              el("p", {
                class: "text-lg leading-relaxed",
                text: "Собирайте компанию, передавайте телефон по кругу и начинайте тёплый вечер вопросов, воспоминаний и музыки.",
              }),
              button,
            ]
          ),
        ]
      ),
    ]);
  }

  /* ============================================================
     Экран 2: лобби
     ============================================================ */
  function renderLobby() {
    var state = {
      players: ["", ""],
      modeId: "",
      settingId: "classic",
    };
    var modesWrap = el("div", { class: "space-y-3" });
    var settingsWrap = el("div", {
      class: "grid grid-cols-1 gap-3 sm:grid-cols-3",
    });
    var settingEffect = el("div", {
      class: "rounded-xl bg-muted/60 p-3 text-sm hidden",
    });
    var summary = el("div", { class: "space-y-3" });
    var startBtn = el(
      "button",
      {
        class:
          "primary-btn h-14 w-full rounded-2xl text-base font-semibold disabled:opacity-50",
        type: "button",
        onclick: handleStart,
      },
      "✦ Начать игру"
    );

    function activeModeId() {
      var modes = getAvailableModes(state.players.length);
      var found = modes.some(function (m) {
        return m.id === state.modeId;
      });
      return found ? state.modeId : modes.length ? modes[0].id : "";
    }

    function handleStart() {
      var modeId = activeModeId();
      var message = validateLobby(state.players, modeId);
      if (message) {
        toast("Нельзя начать игру", message, "error");
        return;
      }
      play("icq", "medium");
      var modes = getAvailableModes(state.players.length);
      var mode =
        modes.filter(function (m) {
          return m.id === modeId;
        })[0] || modes[0];
      var config = {
        players: state.players.map(function (n) {
          return n.trim();
        }),
        mode: mode,
        setting: getSettingById(state.settingId),
        createdAt: new Date().toISOString(),
      };
      saveConfig(config);
      toast(
        "Компания собрана!",
        "Режим «" +
          mode.title +
          "», сеттинг «" +
          config.setting.title +
          "». Передайте телефон — начинается тайная раздача ролей."
      );
      navigate("roles");
    }

    function renderPlayers(container) {
      container.innerHTML = "";
      state.players.forEach(function (name, index) {
        container.appendChild(
          el("div", { class: "flex items-center gap-2" }, [
            el("div", {
              class:
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary",
              text: String(index + 1),
            }),
            el("input", {
              class: "app-input h-11 text-base",
              value: name,
              placeholder: "Игрок " + (index + 1),
              "aria-label": "Имя игрока " + (index + 1),
              oninput: function (event) {
                state.players[index] = event.target.value;
                refresh();
              },
            }),
            el(
              "button",
              {
                class: "icon-btn",
                type: "button",
                "aria-label": "Удалить игрока " + (index + 1),
                disabled: state.players.length <= MIN_PLAYERS,
                onclick: function () {
                  if (state.players.length <= MIN_PLAYERS) return;
                  state.players.splice(index, 1);
                  renderPlayers(container);
                  refresh();
                },
              },
              "−"
            ),
          ])
        );
      });
      container.appendChild(
        el(
          "button",
          {
            class: "outline-btn h-11 w-full",
            type: "button",
            disabled: state.players.length >= MAX_PLAYERS,
            onclick: function () {
              if (state.players.length >= MAX_PLAYERS) return;
              state.players.push("");
              renderPlayers(container);
              refresh();
            },
          },
          "+ Добавить игрока"
        )
      );
    }

    function renderModes() {
      modesWrap.innerHTML = "";
      var modes = getAvailableModes(state.players.length);
      var active = activeModeId();
      if (!modes.length) {
        modesWrap.appendChild(
          el("p", {
            class: "text-sm text-muted-foreground",
            text: "Добавьте игроков, чтобы увидеть доступные режимы.",
          })
        );
        return;
      }
      modes.forEach(function (mode) {
        var isActive = mode.id === active;
        modesWrap.appendChild(
          el(
            "button",
            {
              class: "mode-btn " + (isActive ? "mode-btn-active" : ""),
              type: "button",
              onclick: function () {
                state.modeId = mode.id;
                renderModes();
              },
            },
            [
              el("span", { class: "mode-emoji", text: "◆" }),
              el("span", { class: "min-w-0 flex-1 space-y-0.5" }, [
                el("span", { class: "flex items-center gap-2" }, [
                  el("span", { class: "font-medium", text: mode.title }),
                  el("span", {
                    class: "badge",
                    text: mode.minPlayers + "–" + mode.maxPlayers,
                  }),
                ]),
                el("span", {
                  class: "block text-xs font-medium text-primary",
                  text: mode.tagline,
                }),
                el("span", {
                  class: "block text-xs text-muted-foreground",
                  text: mode.description,
                }),
              ]),
              isActive
                ? el("span", { class: "text-primary", text: "✓" })
                : null,
            ]
          )
        );
      });
    }

    function renderSettings() {
      settingsWrap.innerHTML = "";
      GAME_SETTINGS.forEach(function (setting) {
        var isActive = setting.id === state.settingId;
        settingsWrap.appendChild(
          el(
            "button",
            {
              class: "setting-btn " + (isActive ? "setting-btn-active" : ""),
              type: "button",
              onclick: function () {
                state.settingId = setting.id;
                renderSettings();
                refresh();
              },
            },
            [
              el("span", {
                class: "text-2xl",
                text:
                  setting.id === "classic"
                    ? "◉"
                    : setting.id === "platzkart"
                      ? "⛆"
                      : "♪",
              }),
              el("span", { class: "text-sm font-medium", text: setting.title }),
              el("span", {
                class: "text-xs text-muted-foreground",
                text: setting.tagline,
              }),
            ]
          )
        );
      });
      var active = getSettingById(state.settingId);
      settingEffect.innerHTML = "";
      settingEffect.classList.remove("hidden");
      settingEffect.appendChild(
        el("p", { class: "font-medium", text: "Как это повлияет на игру" })
      );
      settingEffect.appendChild(
        el("p", {
          class: "mt-1 text-muted-foreground",
          text: active.gameEffect,
        })
      );
    }

    function refresh() {
      renderModes();
      var modeId = activeModeId();
      var message = validateLobby(state.players, modeId);
      var filled = state.players.filter(function (n) {
        return n.trim();
      }).length;
      summary.innerHTML = "";
      summary.appendChild(
        rowLine("Игроков в составе", state.players.length + " / " + MAX_PLAYERS)
      );
      summary.appendChild(
        rowLine("Заполнено имён", filled + " / " + state.players.length)
      );
      summary.appendChild(el("hr", { class: "app-sep" }));
      if (message) {
        summary.appendChild(
          el("p", { class: "text-sm text-destructive", text: message })
        );
      }
      startBtn.disabled = Boolean(message);
      summary.appendChild(startBtn);
    }

    function rowLine(label, value) {
      return el("div", { class: "flex items-center justify-between text-sm" }, [
        el("span", { class: "text-muted-foreground", text: label }),
        el("span", { class: "font-semibold", text: value }),
      ]);
    }

    var playersWrap = el("div", { class: "space-y-3" });
    renderPlayers(playersWrap);
    renderSettings();
    refresh();

    return shell("gradient-hero-vibrant", [
      el("div", { class: "pattern-grid min-h-[100vh] px-4 py-8" }, [
        el("div", { class: "mx-auto w-full max-w-md space-y-5 anim-in" }, [
          screenHead(
            "Настройка вечера",
            "Настройка вечера",
            "Один телефон на всех — заполняйте по очереди и передавайте дальше."
          ),
          card([
            el("h3", { class: "card-title", text: "Кто за столом?" }),
            el("p", {
              class: "card-desc",
              text: "Передавайте телефон по кругу и вписывайте имена. От 2 до 10 игроков.",
            }),
            playersWrap,
          ]),
          card([
            el("h3", { class: "card-title", text: "Режим игры" }),
            el("p", {
              class: "card-desc",
              text: "Режимы подстраиваются под состав.",
            }),
            modesWrap,
          ]),
          card([
            el("h3", { class: "card-title", text: "Сеттинг вечера" }),
            el("p", {
              class: "card-desc",
              text: "Сеттинг меняет ход игры: события в пути или тёплая валюта вместо очков.",
            }),
            settingsWrap,
            settingEffect,
          ]),
          card([summary]),
        ]),
      ]),
    ]);
  }

  function card(children) {
    return el("div", { class: "app-card" }, children);
  }

  /* ============================================================
     Экран 3: тайные роли
     ============================================================ */
  function renderRoles() {
    var config = loadConfig();
    var assignments =
      config && config.players.length ? assignSecretRoles(config.players) : [];
    if (assignments.length) {
      commitSession(
        Object.assign({}, session, { roleAssignments: assignments })
      );
    }
    var container = el("div", {
      class: "mx-auto w-full max-w-md space-y-5 anim-in",
    });

    if (!assignments.length) {
      container.appendChild(
        el("div", { class: "flex flex-col items-center gap-4 text-center" }, [
          el("div", {
            class:
              "flex h-16 w-16 items-center justify-center rounded-full bg-muted text-muted-foreground",
            text: "🔒",
            style: { fontSize: "30px" },
          }),
          el("p", {
            class: "text-sm text-muted-foreground",
            text: "Сначала соберите компанию в лобби — там же распределятся роли.",
          }),
          el(
            "button",
            {
              class: "primary-btn h-12 rounded-2xl px-6",
              type: "button",
              onclick: function () {
                navigate("lobby");
              },
            },
            "Перейти в лобби"
          ),
        ])
      );
      return shell("gradient-hero-vibrant", [
        el(
          "div",
          {
            class:
              "pattern-grid flex min-h-[100vh] items-center justify-center px-4 py-10",
          },
          [container]
        ),
      ]);
    }

    var index = 0;
    var revealed = false;
    var progress = 0;
    var rafId = null;
    var startTime = null;
    var holding = false;
    var provocateurUsed = false;

    container.appendChild(
      screenHead(
        "Тайные роли",
        "Тайные роли",
        "Передавайте телефон по кругу. Каждый удерживает кнопку 2 секунды и втайне видит свою миссию."
      )
    );
    var body = el("div");
    container.appendChild(body);

    function finish() {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      startTime = null;
    }

    function tick() {
      if (startTime === null) return;
      var elapsed = performance.now() - startTime;
      progress = Math.min(elapsed / HOLD_DURATION, 1);
      var fill = body.querySelector(".hold-fill");
      var label = body.querySelector(".hold-label");
      if (fill) fill.style.height = Math.round(progress * 100) + "%";
      if (label)
        label.textContent = "Держи… " + Math.round(progress * 100) + "%";
      if (progress >= 1) {
        revealed = true;
        finish();
        draw();
        return;
      }
      rafId = requestAnimationFrame(tick);
    }

    function pressStart() {
      if (revealed || holding) return;
      haptic("light");
      holding = true;
      startTime = performance.now();
      progress = 0;
      rafId = requestAnimationFrame(tick);
    }

    function pressEnd() {
      if (!holding && !revealed) return;
      holding = false;
      finish();
      if (revealed) {
        revealed = false;
        progress = 0;
        index += 1;
      } else {
        progress = 0;
      }
      draw();
    }

    function draw() {
      body.innerHTML = "";
      var allDone = index >= assignments.length;
      if (allDone) {
        var counts = {};
        assignments.forEach(function (item) {
          counts[item.roleId] = (counts[item.roleId] || 0) + 1;
        });
        var badges = el("div", {
          class: "flex flex-wrap justify-center gap-2",
        });
        Object.keys(counts).forEach(function (roleId) {
          var role = getSecretRoleById(roleId);
          badges.appendChild(
            el("span", {
              class: "badge",
              text: role.title + " · " + counts[roleId],
            })
          );
        });
        body.appendChild(
          card([
            el("div", { class: "text-center" }, [
              el("div", {
                class:
                  "mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary",
                text: "✦",
                style: { fontSize: "26px" },
              }),
              el("h3", { class: "card-title mt-2", text: "Все получили роли" }),
              el("p", {
                class: "card-desc",
                text: "Миссии розданы между всеми игроками. Не выдавайте себя — роли работают в фоне всю игру.",
              }),
            ]),
            badges,
            el(
              "button",
              {
                class:
                  "primary-btn h-14 w-full rounded-2xl text-base font-semibold",
                type: "button",
                onclick: function () {
                  play("icq", "medium");
                  navigate("round-2000s");
                },
              },
              "К первому раунду →"
            ),
          ])
        );
        return;
      }

      var current = assignments[index];
      var role = getSecretRoleById(current.roleId);
      var holdBtn = el(
        "button",
        {
          class: "hold-button " + (revealed ? "revealed" : ""),
          type: "button",
          "aria-label": revealed
            ? "Отпустите, чтобы скрыть миссию"
            : "Удерживайте, чтобы увидеть роль",
        },
        [
          el("div", {
            class: "hold-fill",
            style: { height: Math.round(progress * 100) + "%" },
          }),
          el(
            "div",
            { class: "relative z-10 flex flex-col items-center gap-2" },
            [
              el("div", {
                class: "hold-icon " + (revealed ? "hold-icon-active" : ""),
                text: revealed ? "✦" : "🔒",
              }),
              el("span", {
                class: "hold-label text-sm font-semibold",
                text: revealed
                  ? "Отпусти — и роль снова спрячется"
                  : progress > 0
                    ? "Держи… " + Math.round(progress * 100) + "%"
                    : "Удерживай 2 секунды",
              }),
            ]
          ),
        ]
      );
      holdBtn.addEventListener("pointerdown", function (event) {
        event.currentTarget.setPointerCapture(event.pointerId);
        pressStart();
      });
      holdBtn.addEventListener("pointerup", pressEnd);
      holdBtn.addEventListener("pointercancel", pressEnd);
      holdBtn.addEventListener("pointerleave", pressEnd);
      holdBtn.addEventListener("contextmenu", function (e) {
        e.preventDefault();
      });

      var content = [
        el("p", { class: "card-desc text-center", text: "Ход игрока" }),
        el("h3", {
          class: "card-title text-center text-xl",
          text: current.player,
        }),
        el("p", {
          class: "card-desc text-center",
          text: revealed
            ? "Запомни миссию и отпусти кнопку — она скроется."
            : "Удерживай кнопку 2 секунды, чтобы увидеть свою роль.",
        }),
        el("div", { class: "flex justify-center" }, [
          el("span", {
            class: "badge-outline",
            text: index + 1 + " из " + assignments.length,
          }),
        ]),
        holdBtn,
      ];

      if (revealed) {
        content.push(roleReveal(role, current));
      }

      body.appendChild(card(content));
    }

    function roleReveal(role, current) {
      var isProvocateur = current.roleId === "provocateur";
      var wrap = el("div", {
        class:
          "space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 anim-pop",
      });
      wrap.appendChild(
        el("div", { class: "flex items-center gap-3" }, [
          el("div", {
            class:
              "flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground",
            text: "✦",
          }),
          el("div", {}, [
            el("p", {
              class: "text-xs uppercase tracking-wide text-muted-foreground",
              text: "Секретная миссия",
            }),
            el("p", { class: "text-lg font-semibold", text: role.title }),
          ]),
        ])
      );
      wrap.appendChild(el("p", { class: "text-sm", text: role.mission }));
      wrap.appendChild(
        el("p", { class: "text-xs text-muted-foreground", text: role.detail })
      );
      if (isProvocateur) {
        var used = provocateurUsed || session.provocateurUsedBy !== null;
        wrap.appendChild(
          el("div", { class: "space-y-2 border-t border-primary/20 pt-3" }, [
            el(
              "button",
              {
                class:
                  "primary-btn h-11 w-full rounded-xl " +
                  (used ? "opacity-60" : ""),
                type: "button",
                disabled: used,
                onclick: function () {
                  if (used) return;
                  if (activateProvocateur(current.player)) {
                    provocateurUsed = true;
                    toast(
                      "А теперь по-настоящему!",
                      "Следующий вопрос станет глубже и честнее. Возможность сработала один раз за игру."
                    );
                    draw();
                  }
                },
              },
              used
                ? "«А теперь по-настоящему» уже использовано"
                : "А теперь по-настоящему"
            ),
            el("p", {
              class: "text-center text-xs text-muted-foreground",
              text: "Срабатывает один раз за игру.",
            }),
          ])
        );
      }
      return wrap;
    }

    cleanup = finish;
    draw();

    return shell("gradient-hero-vibrant", [
      el("div", { class: "pattern-grid min-h-[100vh] px-4 py-8" }, [container]),
    ]);
  }

  /* ============================================================
     Общий тулбар «Тепло» (таймер, импульс, фонд)
     ============================================================ */
  function buildToolbar() {
    var wrapper = el("div");
    var config = loadConfig();
    var players = (config && config.players) || [];
    var holder = players[0] || "";
    var open = false;
    var tab = "timer";

    var fab = el(
      "button",
      {
        class: "toolbar-fab",
        type: "button",
        "aria-label": "Открыть сквозные элементы",
        onclick: function () {
          open = true;
          play("mouse-click", "light");
          render();
        },
      },
      [
        el("span", { text: "♥" }),
        el("span", { class: "text-sm font-semibold", text: "Тепло" }),
      ]
    );
    wrapper.appendChild(fab);

    var badge = el("span", { class: "toolbar-badge" });
    fab.appendChild(badge);

    function unseenCount() {
      return session.impulses.filter(function (imp) {
        return imp.to === holder && !imp.seen;
      }).length;
    }

    function updateBadge() {
      var count = unseenCount();
      if (count > 0) {
        badge.textContent = String(count);
        badge.style.display = "flex";
      } else {
        badge.style.display = "none";
      }
    }

    function render() {
      var existing = wrapper.querySelector(".toolbar-overlay");
      if (existing) existing.remove();
      if (!open) return;
      var overlay = el("div", { class: "toolbar-overlay anim-in" });
      overlay.appendChild(
        el("button", {
          class: "toolbar-backdrop",
          type: "button",
          "aria-label": "Закрыть",
          onclick: function () {
            open = false;
            render();
          },
        })
      );
      var panel = el("div", { class: "toolbar-panel anim-pop" });
      panel.appendChild(el("div", { class: "toolbar-handle" }));
      panel.appendChild(
        el("div", { class: "mb-3 flex items-center justify-between" }, [
          el("h2", { class: "text-lg font-bold", text: "✦ Сквозные элементы" }),
          el(
            "button",
            {
              class: "icon-btn",
              type: "button",
              "aria-label": "Закрыть",
              onclick: function () {
                open = false;
                render();
              },
            },
            "×"
          ),
        ])
      );

      var holderSelect = el(
        "select",
        {
          class: "app-select",
          onchange: function (event) {
            holder = event.target.value;
            render();
          },
        },
        players.length
          ? players.map(function (p) {
              return el("option", {
                value: p,
                text: p,
                selected: p === holder ? true : null,
              });
            })
          : [el("option", { value: "", text: "—" })]
      );
      panel.appendChild(
        el(
          "div",
          {
            class:
              "mb-4 flex items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2",
          },
          [
            el("span", {
              class: "text-xs text-muted-foreground",
              text: "Сейчас с телефоном",
            }),
            holderSelect,
          ]
        )
      );

      var tabs = [
        { id: "timer", label: "Без спешки" },
        { id: "impulse", label: "Тёплый импульс" },
        { id: "fund", label: "Золотой фонд" },
      ];
      panel.appendChild(
        el(
          "div",
          { class: "mb-4 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" },
          tabs.map(function (item) {
            return el(
              "button",
              {
                class: "tab-btn " + (tab === item.id ? "tab-btn-active" : ""),
                type: "button",
                onclick: function () {
                  tab = item.id;
                  render();
                },
              },
              item.label
            );
          })
        )
      );

      var tabBody = el("div");
      if (tab === "timer") renderTimer(tabBody);
      else if (tab === "impulse") renderImpulse(tabBody);
      else renderFund(tabBody);
      panel.appendChild(tabBody);
      overlay.appendChild(panel);
      wrapper.appendChild(overlay);
    }

    var timerInterval = null;
    function renderTimer(container) {
      var valueEl = el("p", {
        class: "mt-1 text-5xl font-bold tabular-nums",
        text: "00:00",
      });
      var hintEl = el("p", { class: "mt-3 text-sm text-muted-foreground" });
      function update() {
        var elapsed =
          session.startedAt === null
            ? 0
            : Math.max(0, Date.now() - session.startedAt);
        var total = Math.floor(elapsed / 1000);
        var mm = Math.floor(total / 60);
        var ss = total % 60;
        valueEl.textContent =
          String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
        hintEl.textContent = softHint(elapsed / 60000);
      }
      update();
      if (timerInterval) clearInterval(timerInterval);
      timerInterval = setInterval(update, 1000);
      container.appendChild(
        el(
          "div",
          {
            class:
              "rounded-2xl border bg-gradient-to-br from-primary/10 to-transparent p-5 text-center",
          },
          [
            el("p", {
              class: "text-xs uppercase tracking-wide text-muted-foreground",
              text: "Мягкий таймер вечера",
            }),
            valueEl,
            hintEl,
          ]
        )
      );
      container.appendChild(
        el(
          "div",
          {
            class:
              "mt-3 flex items-start gap-3 rounded-xl border bg-muted/40 p-3",
          },
          [
            el("span", { text: "⏱" }),
            el("p", {
              class: "text-xs leading-relaxed text-muted-foreground",
              text: "«Без спешки» просто отсчитывает время и мягко подсказывает. Он ничего не блокирует и не завершает — играете в своём темпе.",
            }),
          ]
        )
      );
    }

    function softHint(minutes) {
      if (minutes < 2) return "Не торопитесь — вечер только начинается.";
      if (minutes < 6) return "Дышите ровно, слушайте друг друга.";
      if (minutes < 12) return "Темп свободный: подсказка, а не дедлайн.";
      if (minutes < 20) return "Спешки нет, но тепло копится.";
      return "Время идёт мягко, никто вас не подгоняет.";
    }

    function renderImpulse(container) {
      var recipients = players.filter(function (p) {
        return p !== holder;
      });
      var received = session.impulses.filter(function (imp) {
        return imp.to === holder;
      });
      if (
        received.some(function (imp) {
          return !imp.seen;
        })
      ) {
        markImpulsesSeen(holder);
      }
      var isKeeper = roleFor(holder) === "keeper";
      var toSelect = el(
        "select",
        { class: "app-select w-full" },
        [el("option", { value: "", text: "Кому поддержка?" })].concat(
          recipients.map(function (p) {
            return el("option", { value: p, text: p });
          })
        )
      );
      var noteInput = el("textarea", {
        class: "app-textarea",
        rows: "2",
        maxlength: "140",
        placeholder: "Тёплые слова (необязательно)…",
      });
      var sendBtn = el(
        "button",
        {
          class: "primary-btn h-11 w-full rounded-xl",
          type: "button",
          onclick: function () {
            if (!toSelect.value) {
              toast("Выберите, кому отправить поддержку", null, "error");
              return;
            }
            sendImpulse(holder, toSelect.value, noteInput.value);
            play("icq", "medium");
            toast(
              "Тайная поддержка отправлена",
              toSelect.value +
                " увидит тёплый импульс от " +
                (holder || "игрока") +
                "."
            );
            render();
          },
        },
        "→ Отправить «Тёплый импульс»"
      );
      container.appendChild(
        el("div", { class: "space-y-3 rounded-xl border p-3" }, [
          el("p", {
            class: "text-sm font-semibold",
            text: "Отправить тайную поддержку",
          }),
          isKeeper
            ? el("span", {
                class: "badge",
                text: "♥ Хранитель тепла — миссия активна",
              })
            : null,
          toSelect,
          noteInput,
          sendBtn,
        ])
      );
      var list = el("div", { class: "space-y-2" });
      list.appendChild(
        el("div", { class: "flex items-center justify-between" }, [
          el("p", {
            class: "text-sm font-semibold",
            text: "Поддержка для " + (holder || "…"),
          }),
          el("span", { class: "badge-outline", text: String(received.length) }),
        ])
      );
      if (!received.length) {
        list.appendChild(
          emptyState("♥", "Пока поддержки нет — но тепло обязательно придёт.")
        );
      } else {
        received
          .slice()
          .reverse()
          .forEach(function (imp) {
            list.appendChild(
              el(
                "div",
                {
                  class:
                    "rounded-xl border bg-gradient-to-br from-rose-50 to-transparent p-3",
                },
                [
                  el("div", {
                    class: "text-xs font-semibold text-rose-600",
                    text: imp.fromKeeper
                      ? "От Хранителя тепла"
                      : "От " + imp.from,
                  }),
                  el("p", {
                    class: "mt-1 text-sm",
                    text: imp.note || "Просто тёплый импульс в твою сторону.",
                  }),
                ]
              )
            );
          });
      }
      container.appendChild(list);
    }

    function renderFund(container) {
      var isArchivist = roleFor(holder) === "archivist";
      var textInput = el("textarea", {
        class: "app-textarea",
        rows: "2",
        maxlength: "200",
        placeholder: "Лучшая фраза вечера…",
      });
      var authorSelect = el(
        "select",
        { class: "app-select w-full" },
        [el("option", { value: "", text: "Автор (необязательно)" })].concat(
          players.map(function (p) {
            return el("option", { value: p, text: p });
          })
        )
      );
      container.appendChild(
        el("div", { class: "space-y-3 rounded-xl border p-3" }, [
          el("div", { class: "flex items-center justify-between" }, [
            el("p", {
              class: "text-sm font-semibold",
              text: "Сохранить фразу",
            }),
            isArchivist
              ? el("span", { class: "badge", text: "Архивариус" })
              : null,
          ]),
          textInput,
          authorSelect,
          el(
            "button",
            {
              class: "primary-btn h-11 w-full rounded-xl",
              type: "button",
              onclick: function () {
                if (!textInput.value.trim()) {
                  toast("Введите цитату", null, "error");
                  return;
                }
                addQuote(textInput.value, authorSelect.value, holder);
                play("tape-rewind", "medium");
                toast(
                  "Цитата сохранена в «Золотой фонд»",
                  "Фраза не потеряется до финала вечера."
                );
                render();
              },
            },
            "+ В «Золотой фонд»"
          ),
        ])
      );

      var quotesList = el("div", { class: "space-y-2" });
      quotesList.appendChild(
        el("div", { class: "flex items-center justify-between" }, [
          el("p", { class: "text-sm font-semibold", text: "Золотой фонд" }),
          el("span", {
            class: "badge-outline",
            text: String(session.quotes.length),
          }),
        ])
      );
      if (!session.quotes.length) {
        quotesList.appendChild(
          emptyState(
            "🗂",
            "Здесь появятся цитаты, которые не должны потеряться."
          )
        );
      } else {
        session.quotes
          .slice()
          .reverse()
          .forEach(function (quote) {
            quotesList.appendChild(
              el(
                "div",
                {
                  class:
                    "rounded-xl border bg-gradient-to-br from-amber-50 to-transparent p-3",
                },
                [
                  el(
                    "div",
                    { class: "flex items-start justify-between gap-2" },
                    [
                      el("p", {
                        class: "text-sm leading-relaxed",
                        text: "«" + quote.text + "»",
                      }),
                      el(
                        "button",
                        {
                          class: "text-muted-foreground hover:text-destructive",
                          type: "button",
                          "aria-label": "Удалить цитату",
                          onclick: function () {
                            removeQuote(quote.id);
                            play("mouse-click", "light");
                            render();
                          },
                        },
                        "🗑"
                      ),
                    ]
                  ),
                  el("p", {
                    class: "mt-1.5 text-[11px] text-muted-foreground",
                    text: "— " + quote.author + " · сохранил " + quote.savedBy,
                  }),
                ]
              )
            );
          });
      }
      container.appendChild(quotesList);
      container.appendChild(el("hr", { class: "app-sep" }));
      container.appendChild(
        el("p", {
          class: "text-sm font-semibold",
          text: "События ролей в фоне",
        })
      );
      if (!session.events.length) {
        container.appendChild(
          el("p", {
            class: "text-xs text-muted-foreground",
            text: "Пока тихо. Роли начнут проявляться по ходу партии.",
          })
        );
      } else {
        var ul = el("ul", { class: "space-y-1.5" });
        session.events.slice(0, 8).forEach(function (event) {
          ul.appendChild(
            el("li", {
              class:
                "rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground",
              text: "✦ " + event.text,
            })
          );
        });
        container.appendChild(ul);
      }
    }

    function emptyState(icon, text) {
      return el(
        "div",
        {
          class:
            "flex flex-col items-center gap-2 rounded-xl border border-dashed py-6 text-center",
        },
        [
          el("div", {
            class:
              "flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground",
            text: icon,
          }),
          el("p", { class: "text-xs text-muted-foreground", text: text }),
        ]
      );
    }

    ensureTimerStarted();
    render();
    updateBadge();
    var badgeInterval = setInterval(updateBadge, 1500);
    wrapper._destroy = function () {
      if (timerInterval) clearInterval(timerInterval);
      clearInterval(badgeInterval);
    };
    return wrapper;
  }

  function attachToolbar(node) {
    var toolbar = buildToolbar();
    node.appendChild(toolbar);
    var prevCleanup = cleanup;
    cleanup = function () {
      if (typeof prevCleanup === "function") prevCleanup();
      if (toolbar._destroy) toolbar._destroy();
    };
  }

  /* ============================================================
     Экран 4: Раунд 1 — 2000-е
     ============================================================ */
  function renderRound2000s() {
    var config = loadConfig();
    var players = (config && config.players) || [];
    var deck = deckFor("2000s");
    var index = 0;
    var frequency = TUNER_MIN;
    var committed = null;

    var container = el("div", {
      class: "mx-auto w-full max-w-md space-y-4 anim-in",
    });

    function playerName() {
      if (!players.length) return "";
      return players[index % players.length];
    }

    var deckBox = el("div");
    var tunerBox = el("div");

    function drawDeck() {
      deckBox.innerHTML = "";
      var total = deck.length;
      var finished = index >= total;
      var current = deck[index];
      var progress = total ? Math.round((index / total) * 100) : 0;
      var win = xpWindow("Аська · карточка вопроса", [
        el("div", { class: "flex flex-col gap-3" }, [
          el(
            "div",
            {
              class:
                "flex items-center justify-between text-[11px] text-slate-600",
            },
            [
              el("span", {
                text: "✿ " + (playerName() || "Игрок") + " онлайн",
              }),
              el("span", { text: Math.min(index + 1, total) + " / " + total }),
            ]
          ),
          el("div", { class: "xp-progress" }, [
            el("div", {
              class: "xp-progress-fill",
              style: { width: progress + "%" },
            }),
          ]),
          finished || !current
            ? el(
                "div",
                { class: "flex flex-col items-center gap-3 py-4 text-center" },
                [
                  el("span", { class: "text-3xl", text: "😊" }),
                  el("p", {
                    class: "text-sm font-bold text-slate-700",
                    text: "Все карточки 2000-х открыты!",
                  }),
                  el("p", {
                    class: "text-xs text-slate-500",
                    text: "Вопросы не повторяются в партии — эта колода пройдена до конца.",
                  }),
                  xpButton("↺ Пройти колоду заново", function () {
                    play("icq", "medium");
                    index = 0;
                    drawDeck();
                  }),
                ]
              )
            : el("div", { class: "flex flex-col gap-3" }, [
                el("div", { class: "icq-bubble px-3 py-2.5" }, [
                  el("p", {
                    class: "text-sm leading-relaxed text-slate-800",
                    text: current.text,
                  }),
                ]),
                el("p", {
                  class: "text-center text-[11px] italic text-slate-500",
                  text:
                    (playerName() || "Игрок") +
                    ", твоя очередь — отвечай вслух, потом передай телефон дальше.",
                }),
                xpButton("Следующая карточка ›", function () {
                  play("mouse-click", "light");
                  index = Math.min(index + 1, total);
                  drawDeck();
                }),
              ]),
        ]),
      ]);
      deckBox.appendChild(win);
    }

    function drawTuner() {
      tunerBox.innerHTML = "";
      var percent = ((frequency - TUNER_MIN) / (TUNER_MAX - TUNER_MIN)) * 100;
      var range = el("input", {
        type: "range",
        class: "tuner-range",
        min: String(TUNER_MIN),
        max: String(TUNER_MAX),
        step: String(TUNER_STEP),
        value: String(frequency),
        oninput: function (event) {
          frequency = parseFloat(event.target.value);
          var readout = tunerBox.querySelector(".tuner-readout");
          if (readout) readout.textContent = formatFrequency(frequency);
        },
        onchange: function () {
          committed = getDilemmaForFrequency(frequency);
          play("icq", "medium");
          drawTuner();
        },
      });
      var body = [
        el("div", { class: "flex flex-col gap-3" }, [
          el("div", { class: "tuner-display crt-scanlines" }, [
            el("div", { class: "flex items-baseline justify-between" }, [
              el("span", {
                class:
                  "tuner-readout pixel-font text-2xl font-bold text-[#8dff6a]",
                text: formatFrequency(frequency),
              }),
              el("span", {
                class:
                  "pixel-font text-[10px] uppercase tracking-widest text-[#4fae3d]",
                text: "stereo",
              }),
            ]),
            el(
              "div",
              { class: "mt-2 flex justify-between text-[9px] text-[#4fae3d]" },
              [
                el("span", { text: "88.0" }),
                el("span", { text: "98.0" }),
                el("span", { text: "108.0" }),
              ]
            ),
          ]),
          el("div", { class: "px-1" }, [
            el("div", {
              class: "tuner-track h-3 rounded-full border border-slate-500",
            }),
            el("div", { class: "-mt-[18px]" }, [range]),
          ]),
          el(
            "div",
            {
              class:
                "flex items-center justify-between text-[11px] text-slate-600",
            },
            [
              el("span", { text: "88.0 FM" }),
              el("span", {
                class: "font-bold text-slate-700",
                text: Math.round(percent) + "% шкалы",
              }),
              el("span", { text: "108.0 FM" }),
            ]
          ),
          el("p", {
            class: "text-center text-[11px] text-slate-500",
            text: "Крути ползунок и отпусти — на выбранной частоте прозвучит дилемма.",
          }),
          committed
            ? el("div", { class: "tuner-dilemma anim-pop" }, [
                el(
                  "div",
                  {
                    class:
                      "flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-[#8a6d1a]",
                  },
                  [
                    el("span", { text: committed.lowLabel }),
                    el("span", { text: committed.highLabel }),
                  ]
                ),
                el("p", {
                  class:
                    "mt-2 text-center text-sm font-semibold text-slate-800",
                  text: committed.question,
                }),
                el("p", {
                  class: "mt-1 text-center text-[10px] text-slate-500",
                  text:
                    "Дилемма №" +
                    committed.id.replace("dilemma-", "") +
                    " из " +
                    DILEMMA_PAIRS.length +
                    " · поймана на " +
                    formatFrequency(frequency),
                }),
              ])
            : el("div", {
                class:
                  "rounded-md border border-dashed border-slate-400 bg-white/60 px-3 py-2 text-center text-[11px] text-slate-500",
                text: "Отпусти ползунок, чтобы услышать дилемму",
              }),
        ]),
      ];
      tunerBox.appendChild(xpWindow("На одной волне · радио-тюнер", body));
    }

    container.appendChild(
      el("div", { class: "text-center" }, [
        el("p", {
          class:
            "pixel-font text-[11px] uppercase tracking-[0.25em] text-white/80",
          text: "Раунд 1",
        }),
        el("h1", {
          class: "pixel-font text-3xl font-bold text-white drop-shadow",
          text: "2000-е",
        }),
        el("p", {
          class: "mt-1 text-sm text-white/85",
          text: "ICQ, Windows XP и радио-тюнер «На одной волне»",
        }),
      ])
    );
    container.appendChild(deckBox);
    container.appendChild(tunerBox);
    container.appendChild(
      el(
        "button",
        {
          class: "xp-btn w-full px-3 py-2 text-sm font-bold",
          type: "button",
          onclick: function () {
            play("icq", "medium");
            navigate("round-90s");
          },
        },
        "Ко второму раунду — 90-е ›"
      )
    );
    container.appendChild(xpTaskbar());

    drawDeck();
    drawTuner();

    var node = shell("xp-desktop", [
      el("div", { class: "px-3 py-6" }, [container]),
    ]);
    attachToolbar(node);
    return node;
  }

  function xpWindow(title, content) {
    return el("div", { class: "xp-window" }, [
      el(
        "div",
        {
          class:
            "xp-titlebar flex items-center justify-between gap-2 px-2 py-1.5",
        },
        [
          el("span", {
            class: "truncate text-xs font-bold",
            text: "☺ " + title,
          }),
          el("span", { class: "flex shrink-0 items-center gap-1" }, [
            el("span", {
              class: "xp-btn flex size-5 items-center justify-center text-xs",
              text: "—",
            }),
            el("span", {
              class: "xp-btn flex size-5 items-center justify-center text-xs",
              text: "▢",
            }),
            el("span", {
              class: "xp-btn flex size-5 items-center justify-center text-xs",
              text: "✕",
            }),
          ]),
        ]
      ),
      el("div", { class: "p-3" }, content),
    ]);
  }

  function xpButton(label, onClick) {
    return el(
      "button",
      {
        class:
          "xp-btn flex items-center justify-center gap-2 px-3 py-2 text-sm font-bold",
        type: "button",
        onclick: onClick,
      },
      label
    );
  }

  function xpTaskbar() {
    var clockEl = el("span", {
      class: "ml-auto px-2 text-[11px] font-semibold tabular-nums",
      text: "♫",
    });
    function update() {
      clockEl.textContent = new Intl.DateTimeFormat("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date());
    }
    update();
    setInterval(update, 30000);
    return el(
      "div",
      {
        class:
          "xp-taskbar flex items-center gap-2 rounded-md px-2 py-1.5 text-white",
      },
      [
        el("span", {
          class: "xp-start px-2.5 py-1 text-xs font-bold italic",
          text: "⊞ пуск",
        }),
        el("span", {
          class:
            "icq-bubble-me border-white/40 px-2 py-1 text-[11px] font-semibold text-slate-800",
          text: "✿ ICQ",
        }),
        el("span", {
          class: "px-2 py-1 text-[11px] font-semibold",
          text: "◎ Волны времени",
        }),
        clockEl,
      ]
    );
  }

  /* ============================================================
     Экран 5: Раунд 2 — 90-е
     ============================================================ */
  function renderRound90s() {
    var config = loadConfig();
    var players = (config && config.players) || [];
    var deck = deckFor("90s");
    var index = 0;
    var rewindText = null;
    var event = null;
    var rewinding = false;
    var time = 0;

    var container = el("div", {
      class: "mx-auto w-full max-w-md space-y-4 anim-in",
    });
    var timeEl = el("span", {
      class: "vhs-chroma font-mono text-xl font-bold text-[#e6d9b4]",
      text: "00:00:00",
    });
    var reelsBox = el("div", {
      class: "flex items-center justify-center gap-4",
    });
    var cardBox = el("div");
    var eventBox = el("div");

    var timer = setInterval(function () {
      time += 1;
      var h = Math.floor(time / 3600);
      var m = Math.floor((time % 3600) / 60);
      var s = time % 60;
      var pad = function (v) {
        return String(v).padStart(2, "0");
      };
      timeEl.textContent = pad(h) + ":" + pad(m) + ":" + pad(s);
    }, 1000);

    function currentPlayer() {
      if (!players.length) return "";
      return players[index % players.length];
    }

    function drawReels() {
      reelsBox.innerHTML = "";
      reelsBox.appendChild(
        el("span", {
          class: "vhs-reel size-9 " + (rewinding ? "vhs-reel-spin" : ""),
        })
      );
      reelsBox.appendChild(
        el("span", { class: "h-1 w-10 rounded-full bg-[#6d6d78]" })
      );
      reelsBox.appendChild(
        el("span", {
          class: "vhs-reel size-9 " + (rewinding ? "vhs-reel-spin" : ""),
        })
      );
    }

    function drawCard() {
      cardBox.innerHTML = "";
      var total = deck.length;
      var finished = index >= total;
      var current = deck[index];
      var polaroid = el("div", { class: "polaroid polaroid-rotate" }, [
        el(
          "div",
          {
            class:
              "vhs-tape-window vhs-static flex min-h-[9.5rem] items-center justify-center rounded-[2px] px-4 py-5",
          },
          [
            finished || !current
              ? el(
                  "div",
                  { class: "flex flex-col items-center gap-2 text-center" },
                  [
                    el("span", { class: "text-3xl", text: "🎞" }),
                    el("p", {
                      class: "text-sm font-bold text-[#e6d9b4]",
                      text: "Кассета промотана до конца",
                    }),
                    el("p", {
                      class: "text-xs text-[#9b82ff]",
                      text: "Вопросы 90-х не повторяются в партии.",
                    }),
                  ]
                )
              : el("p", {
                  class:
                    "vhs-chroma text-center text-lg font-bold leading-snug text-[#f4ecd6]",
                  text: current.text,
                }),
          ]
        ),
        el(
          "div",
          {
            class:
              "polaroid-caption mt-2 flex items-center justify-between text-xs",
          },
          [
            el("span", {
              text:
                finished || !current
                  ? "Love is… всё, что мы сказали"
                  : (currentPlayer() || "Игрок") + ", твоя очередь",
            }),
            el("span", {
              class: "tabular-nums",
              text: Math.min(index + 1, total) + " / " + total,
            }),
          ]
        ),
      ]);
      cardBox.appendChild(polaroid);
      if (rewindText) {
        cardBox.appendChild(
          el("div", { class: "love-is-card anim-pop mt-3 p-3" }, [
            el("p", {
              class:
                "love-is-script text-[11px] font-bold uppercase tracking-wide",
              text: "✦ Love is… перемотка кассеты",
            }),
            el("p", {
              class: "mt-1.5 text-sm leading-relaxed text-[#3a2a1a]",
              text: rewindText,
            }),
          ])
        );
      }
      if (finished || !current) {
        cardBox.appendChild(
          retroBtn(
            "vhs-btn mt-3 flex w-full items-center justify-center gap-2 px-3 py-2.5 text-sm font-bold",
            "↺ Проиграть кассету заново",
            function () {
              play("vhs-noise", "medium");
              rewindText = null;
              index = 0;
              drawCard();
            }
          )
        );
      } else {
        cardBox.appendChild(
          retroBtn(
            "vhs-btn mt-3 flex w-full items-center justify-center gap-2 px-3 py-2.5 text-sm font-bold",
            "Следующая карточка ›",
            function () {
              play("tape-rewind", "light");
              rewindText = null;
              index = Math.min(index + 1, total);
              drawCard();
            }
          )
        );
      }
    }

    function drawEvent() {
      eventBox.innerHTML = "";
      if (!event) return;
      eventBox.appendChild(
        el("div", { class: "vhs-panel vhs-static anim-pop p-3" }, [
          el(
            "div",
            {
              class:
                "flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-[#9b82ff]",
            },
            [
              el("span", { text: "⛆ Плацкарт" }),
              el("span", {
                text:
                  "Событие №" +
                  event.id.replace("platzkart-", "") +
                  " из " +
                  PLATZKART_EVENTS.length,
              }),
            ]
          ),
          el("p", {
            class: "vhs-chroma mt-2 text-base font-bold text-[#f4ecd6]",
            text: event.title,
          }),
          el("p", {
            class: "mt-1 text-sm leading-relaxed text-[#c9c1de]",
            text: event.description,
          }),
        ])
      );
    }

    container.appendChild(
      el("div", { class: "text-center" }, [
        el("p", {
          class:
            "font-mono text-[11px] uppercase tracking-[0.3em] text-[#9b82ff]",
          text: "Раунд 2",
        }),
        el("h1", {
          class: "vhs-glitch text-3xl font-bold text-[#f4ecd6]",
          text: "90-е",
        }),
        el("p", {
          class: "mt-1 text-sm text-[#c9c1de]",
          text: "VHS, полароиды и вкладыши Love is…",
        }),
      ])
    );
    container.appendChild(
      el("div", { class: "vhs-panel vhs-static p-3" }, [
        el(
          "div",
          {
            class:
              "vhs-label flex items-center justify-between gap-2 rounded-[2px] px-2.5 py-1.5",
          },
          [
            el("span", {
              class: "text-[11px] font-bold uppercase tracking-wide",
              text: "▶ VHS · SP",
            }),
            el("span", {
              class: "flex items-center gap-1.5 text-[11px] font-bold",
              text: "● REC",
            }),
          ]
        ),
        el("div", { class: "mt-2 flex items-center justify-between" }, [
          timeEl,
          el("span", {
            class:
              "font-mono text-[10px] uppercase tracking-widest text-[#9b82ff]",
            text: "▶ play",
          }),
        ]),
      ])
    );
    container.appendChild(
      el("div", { class: "vhs-panel vhs-static flex flex-col gap-3 p-3" }, [
        el(
          "div",
          {
            class:
              "flex items-center justify-between text-[11px] text-[#9b82ff]",
          },
          [
            el("span", { text: "⏱ Передача по кругу" }),
            el("span", { text: "⛃ Сторона A" }),
          ]
        ),
        reelsBox,
      ])
    );
    container.appendChild(cardBox);

    container.appendChild(
      el("div", { class: "flex flex-col gap-2 sm:flex-row" }, [
        retroBtn(
          "vhs-btn flex flex-1 items-center justify-center gap-2 px-3 py-2.5 text-sm font-bold",
          "⛃ Перемотать кассету",
          function () {
            var current = deck[index];
            if (!current || rewinding) return;
            rewinding = true;
            play("tape-rewind", "medium");
            drawReels();
            setTimeout(function () {
              rewindText = current.rewind;
              rewinding = false;
              drawReels();
              drawCard();
            }, 650);
          }
        ),
        retroBtn(
          "vhs-btn flex flex-1 items-center justify-center gap-2 px-3 py-2.5 text-sm font-bold",
          "⛆ Случайное событие",
          function () {
            play("vhs-noise", "light");
            event = pickPlatzkartEvent();
            drawEvent();
          }
        ),
      ])
    );
    container.appendChild(eventBox);
    container.appendChild(
      retroBtn(
        "vhs-btn flex w-full items-center justify-center gap-2 px-3 py-2.5 text-sm font-bold",
        "К третьему раунду — 60–80-е ›",
        function () {
          play("tape-rewind", "medium");
          navigate("round-60-80s");
        }
      )
    );

    drawReels();
    drawCard();

    var node = shell("vhs-room", [
      el("div", { class: "px-3 py-6" }, [container]),
    ]);
    var prevCleanup = cleanup;
    attachToolbar(node);
    var outerCleanup = cleanup;
    cleanup = function () {
      clearInterval(timer);
      if (typeof outerCleanup === "function") outerCleanup();
      void prevCleanup;
    };
    return node;
  }

  function retroBtn(className, label, onClick) {
    return el(
      "button",
      {
        class: className + " active:scale-[0.98] transition-transform",
        type: "button",
        onclick: onClick,
      },
      label
    );
  }

  /* ============================================================
     Экран 6: Раунд 3 — 60–80-е
     ============================================================ */
  function renderRound60s80s() {
    var config = loadConfig();
    var players = (config && config.players) || [];
    var deck = deckFor("60-80s");
    var index = 0;
    var answerer = "";

    var container = el("div", {
      class: "mx-auto w-full max-w-md space-y-4 anim-in",
    });
    var cardBox = el("div");
    var dialBox = el("div");

    function currentPlayer() {
      return answerer || (players.length ? players[0] : "");
    }

    function drawCard() {
      cardBox.innerHTML = "";
      var total = deck.length;
      var finished = index >= total;
      var current = deck[index];
      var panel = el("div", { class: "radio-panel p-3" }, [
        el(
          "div",
          {
            class:
              "flex items-center justify-between text-[11px] text-[#7a5a2c]",
          },
          [
            el("span", {
              text:
                "◉ " +
                (finished || !current
                  ? "Пластинка доиграна"
                  : currentPlayer()
                    ? currentPlayer() + ", твоя очередь"
                    : "Крутите диск, чтобы выбрать"),
            }),
            el("span", {
              class: "tabular-nums",
              text: Math.min(index + 1, total) + " / " + total,
            }),
          ]
        ),
        el(
          "div",
          {
            class:
              "radio-face mt-2 flex min-h-[8.5rem] items-center justify-center px-4 py-5",
          },
          [
            finished || !current
              ? el(
                  "div",
                  { class: "flex flex-col items-center gap-2 text-center" },
                  [
                    el("span", { class: "text-3xl", text: "◉" }),
                    el("p", {
                      class: "radio-glow text-sm font-bold",
                      text: "Сторона доиграна до конца",
                    }),
                    el("p", {
                      class: "text-xs text-[#c9a670]",
                      text: "Вопросы 60–80-х не повторяются в партии.",
                    }),
                  ]
                )
              : el("p", {
                  class:
                    "radio-glow text-center text-lg font-bold leading-snug",
                  text: current.text,
                }),
          ]
        ),
      ]);
      panel.appendChild(
        finished || !current
          ? retroBtn(
              "radio-btn mt-3 flex w-full items-center justify-center gap-2 px-3 py-2.5 text-sm font-bold",
              "↺ Проиграть пластинку заново",
              function () {
                play("vinyl-crackle", "medium");
                index = 0;
                drawCard();
              }
            )
          : retroBtn(
              "radio-btn mt-3 flex w-full items-center justify-center gap-2 px-3 py-2.5 text-sm font-bold",
              "Следующая карточка ›",
              function () {
                play("vinyl-crackle", "light");
                index = Math.min(index + 1, total);
                drawCard();
              }
            )
      );
      cardBox.appendChild(panel);
    }

    function drawDial() {
      dialBox.innerHTML = "";
      dialBox.appendChild(
        el("div", { class: "radio-cabinet p-3" }, [
          el("div", { class: "mb-2 flex items-center justify-between" }, [
            el("span", {
              class: "radio-glow text-xs font-bold uppercase tracking-wide",
              text: "◎ Дисковый номеронабиратель",
            }),
            answerer
              ? el("span", {
                  class: "radio-glow text-[11px] font-bold",
                  text: "✦ Отвечает: " + answerer,
                })
              : el("span", {
                  class: "text-[11px] text-[#c9a670]",
                  text: "выбор игрока",
                }),
          ]),
          buildRotaryDial(players, function (playerIndex) {
            if (!players.length) return;
            answerer = players[playerIndex % players.length];
            drawDial();
            drawCard();
          }),
        ])
      );
    }

    container.appendChild(
      el("div", { class: "text-center" }, [
        el("p", {
          class:
            "font-mono text-[11px] uppercase tracking-[0.3em] text-[#c9a670]",
          text: "Раунд 3",
        }),
        el("h1", { class: "radio-glow text-3xl font-bold", text: "60–80-е" }),
        el("p", {
          class: "mt-1 text-sm text-[#c9a670]",
          text: "Ламповое радио, винил и глубокие вопросы",
        }),
      ])
    );
    container.appendChild(tubeMeter());
    container.appendChild(cardBox);
    container.appendChild(dialBox);
    container.appendChild(buildTimeCapsule());
    container.appendChild(
      retroBtn(
        "radio-btn flex w-full items-center justify-center gap-2 px-3 py-2 text-sm font-bold",
        "Завершить вечер ›",
        function () {
          play("vinyl-crackle", "medium");
          navigate("finale");
        }
      )
    );

    drawCard();
    drawDial();

    var node = shell("radio-room", [
      el("div", { class: "px-3 py-6" }, [container]),
    ]);
    attachToolbar(node);
    return node;
  }

  function tubeMeter() {
    var tubes = el("div", { class: "flex items-center gap-1.5" });
    for (var i = 0; i < 4; i += 1) {
      tubes.appendChild(
        el("span", {
          class: "radio-tube size-4 rounded-full",
          style: { animationDelay: i * 0.4 + "s" },
        })
      );
    }
    return el(
      "div",
      { class: "radio-cabinet flex items-center justify-between gap-3 p-3" },
      [
        tubes,
        el("div", { class: "flex items-center gap-2" }, [
          el("span", { class: "vinyl-disc vinyl-disc-spin size-9" }),
          el("span", {
            class: "radio-glow font-mono text-[11px] uppercase tracking-widest",
            text: "сторона B",
          }),
        ]),
      ]
    );
  }

  function buildRotaryDial(players, onSelect) {
    var count = Math.max(1, players.length);
    var step = 360 / count;
    var rotation = 0;
    var dragging = false;
    var startAngle = 0;
    var startRotation = 0;
    var lastTick = 0;
    var selected = null;

    if (!players.length) {
      return el("p", {
        class: "text-center text-sm text-[#c9a670]",
        text: "Добавьте игроков в лобби, чтобы крутить диск.",
      });
    }

    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 200 200");
    svg.setAttribute("class", "rotary-dial h-56 w-56");
    svg.style.margin = "0 auto";

    function norm(d) {
      var v = d;
      while (v > 180) v -= 360;
      while (v < -180) v += 360;
      return v;
    }
    function nearestIndex(rot) {
      var best = 0;
      var bestDist = Infinity;
      for (var i = 0; i < count; i += 1) {
        var angle = norm(-90 + i * step + rot);
        var dist = Math.abs(norm(angle + 90));
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      }
      return best;
    }
    function pointerAngle(clientX, clientY) {
      var rect = svg.getBoundingClientRect();
      var cx = rect.left + rect.width / 2;
      var cy = rect.top + rect.height / 2;
      return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
    }

    var baseCircle = document.createElementNS(NS, "circle");
    baseCircle.setAttribute("cx", "100");
    baseCircle.setAttribute("cy", "100");
    baseCircle.setAttribute("r", "92");
    baseCircle.setAttribute("fill", "#2a1c10");
    baseCircle.setAttribute("stroke", "#0d0803");
    baseCircle.setAttribute("stroke-width", "3");
    svg.appendChild(baseCircle);

    var dialCircle = document.createElementNS(NS, "circle");
    dialCircle.setAttribute("cx", "100");
    dialCircle.setAttribute("cy", "100");
    dialCircle.setAttribute("r", "80");
    dialCircle.setAttribute("class", "radio-dial");
    dialCircle.setAttribute("stroke", "#0d0803");
    dialCircle.setAttribute("stroke-width", "2");
    svg.appendChild(dialCircle);

    var holesGroup = document.createElementNS(NS, "g");
    svg.appendChild(holesGroup);

    var center = document.createElementNS(NS, "circle");
    center.setAttribute("cx", "100");
    center.setAttribute("cy", "100");
    center.setAttribute("r", "26");
    center.setAttribute("fill", "#140c05");
    svg.appendChild(center);
    var center2 = document.createElementNS(NS, "circle");
    center2.setAttribute("cx", "100");
    center2.setAttribute("cy", "100");
    center2.setAttribute("r", "18");
    center2.setAttribute("fill", "#3a2410");
    svg.appendChild(center2);
    var centerText = document.createElementNS(NS, "text");
    centerText.setAttribute("x", "100");
    centerText.setAttribute("y", "104");
    centerText.setAttribute("text-anchor", "middle");
    centerText.setAttribute("font-size", "11");
    centerText.setAttribute("fill", "#ffd27a");
    svg.appendChild(centerText);

    var arrow = document.createElementNS(NS, "polygon");
    arrow.setAttribute("points", "100,4 108,26 92,26");
    arrow.setAttribute("fill", "#ffb85c");
    arrow.setAttribute("stroke", "#0d0803");
    arrow.setAttribute("stroke-width", "1.5");
    svg.appendChild(arrow);

    function renderHoles() {
      holesGroup.innerHTML = "";
      holesGroup.setAttribute("transform", "rotate(" + rotation + " 100 100)");
      var active = selected === null ? nearestIndex(rotation) : selected;
      for (var i = 0; i < count; i += 1) {
        var angle = ((-90 + i * step) * Math.PI) / 180;
        var radius = 62;
        var x = 100 + radius * Math.cos(angle);
        var y = 100 + radius * Math.sin(angle);
        var isActive = i === active;
        var circle = document.createElementNS(NS, "circle");
        circle.setAttribute("cx", String(x));
        circle.setAttribute("cy", String(y));
        circle.setAttribute("r", isActive ? "15" : "13");
        circle.setAttribute("class", "rotary-hole");
        circle.setAttribute("stroke", isActive ? "#ffb85c" : "#4a2f15");
        circle.setAttribute("stroke-width", isActive ? "2.5" : "1.5");
        holesGroup.appendChild(circle);
        var text = document.createElementNS(NS, "text");
        text.setAttribute("x", String(x));
        text.setAttribute("y", String(y + 4));
        text.setAttribute("text-anchor", "middle");
        text.setAttribute("font-size", "12");
        text.setAttribute("font-weight", "bold");
        text.setAttribute("fill", isActive ? "#ffd27a" : "#c9a670");
        text.textContent = String(i + 1).padStart(2, "0");
        holesGroup.appendChild(text);
      }
      centerText.textContent = String(active + 1);
    }

    svg.addEventListener("pointerdown", function (event) {
      dragging = true;
      startAngle = pointerAngle(event.clientX, event.clientY);
      startRotation = rotation;
      selected = null;
      svg.setPointerCapture(event.pointerId);
    });
    svg.addEventListener("pointermove", function (event) {
      if (!dragging) return;
      var angle = pointerAngle(event.clientX, event.clientY);
      var delta = norm(angle - startAngle);
      rotation = startRotation + delta;
      renderHoles();
      var tick = Math.floor(rotation / step);
      if (tick !== lastTick) {
        lastTick = tick;
        play("phone-click", "tick");
      }
    });
    function finish(event) {
      if (!dragging) return;
      dragging = false;
      try {
        svg.releasePointerCapture(event.pointerId);
      } catch (err) {
        /* ignore */
      }
      selected = nearestIndex(rotation);
      rotation = 0;
      renderHoles();
      play("phone-click", "spin");
      onSelect(selected);
    }
    svg.addEventListener("pointerup", finish);
    svg.addEventListener("pointercancel", finish);

    renderHoles();

    return el("div", { class: "flex flex-col items-center gap-3" }, [
      svg,
      el("p", {
        class: "text-center text-[11px] text-[#c9a670]",
        text: "Крути диск пальцем и отпусти — стрелка наверху выберет отвечающего.",
      }),
    ]);
  }

  function buildTimeCapsule() {
    var confessions = [];
    var revealed = null;
    var draftInput = el("textarea", {
      class:
        "radio-ink mt-2 w-full resize-none rounded-md border-2 border-[#7a4a24] bg-[#fdf5e2] px-3 py-2 text-sm",
      rows: "2",
      maxlength: "180",
      placeholder: "Твоё анонимное признание…",
    });
    var counter = el("span", {
      class: "radio-ink text-[11px] font-bold tabular-nums",
      text: "собрано: 0",
    });
    var revealBox = el("div", { class: "mt-3 flex flex-col gap-2" });

    function drawReveal() {
      revealBox.innerHTML = "";
      if (!revealed) return;
      revealed.forEach(function (confession, i) {
        revealBox.appendChild(
          el("div", { class: "radio-face anim-pop p-3" }, [
            el(
              "div",
              {
                class:
                  "flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-[#ffb85c]",
              },
              [
                el("span", { text: "〰 Перехваченная радиоволна" }),
                el("span", { text: i + 1 + " / " + revealed.length }),
              ]
            ),
            el("p", {
              class: "radio-glow mt-2 text-center text-base leading-relaxed",
              text: "«" + confession.text + "»",
            }),
            el("p", {
              class:
                "mt-2 text-center text-[10px] uppercase tracking-widest text-[#8a6a3c]",
              text: "Автор неизвестен · эфир анонимен",
            }),
          ])
        );
      });
    }

    var panel = el("div", { class: "radio-panel p-3" }, [
      el("div", { class: "flex items-center justify-between" }, [
        el("span", {
          class: "radio-ink text-xs font-bold uppercase tracking-wide",
          text: "✎ Капсула времени",
        }),
        counter,
      ]),
      el("p", {
        class: "radio-ink mt-1 text-[11px] leading-relaxed",
        text: "Передай телефон и оставь анонимное признание. Никто не узнает, чьё оно.",
      }),
      draftInput,
      el("div", { class: "mt-2 flex flex-col gap-2 sm:flex-row" }, [
        retroBtn(
          "radio-btn flex flex-1 items-center justify-center gap-2 px-3 py-2 text-sm font-bold",
          "✎ Опустить в капсулу",
          function () {
            var text = draftInput.value.trim();
            if (!text) return;
            play("vinyl-crackle", "light");
            confessions.push({ id: uid("confession"), text: text });
            draftInput.value = "";
            counter.textContent = "собрано: " + confessions.length;
            revealed = null;
            drawReveal();
          }
        ),
        retroBtn(
          "radio-btn flex flex-1 items-center justify-center gap-2 px-3 py-2 text-sm font-bold",
          "📡 Перехватить радиоволну",
          function () {
            var pool = TIME_CAPSULE_SEEDS.concat(confessions);
            if (!pool.length) return;
            play("vinyl-crackle", "medium");
            revealed = shuffle(pool);
            drawReveal();
          }
        ),
      ]),
      revealBox,
    ]);
    return panel;
  }

  /* ============================================================
     Экран 7: Финал
     ============================================================ */
  function renderFinale() {
    var config = loadConfig();
    var players = (config && config.players) || [];
    var settingId =
      (config && config.setting && config.setting.id) || "classic";
    var style = "vinyl";

    var container = el("div", {
      class: "mx-auto w-full max-w-md space-y-4 anim-in",
    });
    var heatBox = el("div");
    var canvasBox = el("div");

    function drawHeat() {
      heatBox.innerHTML = "";
      var heatMap = buildHeatMap(players);
      var max = Math.max(1, heatMap.maxWarmth);
      var panel = el("div", { class: "radio-panel p-3" }, [
        el("div", { class: "flex items-center justify-between" }, [
          el("span", {
            class: "radio-ink text-xs font-bold uppercase tracking-wide",
            text: "♨ Карта тепла",
          }),
          el("span", {
            class: "radio-ink text-[11px] font-bold",
            text: "♥ " + heatMap.totalImpulses + " импульсов",
          }),
        ]),
        el("p", {
          class: "radio-ink mt-1 text-[11px] leading-relaxed",
          text: "Вклад каждого: поддержка, отправленная и полученная, цитаты в «Золотом фонде» и события ролей.",
        }),
      ]);
      if (!heatMap.contributions.length) {
        panel.appendChild(
          el(
            "div",
            {
              class:
                "mt-3 flex flex-col items-center gap-2 rounded-xl border border-dashed border-[#a98a5c] py-6 text-center",
            },
            [
              el("div", {
                class:
                  "flex h-10 w-10 items-center justify-center rounded-full bg-[#e4cf9f] text-[#6f4520]",
                text: "👥",
              }),
              el("p", {
                class: "radio-ink text-xs",
                text: "Соберите игроков в лобби, чтобы увидеть карту тепла.",
              }),
            ]
          )
        );
      } else {
        var ul = el("ul", { class: "mt-3 space-y-2" });
        heatMap.contributions.forEach(function (item, i) {
          ul.appendChild(
            el(
              "li",
              {
                class: "rounded-xl border border-[#a98a5c] bg-[#fdf5e2] p-2.5",
              },
              [
                el(
                  "div",
                  { class: "flex items-center justify-between gap-2" },
                  [
                    el("span", {
                      class:
                        "radio-ink flex items-center gap-1.5 text-sm font-bold",
                      text: i + 1 + ". " + item.player,
                    }),
                    el("span", {
                      class: "radio-ink text-xs font-bold tabular-nums",
                      text: "тепло " + item.warmth,
                    }),
                  ]
                ),
                el(
                  "div",
                  {
                    class:
                      "mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#e4cf9f]",
                  },
                  [
                    el("div", {
                      class:
                        "h-full rounded-full bg-gradient-to-r from-[#ffb85c] to-[#e0651f]",
                      style: {
                        width: Math.max(6, (item.warmth / max) * 100) + "%",
                      },
                    }),
                  ]
                ),
                el(
                  "div",
                  {
                    class:
                      "radio-ink mt-1.5 flex flex-wrap gap-x-3 text-[11px] text-[#8a6a3c]",
                  },
                  [
                    el("span", { text: "отправил: " + item.sent }),
                    el("span", { text: "получил: " + item.received }),
                    el("span", { text: "цитат: " + item.quotes }),
                    el("span", { text: "событий: " + item.events }),
                  ]
                ),
              ]
            )
          );
        });
        panel.appendChild(ul);
      }
      panel.appendChild(el("hr", { class: "my-3 border-[#c9a670]/40" }));
      panel.appendChild(
        el("div", { class: "grid grid-cols-3 gap-2 text-center" }, [
          statBox("Импульсы", heatMap.totalImpulses),
          statBox("Цитаты", heatMap.totalQuotes),
          statBox("События", heatMap.totalEvents),
        ])
      );
      heatBox.appendChild(panel);
    }

    function statBox(label, value) {
      return el("div", { class: "rounded-lg bg-[#e4cf9f]/60 py-2" }, [
        el("p", {
          class: "radio-ink text-lg font-bold tabular-nums",
          text: String(value),
        }),
        el("p", {
          class: "radio-ink text-[10px] uppercase tracking-wide text-[#8a6a3c]",
          text: label,
        }),
      ]);
    }

    function artifactData() {
      var tracks = buildMoodTracklist(settingId);
      return {
        dateLabel: formatDateLabel(session.startedAt),
        albumTitle: buildAlbumTitle(players, settingId),
        players: players,
        quotes: session.quotes.map(function (q) {
          return q.text;
        }),
        tracks: tracks,
        settingTitle:
          (config && config.setting && config.setting.title) || "Классика эпох",
        durationLabel: formatDurationLabel(session.startedAt),
      };
    }

    var canvas = el("canvas", {
      class: "block h-auto w-full",
      style: { aspectRatio: ARTIFACT_WIDTH + " / " + ARTIFACT_HEIGHT },
      role: "img",
    });

    function drawArtifactNow() {
      drawArtifact(canvas, style, artifactData());
    }

    function drawCanvasBox() {
      canvasBox.innerHTML = "";
      var tabs = el(
        "div",
        { class: "grid grid-cols-2 gap-1 rounded-xl bg-[#140c05] p-1" },
        [
          styleTab("Виниловый альбом", style === "vinyl", function () {
            style = "vinyl";
            play("vinyl-crackle", "light");
            drawCanvasBox();
          }),
          styleTab("Чек видеопроката", style === "rental", function () {
            style = "rental";
            play("tape-rewind", "light");
            drawCanvasBox();
          }),
        ]
      );
      var frame = el("div", {
        class:
          "mt-3 overflow-hidden rounded-lg border-2 border-[#0d0803] bg-[#f6efdc]",
      });
      frame.appendChild(canvas);
      var downloadBtn = el(
        "button",
        {
          class:
            "radio-btn mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold",
          type: "button",
          onclick: function () {
            var data = artifactData();
            drawArtifact(canvas, style, data);
            canvasToPngBlob(canvas, function (blob) {
              if (!blob) {
                toast("Не удалось сохранить PNG", null, "error");
                return;
              }
              var url = URL.createObjectURL(blob);
              var link = document.createElement("a");
              link.href = url;
              link.download =
                style === "vinyl"
                  ? "volny-vremeni-vinil.png"
                  : "volny-vremeni-videoprokat.png";
              document.body.appendChild(link);
              link.click();
              link.remove();
              URL.revokeObjectURL(url);
              play("vinyl-crackle", "medium");
              toast(
                "Карточка сохранена в PNG",
                "Ищите изображение в загрузках телефона."
              );
            });
          },
        },
        "⬇ Сохранить как PNG"
      );
      var data = artifactData();
      canvasBox.appendChild(
        el("div", { class: "radio-cabinet p-3" }, [
          el("div", { class: "mb-3 flex items-center justify-between" }, [
            el("span", {
              class: "radio-glow text-xs font-bold uppercase tracking-wide",
              text: "✦ Артефакт вечера",
            }),
            el("span", {
              class: "badge",
              text: style === "vinyl" ? "Обложка альбома" : "Чек видеопроката",
            }),
          ]),
          tabs,
          frame,
          el("p", {
            class: "mt-2 text-center text-[11px] text-[#c9a670]",
            text:
              data.dateLabel +
              " · " +
              data.players.length +
              " участников · " +
              data.quotes.length +
              " цитат · " +
              data.tracks.length +
              " треков",
          }),
          downloadBtn,
        ])
      );
      drawArtifactNow();
    }

    function styleTab(label, active, onClick) {
      return el(
        "button",
        {
          class:
            "flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-bold transition-colors " +
            (active ? "bg-[#a8703c] text-[#fbe9c6]" : "text-[#c9a670]"),
          type: "button",
          onclick: onClick,
        },
        label
      );
    }

    container.appendChild(
      el("div", { class: "text-center" }, [
        el("p", {
          class:
            "font-mono text-[11px] uppercase tracking-[0.3em] text-[#c9a670]",
          text: "Финал вечера",
        }),
        el("h1", {
          class: "radio-glow text-3xl font-bold",
          text: "Карта тепла",
        }),
        el("p", {
          class: "mt-1 text-sm text-[#c9a670]",
          text: "Как вы поддерживали друг друга весь вечер",
        }),
      ])
    );
    container.appendChild(heatBox);
    container.appendChild(canvasBox);

    var quotesPanel = el("div", { class: "radio-panel p-3" }, [
      el("p", {
        class: "radio-ink text-xs font-bold uppercase tracking-wide",
        text: "❝ «Золотой фонд» — сохранённые цитаты",
      }),
    ]);
    if (!session.quotes.length) {
      quotesPanel.appendChild(
        el("p", {
          class: "radio-ink mt-2 text-sm",
          text: "В этот раз цитаты не сохраняли — но вечер всё равно остался с вами.",
        })
      );
    } else {
      var qul = el("ul", { class: "mt-2 space-y-2" });
      session.quotes.forEach(function (q) {
        qul.appendChild(
          el("li", {
            class: "radio-ink text-sm leading-relaxed",
            text: "«" + q.text + "» — " + q.author,
          })
        );
      });
      quotesPanel.appendChild(qul);
    }
    container.appendChild(quotesPanel);
    container.appendChild(
      retroBtn(
        "radio-btn flex w-full items-center justify-center gap-2 px-3 py-2 text-sm font-bold",
        "← В начало вечера",
        function () {
          play("vinyl-crackle", "medium");
          navigate("start");
        }
      )
    );

    drawHeat();
    drawCanvasBox();

    return shell("radio-room", [
      el("div", { class: "px-3 py-6" }, [container]),
    ]);
  }

  /* ---------- Данные финала (порт lib/finale.ts) ---------- */
  function buildHeatMap(players) {
    var roster = {};
    players.forEach(function (p) {
      var name = (p || "").trim();
      if (name) roster[name] = true;
    });
    session.impulses.forEach(function (imp) {
      if (imp.from) roster[imp.from] = true;
      if (imp.to) roster[imp.to] = true;
    });
    session.quotes.forEach(function (q) {
      if (q.savedBy) roster[q.savedBy] = true;
      if (q.author) roster[q.author] = true;
    });
    var names = Object.keys(roster);
    var sentMap = {};
    var receivedMap = {};
    var quoteMap = {};
    var eventMap = {};
    session.impulses.forEach(function (imp) {
      sentMap[imp.from] = (sentMap[imp.from] || 0) + 1;
      receivedMap[imp.to] = (receivedMap[imp.to] || 0) + 1;
    });
    session.quotes.forEach(function (q) {
      quoteMap[q.savedBy] = (quoteMap[q.savedBy] || 0) + 1;
    });
    session.events.forEach(function (event) {
      names.forEach(function (player) {
        if (event.text.indexOf(player) !== -1) {
          eventMap[player] = (eventMap[player] || 0) + 1;
        }
      });
    });
    var contributions = names.map(function (player) {
      var sent = sentMap[player] || 0;
      var received = receivedMap[player] || 0;
      var quotes = quoteMap[player] || 0;
      var events = eventMap[player] || 0;
      return {
        player: player,
        sent: sent,
        received: received,
        quotes: quotes,
        events: events,
        warmth: sent * 2 + received + quotes * 2 + events,
      };
    });
    contributions.sort(function (a, b) {
      if (b.warmth !== a.warmth) return b.warmth - a.warmth;
      return a.player.localeCompare(b.player, "ru");
    });
    var maxWarmth = contributions.reduce(function (max, item) {
      return Math.max(max, item.warmth);
    }, 0);
    return {
      contributions: contributions,
      maxWarmth: maxWarmth,
      totalImpulses: session.impulses.length,
      totalQuotes: session.quotes.length,
      totalEvents: session.events.length,
    };
  }

  var MOOD_SEEDS = [
    { title: "Волна тепла", artist: "Компания за столом" },
    { title: "Не спеша по кругу", artist: "Волны времени" },
    { title: "Тёплый импульс", artist: "Тайная поддержка" },
    { title: "Сторона B", artist: "Ламповое радио" },
    { title: "Золотой фонд", artist: "Архивариус" },
    { title: "Перехваченная радиоволна", artist: "Ночной эфир" },
    { title: "Последняя кассета", artist: "Плацкарт" },
    { title: "Квартирник до утра", artist: "Аккорды и чашки чая" },
  ];

  function buildMoodTracklist(settingId) {
    var setting = getSettingById(settingId);
    var tracks = [];
    session.quotes.forEach(function (q) {
      tracks.push({
        title: shorten(q.text),
        artist: q.author || "Неизвестный автор",
      });
    });
    if (session.impulses.length > 0) {
      tracks.push({
        title: "Тёплый импульс",
        artist:
          session.impulses.length +
          " " +
          plural(
            session.impulses.length,
            "поддержка",
            "поддержки",
            "поддержек"
          ) +
          " по кругу",
      });
    }
    MOOD_SEEDS.forEach(function (seed) {
      if (tracks.length >= 8) return;
      var exists = tracks.some(function (t) {
        return t.title === seed.title;
      });
      if (!exists) tracks.push(seed);
    });
    tracks.push({ title: setting.title, artist: "Настроение вечера" });
    return tracks.map(function (track, i) {
      return { index: i + 1, title: track.title, artist: track.artist };
    });
  }

  function shorten(text, max) {
    max = max || 44;
    var clean = (text || "").replace(/\s+/g, " ").trim();
    if (clean.length <= max) return clean;
    return clean.slice(0, max - 1).trimEnd() + "…";
  }

  var MONTHS = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
  ];
  function formatDateLabel(timestamp) {
    var date = new Date(timestamp || Date.now());
    return (
      date.getDate() + " " + MONTHS[date.getMonth()] + " " + date.getFullYear()
    );
  }
  function formatDurationLabel(timestamp) {
    if (timestamp === null || timestamp === undefined) return "00:00";
    var total = Math.floor(Math.max(0, Date.now() - timestamp) / 1000);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  function buildAlbumTitle(players, settingId) {
    var setting = getSettingById(settingId);
    var lead = players.filter(function (n) {
      return (n || "").trim().length > 0;
    })[0];
    if (lead) return "«" + setting.title + "» " + lead.trim() + " и компания";
    return "«" + setting.title + "» вечер";
  }

  /* ---------- Артефакт (порт lib/artifact-canvas.ts) ---------- */
  var ARTIFACT_WIDTH = 1080;
  var ARTIFACT_HEIGHT = 1350;
  var FONT_STACK =
    '"Palatino Linotype", "Book Antiqua", Georgia, "Times New Roman", serif';
  var MONO_STACK =
    '"Courier New", "DejaVu Sans Mono", "Liberation Mono", monospace';

  function wrapText(ctx, text, maxWidth) {
    var words = text.split(/\s+/);
    var lines = [];
    var current = "";
    words.forEach(function (word) {
      var candidate = current ? current + " " + word : word;
      if (ctx.measureText(candidate).width <= maxWidth || current === "") {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    });
    if (current) lines.push(current);
    return lines;
  }
  function drawTruncated(ctx, text, x, y, maxWidth, maxLines, lineHeight) {
    var lines = wrapText(ctx, text, maxWidth);
    var shown = lines.slice(0, maxLines);
    if (lines.length > maxLines) {
      var last = shown[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + "…").width > maxWidth) {
        last = last.slice(0, -1);
      }
      shown[maxLines - 1] = last + "…";
    }
    shown.forEach(function (line, i) {
      ctx.fillText(line, x, y + i * lineHeight);
    });
    return y + shown.length * lineHeight;
  }
  function quoteWord(count) {
    var mod10 = count % 10;
    var mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return "цитата";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20))
      return "цитаты";
    return "цитат";
  }

  function drawVinyl(ctx, data) {
    var cx = ARTIFACT_WIDTH / 2;
    var cy = 300;
    var radius = 210;
    var bg = ctx.createLinearGradient(0, 0, ARTIFACT_WIDTH, ARTIFACT_HEIGHT);
    bg.addColorStop(0, "#2a1c10");
    bg.addColorStop(0.55, "#1d130a");
    bg.addColorStop(1, "#120c06");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, ARTIFACT_WIDTH, ARTIFACT_HEIGHT);
    var glow = ctx.createRadialGradient(cx, cy - 60, 20, cx, cy, 620);
    glow.addColorStop(0, "rgba(255, 178, 92, 0.4)");
    glow.addColorStop(1, "rgba(255, 178, 92, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, ARTIFACT_WIDTH, ARTIFACT_HEIGHT);
    ctx.strokeStyle = "#ffb85c";
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, ARTIFACT_WIDTH - 72, ARTIFACT_HEIGHT - 72);
    ctx.fillStyle = "#c9a670";
    ctx.font = "600 26px " + MONO_STACK;
    ctx.textAlign = "center";
    ctx.fillText("ВОЛНЫ ВРЕМЕНИ · ВИНИЛОВЫЙ АЛЬБОМ", cx, 108);
    var disc = ctx.createRadialGradient(cx, cy, 10, cx, cy, radius);
    disc.addColorStop(0, "#d9b676");
    disc.addColorStop(0.08, "#b8904a");
    disc.addColorStop(0.12, "#1b1b1e");
    disc.addColorStop(1, "#26262b");
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = disc;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#0d0803";
    ctx.stroke();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.lineWidth = 1;
    for (var r = 70; r < radius; r += 14) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 70, 0, Math.PI * 2);
    ctx.fillStyle = "#ffb85c";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.fillStyle = "#120c06";
    ctx.fill();
    ctx.fillStyle = "#ffd27a";
    ctx.font = "700 30px " + FONT_STACK;
    ctx.fillText("СТОРОНА A", cx, cy + 6);
    var y = cy + radius + 90;
    ctx.fillStyle = "#ffb85c";
    ctx.font = "700 52px " + FONT_STACK;
    y = drawTruncated(ctx, data.albumTitle, cx, y, ARTIFACT_WIDTH - 200, 2, 62);
    ctx.fillStyle = "#c9a670";
    ctx.font = "400 30px " + FONT_STACK;
    ctx.fillText(data.settingTitle + " · " + data.dateLabel, cx, y + 30);
    y += 90;
    ctx.fillStyle = "#fbe9c6";
    ctx.font = "600 30px " + FONT_STACK;
    ctx.fillText("Участники вечера", cx, y);
    y += 46;
    ctx.font = "400 28px " + FONT_STACK;
    ctx.fillStyle = "#d8bd84";
    y = drawTruncated(
      ctx,
      data.players.join(" · ") || "—",
      cx,
      y,
      ARTIFACT_WIDTH - 220,
      3,
      40
    );
    y += 40;
    ctx.fillStyle = "#fbe9c6";
    ctx.font = "600 30px " + FONT_STACK;
    ctx.fillText("Треклист настроения", cx, y);
    y += 48;
    var trackCount = Math.min(5, data.tracks.length);
    ctx.textAlign = "left";
    for (var i = 0; i < trackCount; i += 1) {
      var track = data.tracks[i];
      ctx.fillStyle = "#ffd27a";
      ctx.font = "700 30px " + MONO_STACK;
      ctx.fillText(String(track.index).padStart(2, "0"), 130, y);
      ctx.fillStyle = "#fbe9c6";
      ctx.font = "400 30px " + FONT_STACK;
      drawTruncated(ctx, track.title, 200, y, ARTIFACT_WIDTH - 340, 1, 30);
      y += 30;
      ctx.fillStyle = "#a98a5c";
      ctx.font = "400 24px " + FONT_STACK;
      ctx.fillText("— " + track.artist, 200, y);
      y += 52;
    }
    ctx.textAlign = "center";
    ctx.fillStyle = "#c9a670";
    ctx.font = "400 24px " + FONT_STACK;
    var footer =
      data.quotes.length > 0
        ? "«Золотой фонд»: " +
          data.quotes.length +
          " " +
          quoteWord(data.quotes.length)
        : "«Золотой фонд» пополнится в следующий раз";
    ctx.fillText(footer, cx, ARTIFACT_HEIGHT - 80);
  }

  function drawRental(ctx, data) {
    ctx.fillStyle = "#f6efdc";
    ctx.fillRect(0, 0, ARTIFACT_WIDTH, ARTIFACT_HEIGHT);
    var paper = ctx.createLinearGradient(0, 0, 0, ARTIFACT_HEIGHT);
    paper.addColorStop(0, "rgba(214, 190, 130, 0.16)");
    paper.addColorStop(1, "rgba(180, 150, 90, 0.24)");
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, ARTIFACT_WIDTH, ARTIFACT_HEIGHT);
    var cx = ARTIFACT_WIDTH / 2;
    ctx.fillStyle = "#2a1f0c";
    ctx.textAlign = "center";
    ctx.font = "700 60px " + MONO_STACK;
    ctx.fillText("ВИДЕОПРОКАТ «ВОЛНА»", cx, 140);
    ctx.font = "400 30px " + MONO_STACK;
    ctx.fillText("★ ЧЕК · АРЕНДА КАССЕТ ★", cx, 190);
    ctx.strokeStyle = "#2a1f0c";
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.moveTo(90, 230);
    ctx.lineTo(ARTIFACT_WIDTH - 90, 230);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = "left";
    ctx.font = "400 30px " + MONO_STACK;
    ctx.fillStyle = "#2a1f0c";
    var metaY = 290;
    ctx.fillText("ДАТА:", 110, metaY);
    ctx.fillText("ВРЕМЯ:", 110, metaY + 48);
    ctx.fillText("СЕТТИНГ:", 110, metaY + 96);
    ctx.fillText("ВЕЧЕР:", 110, metaY + 144);
    ctx.textAlign = "right";
    ctx.fillText(data.dateLabel, ARTIFACT_WIDTH - 110, metaY);
    ctx.fillText(data.durationLabel, ARTIFACT_WIDTH - 110, metaY + 48);
    ctx.fillText(data.settingTitle, ARTIFACT_WIDTH - 110, metaY + 96);
    ctx.fillText(data.albumTitle, ARTIFACT_WIDTH - 110, metaY + 144);
    var y = metaY + 230;
    ctx.textAlign = "left";
    ctx.font = "700 34px " + MONO_STACK;
    ctx.fillText("УЧАСТНИКИ АРЕНДЫ", 110, y);
    y += 50;
    ctx.font = "400 30px " + MONO_STACK;
    ctx.fillStyle = "#3a2a12";
    y = drawTruncated(
      ctx,
      data.players.join(", ") || "—",
      110,
      y,
      ARTIFACT_WIDTH - 220,
      3,
      42
    );
    y += 40;
    ctx.fillStyle = "#2a1f0c";
    ctx.font = "700 34px " + MONO_STACK;
    ctx.fillText("ТРЕКЛИСТ НАСТРОЕНИЯ", 110, y);
    y += 54;
    var trackCount = Math.min(6, data.tracks.length);
    ctx.font = "400 30px " + MONO_STACK;
    for (var i = 0; i < trackCount; i += 1) {
      var track = data.tracks[i];
      var left = String(track.index).padStart(2, "0") + "  " + track.title;
      ctx.fillStyle = "#2a1f0c";
      ctx.textAlign = "left";
      drawTruncated(ctx, left, 110, y, ARTIFACT_WIDTH - 260, 1, 30);
      ctx.textAlign = "right";
      ctx.fillStyle = "#6a5528";
      ctx.font = "400 22px " + MONO_STACK;
      ctx.fillText(track.artist, ARTIFACT_WIDTH - 110, y);
      ctx.font = "400 30px " + MONO_STACK;
      y += 52;
    }
    y += 10;
    ctx.strokeStyle = "#2a1f0c";
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.moveTo(90, y);
    ctx.lineTo(ARTIFACT_WIDTH - 90, y);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 50;
    ctx.textAlign = "left";
    ctx.fillStyle = "#2a1f0c";
    ctx.font = "700 34px " + MONO_STACK;
    ctx.fillText("«ЗОЛОТОЙ ФОНД» — СОХРАНЁННЫЕ ЦИТАТЫ", 110, y);
    y += 50;
    ctx.font = "400 28px " + MONO_STACK;
    ctx.fillStyle = "#3a2a12";
    if (data.quotes.length === 0) {
      ctx.fillText("— пока пусто —", 110, y);
      y += 44;
    } else {
      data.quotes.slice(0, 4).forEach(function (quote) {
        if (y > ARTIFACT_HEIGHT - 220) return;
        var end = drawTruncated(
          ctx,
          "» " + quote,
          110,
          y,
          ARTIFACT_WIDTH - 220,
          2,
          40
        );
        y = end + 18;
      });
    }
    ctx.textAlign = "center";
    ctx.fillStyle = "#6a5528";
    ctx.font = "400 28px " + MONO_STACK;
    ctx.fillText("СПАСИБО ЗА АРЕНДУ · ЖДЁМ СНОВА", cx, ARTIFACT_HEIGHT - 110);
    ctx.font = "700 40px " + MONO_STACK;
    ctx.fillStyle = "#2a1f0c";
    ctx.fillText("■■ ■ ■■ ■■■ ■", cx, ARTIFACT_HEIGHT - 60);
  }

  function drawArtifact(canvas, style, data) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = ARTIFACT_WIDTH * dpr;
    canvas.height = ARTIFACT_HEIGHT * dpr;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textBaseline = "alphabetic";
    if (style === "vinyl") drawVinyl(ctx, data);
    else drawRental(ctx, data);
  }

  function canvasToPngBlob(canvas, cb) {
    canvas.toBlob(function (blob) {
      cb(blob);
    }, "image/png");
  }

  /* ---------- Кнопка звука ---------- */
  function updateSoundButton() {
    var btn = document.getElementById("sound-toggle");
    if (!btn) return;
    btn.textContent = soundEnabled ? "🔊" : "🔇";
    btn.setAttribute("aria-pressed", soundEnabled ? "true" : "false");
    btn.title = soundEnabled ? "Звук включён" : "Звук выключен";
  }

  /* ---------- Инициализация ---------- */
  function boot() {
    initTelegram();
    loadSoundPref();
    loadSession();
    var soundBtn = document.getElementById("sound-toggle");
    if (soundBtn) {
      soundBtn.addEventListener("click", function () {
        toggleSound();
      });
    }
    updateSoundButton();
    var unlock = function () {
      unlockAudio();
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("touchstart", unlock);
    };
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("touchstart", unlock);
    navigate("start");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
