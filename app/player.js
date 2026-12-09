// Driving, touch, recording and music controls adapted from Kart-WM (MIT).
let keys = [];
let activeGame = null;
const KEYMAP = { ArrowUp:0, ArrowDown:1, ArrowLeft:2, ArrowRight:3, " ":4, n:5, N:5 };
const ctx = document.getElementById("c").getContext("2d");

let ws, lastSent = "";

function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function sendKeys() { const s = keys.join(""); if (s !== lastSent) { lastSent = s; send({ keys }); } }
function setKey(i, on) {
  keys[i] = on ? 1 : 0; sendKeys();
  const el = document.getElementById("k" + i); if (el) el.classList.toggle("on", !!on);
  document.querySelectorAll('[data-key="' + i + '"]').forEach(b => b.classList.toggle("on", !!on));
}

addEventListener("keydown", e => {
  if (!ws || e.target.closest?.("form,select,input,button,a")) return;
  if (e.key in KEYMAP) { e.preventDefault(); setKey(KEYMAP[e.key], 1); }
  else if (e.key === "Backspace") { e.preventDefault(); send({ cmd: "restart" }); }
  else if (e.key === "r" || e.key === "R") toggleRec();
  else if (e.key === "m" || e.key === "M") toggleMusic();
  else if (e.key === "[") send({ cmd: "guidance-" }); else if (e.key === "]") send({ cmd: "guidance+" });
  else if (e.key === "-") send({ cmd: "steps-" }); else if (e.key === "=") send({ cmd: "steps+" });
});
addEventListener("keyup", e => { if (e.key in KEYMAP) { e.preventDefault(); setKey(KEYMAP[e.key], 0); } });
addEventListener("blur", () => keys.forEach((_, i) => setKey(i, 0)));  // don't leave keys stuck down

// Gamepad buttons. Each finger is tracked on its own, so you can hold GAS and steer at once.
const buzz = () => navigator.vibrate && navigator.vibrate(8);  // small tap feedback (Android only)
document.querySelectorAll(".face [data-key]").forEach(b => {
  const i = +b.dataset.key;
  b.addEventListener("pointerdown", e => { e.preventDefault(); b.setPointerCapture(e.pointerId); setKey(i, 1); buzz(); });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(t => b.addEventListener(t, () => setKey(i, 0)));
});
// Steering pad: one touch area, so you can slide your thumb from left to right without lifting it.
const dpad = document.getElementById("dpad");
function steer(e) {
  const r = dpad.getBoundingClientRect(), left = e.clientX < r.left + r.width / 2;
  if (keys[left ? 2 : 3] === 0) buzz();
  setKey(2, left); setKey(3, !left);
}
dpad.addEventListener("pointerdown", e => { e.preventDefault(); dpad.setPointerCapture(e.pointerId); steer(e); });
dpad.addEventListener("pointermove", e => { if (dpad.hasPointerCapture(e.pointerId)) steer(e); });
["pointerup", "pointercancel", "lostpointercapture"].forEach(t => dpad.addEventListener(t, () => { setKey(2, 0); setKey(3, 0); }));
addEventListener("contextmenu", e => e.preventDefault());  // no long-press menu while holding a button
document.querySelectorAll("[data-cmd]").forEach(b => b.addEventListener("click", () => { send({ cmd: b.dataset.cmd }); b.blur(); }));

// ---- Recording ----
// The browser records the canvas itself (MediaRecorder), so nothing extra runs on the
// server. While recording, the held keys are drawn into the picture so they end up in the
// video. Stopping saves the file: .mp4 on Safari, .webm on Chrome/Firefox/Android.
const rec = { mr: null, chunks: [], t0: 0, timer: null };
const recBtn = document.getElementById("rec"), recDot = document.getElementById("recdot");
recBtn.addEventListener("click", () => { toggleRec(); recBtn.blur(); });

function drawRecKeys() {
  const s = 34, g = 5, x = 12, y = ctx.canvas.height - 2 * s - g - 12;   // bottom-left corner
  const cells = [["\u25B2", 0, s + g, 0], ["\u25C0", 2, 0, s + g], ["\u25BC", 1, s + g, s + g], ["\u25B6", 3, 2 * (s + g), s + g]];
  ctx.font = "bold 16px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const [label, i, dx, dy] of cells) {
    ctx.fillStyle = keys[i] ? "rgba(242,194,48,.95)" : "rgba(0,0,0,.45)";
    ctx.fillRect(x + dx, y + dy, s, s);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.strokeRect(x + dx, y + dy, s, s);
    ctx.fillStyle = keys[i] ? "#111" : "#fff"; ctx.fillText(label, x + dx + s / 2, y + dy + s / 2 + 1);
  }
  const extra = [keys[4] && "DRIFT", keys[5] && (activeGame === "mkds" ? "ITEM" : "NITRO")].filter(Boolean).join(" ");
  if (extra) { ctx.fillStyle = "#5aa9ff"; ctx.textAlign = "left"; ctx.fillText(extra, x + 3 * (s + g) + 6, y + s + g + s / 2); }
}

function toggleRec() {
  if (rec.mr) { rec.mr.stop(); return; }
  const types = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  const type = window.MediaRecorder && types.find(t => MediaRecorder.isTypeSupported(t));
  if (!type || !ctx.canvas.captureStream) { alert("Sorry, this browser can't record video."); return; }
  const mr = new MediaRecorder(ctx.canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 6e6 });
  rec.chunks = [];
  mr.ondataavailable = e => { if (e.data.size) rec.chunks.push(e.data); };
  mr.onstop = () => {
    clearInterval(rec.timer); rec.mr = null;
    recBtn.classList.remove("on"); recBtn.innerHTML = "&#9679; Rec"; recDot.hidden = true;
    const blob = new Blob(rec.chunks, { type: type.split(";")[0] });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const d = new Date(), two = n => String(n).padStart(2, "0");  // local time, e.g. tuxkart-wm-2026-10-26-20-15-36
    const stamp = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate()), two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join("-");
    a.download = activeGame + "-kart-wm-" + stamp + (type.includes("mp4") ? ".mp4" : ".webm");
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  mr.start(1000);  // hand over data every second, so a long recording isn't held in one piece
  rec.mr = mr; rec.t0 = Date.now();
  recBtn.classList.add("on"); recBtn.innerHTML = "&#9632; Stop"; recDot.hidden = false;
  const t = document.getElementById("rectime");
  rec.timer = setInterval(() => { const s = Math.floor((Date.now() - rec.t0) / 1000); t.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }, 500);
}

// ---- Music: the track's music, looped with Web Audio so the loop is gapless. Browsers
// only allow sound after a key press or tap, so it starts on the first one. On by
// default; the choice is remembered in this browser.
const music = { on: true, ctx: null, gain: null, started: false, url: null };
const musicBtn = document.getElementById("music");
try { music.on = localStorage.getItem("tuxkart-music") !== "off"; } catch {}
function showMusic() {
  musicBtn.textContent = music.on ? "♫ Music on" : "♫ Music off";
  musicBtn.setAttribute("aria-pressed", String(music.on));
  musicBtn.classList.toggle("on", music.on);
}
function unlockMusic() {
  if (!music.on) return;
  try {
    music.ctx ??= new AudioContext();
    if (music.ctx.state === "suspended") music.ctx.resume().catch(() => {});
  } catch { /* A browser without Web Audio can still play the race. */ }
}
async function startMusic() {
  const context = music.ctx;
  if (!context || !music.url || music.started || !music.on) return;
  music.started = true;
  try {
    const response = await fetch(music.url);
    if (!response.ok) throw new Error("Music unavailable");
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    if (music.ctx !== context) return; // The player switched races during loading.
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    music.gain = context.createGain();
    music.gain.gain.value = music.on ? 0.5 : 0;
    source.connect(music.gain).connect(context.destination);
    source.start();
  } catch {
    if (music.ctx !== context) return;
    music.started = false;
    music.on = false;
    showMusic();
    statusLine.textContent = "Course audio could not be loaded. Press M to retry.";
  }
}
function toggleMusic() {
  if (!music.url) return;
  music.on = !music.on;
  showMusic();
  try { localStorage.setItem("tuxkart-music", music.on ? "on" : "off"); } catch {}
  if (music.gain) music.gain.gain.setTargetAtTime(music.on ? 0.5 : 0, music.ctx.currentTime, 0.05);
  unlockMusic();
  startMusic();
}
musicBtn.addEventListener("click", () => { toggleMusic(); musicBtn.blur(); });
for (const event of ["keydown", "pointerdown"]) {
  addEventListener(event, () => { if (activeGame && music.on) unlockMusic(); }, true);
}
const field = id => document.getElementById(id);
const form = field("setup");
const game = field("game"), course = field("course"), model = field("model");
const kart = field("kart"), preset = field("preset");
const statusLine = field("status");
let catalog, version;
const title = id => id.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());
function kartName(id) {
  if (id === "tux") return "Tux";
  const [driver, variant] = id.split("_");
  return (driver === "dk" ? "Donkey Kong" : title(driver)) + (variant === "1" ? " · Signature" : " · Standard");
}
function fill(select, values, label, preferred) {
  select.replaceChildren(...values.map(value => new Option(label(value), value)));
  if (values.includes(preferred)) select.value = preferred;
  select.disabled = values.length < 2;
}
function showModels(saved = {}) {
  const choices = Object.keys(catalog.models).filter(key => catalog.models[key].game === game.value);
  const courses = [...new Set(choices.flatMap(key => catalog.models[key].courses))];
  fill(course, courses, title, saved.course || course.value);
  const models = choices.filter(key => catalog.models[key].courses.includes(course.value));
  fill(model, models, key => catalog.models[key].label, saved.model || model.value);
  fill(kart, catalog.models[model.value].karts, kartName, saved.kart || kart.value);
  describe();
}
function describe() {
  const cached = catalog.models[model.value].installed;
  const [frames, steps] = catalog.presets[game.value][preset.value];
  field("description").textContent = `${frames} frames · ${steps} steps` + (cached ? "" : " · Model download ≈ 260 MB")
      + (preset.value === "original" && !catalog.originalInstalled ? " · Decoder download ≈ 168 MB" : "");
  field("auth").hidden = preset.value !== "original" || catalog.originalInstalled;
  field("apply").textContent = cached ? (activeGame ? "Apply and race" : "Start race") : "Download and race";
}
for (const select of [game, course, model]) select.addEventListener("change", () => showModels());
preset.addEventListener("change", describe);

function stopStream() {
  if (ws) { ws.onclose = ws.onmessage = null; ws.close(); ws = null; }
  if (rec.mr && rec.mr.state !== "inactive") rec.mr.stop();
  if (music.ctx) music.ctx.close().catch(() => {});
  Object.assign(music, {started:false, ctx:null, gain:null, url:null});
  keys.forEach((_, i) => setKey(i, 0));
  field("tools").hidden = true;
  field("connection").textContent = "Local player";
  activeGame = null;
}
function raceStream(chosen, soundtrack) {
  activeGame = catalog.models[chosen.model].game;
  const mario = activeGame === "mkds";
  keys = Array(mario ? 6 : 8).fill(0);
  for (const key of ["n","N","x","X"]) delete KEYMAP[key];
  for (const key of mario ? ["x","X"] : ["n","N"]) KEYMAP[key] = 5;
  for (const el of [field("k5"), document.querySelector('.face [data-key="5"]')]) el.textContent = mario ? "Item" : "Nitro";
  field("action").textContent = mario ? "X for item" : "N for nitro";
  field("screen").classList.toggle("mkds", mario);
  ctx.canvas.height = mario ? 384 : 512;
  music.url = soundtrack;
  musicBtn.hidden = !soundtrack;
  showMusic();
  const url = new URL("ws", document.baseURI);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("race", version);
  const stream = ws = new WebSocket(url);
  stream.onopen = () => { lastSent = ""; sendKeys(); };
  stream.onmessage = async event => {
    if (typeof event.data === "string") {
      const state = JSON.parse(event.data);
      if (state.error) { statusLine.textContent = state.error; return; }
      field("fps").textContent = state.fps.toFixed(1);
      field("steps").textContent = state.steps;
      field("guid").textContent = state.guidance.toFixed(1);
      return;
    }
    const image = await createImageBitmap(event.data);
    if (ws !== stream) { image.close(); return; }
    ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height);
    image.close();
    if (rec.mr) drawRecKeys();
    if (field("tools").hidden) {
      for (const el of [field("caption"),field("preview")]) el.hidden = true;
      for (const el of [ctx.canvas,field("tools"),document.querySelector(".pad")]) el.hidden = false;
      field("connection").textContent = (mario ? "Mario Kart DS" : "SuperTuxKart") + " · " + title(chosen.course);
      statusLine.textContent = "";
      startMusic();
      ctx.canvas.focus({preventScroll:true});
    }
  };
  stream.onclose = () => {
    stopStream();
    field("connection").textContent = "Disconnected";
    statusLine.textContent ||= "Race disconnected. Choose Start race to reconnect.";
    describe();
  };
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (field("fields").disabled) return;
  const chosen = {model:model.value, course:course.value, kart:kart.value, preset:preset.value};
  stopStream();
  unlockMusic(); // Start audio in the submit gesture before model setup finishes.
  field("fields").disabled = true;
  statusLine.classList.remove("error");
  statusLine.textContent = "Preparing the race…";
  if (!catalog.models[model.value].installed) statusLine.textContent = "Downloading the course and warming up the model…";
  try {
    const response = await fetch("api/race", {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...chosen, token:preset.value === "original" ? field("token").value : ""})});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Race setup failed.");
    version = result.version;
    field("token").value = "";
    catalog.models[model.value].installed = true;
    if (preset.value === "original") catalog.originalInstalled = true;
    try {localStorage.setItem("kart-wm-settings", JSON.stringify({...chosen, game:game.value}));} catch {}
    statusLine.textContent = "Connecting to the race…";
    raceStream(chosen, result.music);
  } catch (error) {
    statusLine.textContent = error.message;
    statusLine.classList.add("error");
  } finally {
    field("fields").disabled = false;
    describe();
  }
});

async function init() {
  catalog = await (await fetch("api/options")).json();
  let saved = {};
  try {saved = JSON.parse(localStorage.getItem("kart-wm-settings")) || {};} catch {}
  game.value = saved.game === "mkds" ? "mkds" : "stk";
  if (["fast","balanced","original"].includes(saved.preset)) preset.value = saved.preset;
  showModels(saved);
  field("fields").disabled = false;
}
init().catch(() => {statusLine.textContent = "Could not reach the player. Reload to try again.";});
