/* Everything to do with time: the daily check-in and its streak, the faces of
 * the clocks on the desk, and the alarms and timer the streak unlocks.
 *
 * Alarms only work while DeskSpace is open in a tab. There is no server here to
 * wake anything up, and the panel says so. An alarm stores the moment it is
 * next due rather than being matched against the clock, so a background tab
 * the browser has slowed down rings a little late instead of not at all. */

import { $, el, toast } from "./ui.js";
import { LIVE, drawing } from "./art.js";
import { CHOICES, LIMITS, newId } from "./store.js";
import { STREAK_GOAL, countdown, localDay, nextRing, streakOf } from "./time.js";

const OBJECTIVE = "deskspace.streak";
const SNOOZE_MS = 9 * 60_000;
const LATE_MS = 10 * 60_000; // later than this and it was missed, not late
const RING_MS = 2 * 60_000;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const clockTime = (at) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/* ---------- Sound ---------- */

// Each pattern is notes of [start, length, frequency, loudness] within the
// one-second loop the alarm repeats on, with how quickly each note swells in.
const SOUNDS = {
  // The default: two soft sine beeps, a strong one and an echo, like a
  // heartbeat at sixty a minute. Quiet enough to wake you, not to startle you.
  pulse: { wave: "sine", attack: 0.03, notes: [[0, 0.16, 660, 0.06], [0.22, 0.2, 660, 0.035]] },
  bell: { wave: "triangle", attack: 0.01, notes: [[0, 0.45, 988, 0.16], [0.04, 0.4, 1976, 0.16], [0.5, 0.45, 784, 0.16]] },
  buzzer: { wave: "sawtooth", attack: 0.01, notes: [[0, 0.6, 140, 0.16]] },
};

// Every sound starts at half volume and swells to full over this long, so an
// alarm eases you awake instead of going off at you.
const SWELL_MS = 30_000;

let audio = null;

/* Browsers keep a page silent until it has been clicked or typed on. */
function wakeAudio() {
  try {
    audio ||= new AudioContext();
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch {
    // No Web Audio: alarms are visual only.
  }
}

/* level runs from 0.5 when an alarm starts to 1 once it has swelled. */
function playOnce(name, level = 1) {
  if (!audio || audio.state !== "running") return;
  const { wave, attack, notes } = SOUNDS[name] || SOUNDS.pulse;
  for (const [start, length, frequency, loudness] of notes) {
    const from = audio.currentTime + start;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = wave;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, from);
    gain.gain.exponentialRampToValueAtTime(loudness * level, from + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, from + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(from);
    osc.stop(from + length + 0.02);
  }
}

export function createClocks(ctx) {
  const { state, catalog } = ctx;
  const punch = $("#punch");
  const alarmsButton = $("#open-clocks");
  const dialog = $("#clock-dialog");
  const form = $("#alarm-form");
  const ringDialog = $("#ring-dialog");
  const title = document.title;

  const unlocked = () => Boolean(ctx.done(OBJECTIVE));

  /* ---------- Check-ins ---------- */

  function renderStreak() {
    const now = new Date();
    const here = state.checkins.includes(localDay(now));
    const streak = streakOf(state.checkins, now);
    punch.disabled = here;
    punch.textContent = here ? "Checked in" : "Check in";
    $("#streak-slots").replaceChildren(...Array.from({ length: STREAK_GOAL }, (_, i) =>
      el("i", { class: i < streak ? "is-on" : "" })));
    const left = STREAK_GOAL - streak;
    $("#streak-text").textContent = unlocked()
      ? `${streak} ${streak === 1 ? "day" : "days"} in a row. The clocks are yours to keep.`
      : `${streak} of ${STREAK_GOAL} days in a row. ${left} more ${left === 1 ? "unlocks" : "unlock"} the clocks.`;
  }

  punch.addEventListener("click", () => {
    const day = localDay();
    if (state.checkins.includes(day)) return;
    state.checkins = [...state.checkins, day].sort().slice(-LIMITS.checkins);
    ctx.save();
    const streak = streakOf(state.checkins);
    toast({ tag: "[v]", text: `Checked in. Day ${streak}.`, detail: streak === 1 ? "Come back tomorrow, or don't. Nobody's told." : undefined });
    if (streak >= STREAK_GOAL) ctx.complete(OBJECTIVE);
    render();
  });

  /* ---------- Clock faces ---------- */

  let drawnMinute = "";

  function drawFaces() {
    for (const item of catalog.items) {
      if (!LIVE.has(item.id)) continue;
      const face = document.querySelector(`.room [data-id="${item.id}"] :is(.art, .sprite)`);
      face?.replaceWith(drawing(item));
    }
  }

  /* ---------- Alarms and timer ---------- */

  function renderPanel() {
    const open = unlocked();
    alarmsButton.hidden = !open;
    const rows = state.alarms.map((alarm) => {
      const when = alarm.days.length === 7 ? "every day" : alarm.days.length ? alarm.days.map((d) => DAY_NAMES[d]).join(" ") : "once";
      const name = alarm.label || "Alarm";
      return el("li", { class: alarm.on ? "" : "is-off" },
        el("b", { text: clockTime(new Date(2026, 0, 1, ...alarm.time.split(":").map(Number))) }),
        el("span", {}, name, el("small", { text: alarm.on && alarm.snoozed ? `snoozed to ${clockTime(alarm.next)}` : when })),
        el("button", {
          type: "button", class: "btn", "aria-pressed": String(alarm.on), "aria-label": `${name}, ${alarm.time}`,
          text: alarm.on ? "On" : "Off",
          onclick: () => {
            alarm.on = !alarm.on;
            alarm.snoozed = false;
            alarm.next = alarm.on ? nextRing(alarm) : 0;
            ctx.save();
            renderPanel();
          },
        }),
        el("button", {
          type: "button", class: "btn btn-danger", "aria-label": `Delete ${name}, ${alarm.time}`, text: "Delete",
          onclick: () => {
            state.alarms = state.alarms.filter((a) => a.id !== alarm.id);
            ctx.save();
            renderPanel();
          },
        }));
    });
    $("#alarm-list").replaceChildren(...(rows.length ? rows : [el("li", { class: "is-empty", text: "No alarms. Enviable." })]));
    $("#alarm-add").disabled = state.alarms.length >= LIMITS.alarms;
    for (const input of document.querySelectorAll('#alarm-sounds input[name="alarm"]')) {
      input.checked = input.value === state.settings.alarm;
    }
    const supported = "Notification" in window;
    const on = supported && state.settings.notify && Notification.permission === "granted";
    const notify = $("#alarm-notify");
    notify.hidden = !supported;
    notify.setAttribute("aria-pressed", String(on));
    notify.textContent = on ? "Notifications on" : "Turn on notifications";
    renderTimer();
  }

  function renderTimer() {
    const left = state.timer ? countdown(state.timer - Date.now()) : "";
    $("#timer-left").textContent = left || "not running";
    $("#timer-stop").hidden = !left;
    alarmsButton.textContent = left ? `Clocks · ${left}` : "Clocks & alarms";
  }

  function openPanel() {
    renderPanel();
    if (!dialog.open) dialog.showModal();
  }

  alarmsButton.addEventListener("click", openPanel);
  $("#clock-close").addEventListener("click", () => dialog.close());

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (state.alarms.length >= LIMITS.alarms) return;
    const alarm = {
      id: newId(),
      time: form.elements.time.value,
      label: form.elements.label.value.trim().slice(0, LIMITS.label),
      days: [...form.querySelectorAll('input[name="day"]:checked')].map((input) => Number(input.value)),
      on: true,
      snoozed: false,
      next: 0,
    };
    alarm.next = nextRing(alarm);
    state.alarms = [...state.alarms, alarm].sort((a, b) => a.time.localeCompare(b.time));
    ctx.save();
    form.reset();
    renderPanel();
  });

  $("#timer-form").addEventListener("submit", (event) => {
    event.preventDefault();
    state.timer = Date.now() + Number(event.target.elements.minutes.value) * 60_000;
    ctx.save();
    renderTimer();
  });
  $("#timer-stop").addEventListener("click", () => {
    state.timer = 0;
    ctx.save();
    renderTimer();
  });

  $("#alarm-sounds").addEventListener("change", (event) => {
    if (!CHOICES.alarm.includes(event.target.value)) return;
    state.settings.alarm = event.target.value;
    ctx.save();
    wakeAudio();
    playOnce(state.settings.alarm);
  });

  $("#alarm-notify").addEventListener("click", async () => {
    if (state.settings.notify && Notification.permission === "granted") {
      state.settings.notify = false;
    } else {
      state.settings.notify = (await Notification.requestPermission()) === "granted";
      if (!state.settings.notify) toast({ tag: "[!]", text: "This browser is blocking notifications.", detail: "Alarms still ring in the tab." });
    }
    ctx.save();
    renderPanel();
  });

  /* ---------- Ringing ---------- */

  let ringing = [];
  let ringStarted = 0;

  function ring(entry) {
    ringing.push(entry);
    ringStarted = Date.now();
    const names = ringing.map((r) => r.label).join(" + ");
    $("#ring-title").textContent = names;
    $("#ring-time").textContent = clockTime(Date.now());
    $("#ring-snooze").hidden = !ringing.some((r) => r.id);
    $("#room").classList.add("is-ringing");
    document.title = `⏰ ${names}`;
    if (!ringDialog.open) ringDialog.showModal();
    playOnce(state.settings.alarm, 0.5);
    if (document.hidden && state.settings.notify && "Notification" in window && Notification.permission === "granted") {
      try {
        const note = new Notification(names, { body: "DeskSpace", tag: "deskspace-alarm" });
        note.onclick = () => { window.focus(); note.close(); };
      } catch {
        // Some phones only allow notifications from a service worker.
      }
    }
  }

  function hush({ snooze = false } = {}) {
    if (snooze) {
      for (const { id } of ringing) {
        const alarm = state.alarms.find((a) => a.id === id);
        if (alarm) Object.assign(alarm, { on: true, snoozed: true, next: Date.now() + SNOOZE_MS });
      }
      ctx.save();
    }
    ringing = [];
    $("#room").classList.remove("is-ringing");
    document.title = title;
    if (ringDialog.open) ringDialog.close();
    renderPanel();
  }

  $("#ring-stop").addEventListener("click", () => hush());
  $("#ring-snooze").addEventListener("click", () => hush({ snooze: true }));
  ringDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    hush();
  });

  function checkDue(now) {
    const due = [];
    for (const alarm of state.alarms) {
      if (!alarm.on || !alarm.next || alarm.next > now) continue;
      due.push({ id: alarm.id, label: alarm.label || "Alarm", at: alarm.next });
      alarm.snoozed = false;
      alarm.on = alarm.days.length > 0;
      alarm.next = alarm.on ? nextRing(alarm, new Date(now)) : 0;
    }
    if (state.timer && state.timer <= now) {
      due.push({ id: "", label: "Time's up", at: state.timer });
      state.timer = 0;
    }
    if (!due.length) return;
    ctx.save();
    for (const entry of due) {
      if (now - entry.at <= LATE_MS) ring(entry);
      else toast({ tag: "[!]", text: `Missed: ${entry.label}, ${clockTime(entry.at)}`, detail: "DeskSpace wasn't open to ring it.", life: 20_000 });
    }
    renderPanel();
  }

  /* With several DeskSpace tabs open, only the one holding this lock rings. */
  let leader = !navigator.locks;
  navigator.locks?.request("deskspace-alarms", () => {
    leader = true;
    return new Promise(() => {});
  }).catch(() => { leader = true; });

  function tick() {
    const now = Date.now();
    const minute = new Date(now).toTimeString().slice(0, 5);
    if (minute !== drawnMinute) {
      drawnMinute = minute;
      drawFaces();
      renderStreak();
    }
    if (unlocked()) {
      if (leader) checkDue(now);
      if (state.timer) renderTimer();
    }
    if (ringing.length) {
      if (now - ringStarted > RING_MS) {
        const names = ringing.map((r) => r.label).join(" + ");
        hush();
        toast({ tag: "[!]", text: `Gave up ringing: ${names}`, life: 20_000 });
      } else playOnce(state.settings.alarm, Math.min(1, 0.5 + (now - ringStarted) / SWELL_MS / 2));
    }
  }

  function render() {
    renderStreak();
    renderPanel();
  }

  function start() {
    // The same wall-clock time may be a different moment now, after a flight.
    for (const alarm of state.alarms) {
      if (alarm.on && !alarm.snoozed && (!alarm.next || alarm.next > Date.now())) alarm.next = nextRing(alarm);
    }
    for (const type of ["pointerdown", "keydown"]) {
      document.addEventListener(type, () => { if (unlocked()) wakeAudio(); }, { capture: true });
    }
    render();
    tick();
    setInterval(tick, 1000);
  }

  return { openPanel, render, start };
}
