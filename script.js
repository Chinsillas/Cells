const $ = (id) => document.getElementById(id);

// --- 1. KONSTANTEN ---
const GREEN = "#32a74a",
  RED = "#c52233",
  GREY = "#666666";
const DEFAULT_RATE = 1.63; // $ (AUD) pro 1 EUR
// Prozent-Aufteilung (Percentages-Seite)
const PCT_DEFAULTS = {
  savings: 80,
  etf: 10,
  reserves: 10,
  travels: 45,
  college: 35,
  car: 10,
  computer: 10,
};
const VIEWS = [
  "dashboard-view",
  "percentages-view",
  "backup-view",
  "savings-view",
  "split-view",
  "shifts-view",
  "contracts-view",
];

const CATS = [
  { n: "Unterkunft", c: "#5C1F2E" },
  { n: "Nahrung", c: "#9D2442" },
  { n: "Snacks & Drinks", c: "#F68D8D" },
  { n: "Transport", c: "#C81844" },
  { n: "Abos", c: "#F3C1C6" },
  { n: "Andere", c: "#E00038" },
];
const OTHER_CAT = CATS.find((c) => c.n === "Andere");
// Kategorien mit Wochenlimit. Unterkunft und Abos sind feste Kosten und zählen nicht dazu.
const LIMIT_CATS = ["Nahrung", "Snacks & Drinks", "Transport", "Andere"];
const DEFAULT_LIMITS = { "Snacks & Drinks": 50 }; // € pro Woche
const DEFAULT_BUFFER = 800; // €
const DCARDS = [
  { id: "giro", name: "Giro", c1: "#FEF500", c2: "#A87E00", k: "iban" },
  { id: "tages", name: "Tagesgeld", c1: "#FEF500", c2: "#A87E00", k: "" },
  { id: "smart", name: "Smart Access", c1: "#DE033A", c2: "#FF85B1", k: "acc" },
  { id: "netbank", name: "NetBank Saver", c1: "#DE033A", c2: "#FF85B1", k: "aud" },
  { id: "paypal", name: "Paypal", c1: "#25479F", c2: "#868CE0", k: "" },
];
let selMonday = null, exEditId = null, cardDelId = null, goalImgTmp = null;
let splitDraft = null; // Ausgabe, die gerade im Fenster bearbeitet wird
let payDraft = null; // Rückzahlung, die gerade eingetragen wird
let selShiftDay = null, shiftDraft = null, shiftTypeId = null; // Schichten: gewählter Zeitraum, offener Tag, offene Schicht

// --- 2. ZAHLEN & DATUM (Format: 1.324,54€) ---
function parseNum(str) {
  if (str === null || str === undefined) return NaN;
  let s = String(str).replace(/[^0-9.,-]/g, "");
  if (!s || s === "-") return NaN;
  const lc = s.lastIndexOf(","),
    ld = s.lastIndexOf(".");
  if (lc > -1 && ld > -1) {
    s =
      lc > ld
        ? s.replace(/\./g, "").replace(",", ".")
        : s.replace(/,/g, "");
  } else if (lc > -1) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (ld > -1) {
    if (s.split(".").length > 2 || /^-?[1-9]\d{0,2}\.\d{3}$/.test(s))
      s = s.replace(/\./g, "");
  }
  return parseFloat(s);
}
function cleanNumber(str) {
  const n = parseNum(str);
  return isNaN(n) ? "" : String(Math.round(n * 100) / 100);
}
function round2(n) {
  return Math.round(n * 100) / 100;
}
function fmt(n) {
  const neg = n < 0 && Math.abs(n) >= 0.005;
  const [i, d] = Math.abs(n).toFixed(2).split(".");
  return (
    (neg ? "-" : "") +
    i.replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
    "," +
    d +
    "€"
  );
}
function fmtAud(n) {
  return fmt(n).replace("€", "$");
}
// Rundet auf das nächste .00 oder .50 (unter .25 -> .00, ab .25 -> .50, ab .75 -> nächster Euro)
function roundHalf(n) {
  return (Math.sign(n) * Math.round(Math.abs(n) * 2)) / 2;
}
function editStr(str) {
  return cleanNumber(str).replace(".", ",");
}
function pctStr(n) {
  return String(Math.round(n * 10000) / 10000).replace(".", ",");
}
function localDate(d = new Date()) {
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
}
function fmtDate(s) {
  const [y, m, d] = String(s).split("-");
  return `${d}.${m}.${y}`;
}
function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
}
// --- 2b. WOCHEN (Montag bis Sonntag) ---
// Montag der Woche als "YYYY-MM-DD"
function mondayOf(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return localDate(x);
}
function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + n));
}
// z. B. "30.11.–06.12."
function weekRange(key) {
  const [, m1, d1] = key.split("-");
  const [, m2, d2] = addDays(key, 6).split("-");
  return `${d1}.${m1}.–${d2}.${m2}.`;
}

// --- 3. STATE & INITIALISIERUNG ---
let lastDay = localDate();

// Gespeicherte Einkommen aus der Prozente-Seite (neueste zuerst)
function loadPctHistory() {
  try {
    const h = JSON.parse(localStorage.getItem("pct_history"));
    return Array.isArray(h) ? h : [];
  } catch (e) {
    return [];
  }
}
let pctHistory = loadPctHistory();

// --- Sparziele (eigene Liste, frei erstellbar) ---
// Beim ersten Start werden die alten Werte (Travels, Studies, Car) übernommen.
const DEFAULT_GOALS = [
  { id: "travels", name: "Travels" },
  { id: "studies", name: "College" },
  { id: "car", name: "Car" },
];
let goals = null;
try {
  goals = JSON.parse(localStorage.getItem("goals"));
} catch (e) {}
if (!Array.isArray(goals)) {
  goals = DEFAULT_GOALS.map((g) => ({
    id: g.id,
    name: g.name,
    saved: parseFloat(localStorage.getItem("dash_" + g.id)) || 0,
    target: parseFloat(localStorage.getItem("goal_" + g.id)) || 0,
  }));
  localStorage.setItem("goals", JSON.stringify(goals));
}
let editingGoalId = null;

function saveGoals() {
  localStorage.setItem("goals", JSON.stringify(goals));
}
// ---------- Ersparnisse ----------
function cardEur(c) {
  const a = c.k === "acc" || c.k === "aud", n = parseNum(a ? c.aud : c.bal);
  return isNaN(n) ? 0 : a ? roundHalf(n / getRate()) : n;
}
function totalEur() { return round2(getCards().reduce((s, c) => s + cardEur(c), 0)); }
function updTotal() { const e = $("tot-val"); if (e) { e.innerText = fmt(totalEur()); $("tot-debt").innerText = totalWithDebt(); } }
function totalWithDebt() {
  const net = myDebt().net;
  return debtInTotal() && Math.abs(net) >= 0.005 ? fmt(round2(totalEur() + net)) : "";
}
function savList() { return getCards().filter((c) => c.sav !== false); }
function logoSpan(c) {
  return `<span class="lg2"${c.logo ? ` style="background-image:url('${c.logo}')"` : ""}>${c.logo ? "" : esc((c.name || "?").charAt(0).toUpperCase())}</span>`;
}
function renderSavings() {
  const list = savList(), tot = round2(list.reduce((s, c) => s + cardEur(c), 0));
  $("sv-total").innerText = fmt(tot);
  const pos = list.filter((c) => cardEur(c) > 0), eurs = pos.map(cardEur);
  const p = eurs.length ? allocate(100, eurs) : [];
  const col = (c) => `background:linear-gradient(135deg,${esc(c.c1)},${esc(c.c2)});color:${textOn(c.c1, c.c2)}`;
 $("sv-bar").innerHTML = pos.length
    ? pos.map((c, i) => `<div class="sseg" style="flex:${eurs[i]} 1 0px;${col(c)}">${logoSpan(c)}<span>${p[i]}%</span></div>`).join("")
    : `<div class="sseg" style="flex:1;justify-content:center;color:#fff">Keine Ersparnisse</div>`;
  $("sv-rows").innerHTML = pos.length
    ? pos.map((c, i) => `<div class="trk"><div class="fl" style="width:${p[i]}%;${col(c)}">${logoSpan(c)}<span>${p[i]}%</span><span class="am">${fmt(eurs[i])}</span></div></div>`).join("")
    : '<p class="list-empty">Keine Ersparnisse</p>';
  renderGoals();
}
function renderGoals() {
  const free = round2(savList().reduce((s, c) => s + cardEur(c), 0) - goals.reduce((s, g) => s + (g.saved || 0), 0));
  $("goals-grid").innerHTML = goals.map((g) => {
    const t = g.target > 0, pct = t ? Math.round((g.saved / g.target) * 100) : 0, done = t && pct >= 100;
    const bar = !t ? `<div class="gb none"></div>`
      : `<div class="gb"><i style="width:${done ? 100 : Math.min(Math.max(pct, 0), 100)}%;background:linear-gradient(90deg,${done ? "#FFCF01,#A78200" : "#7ED957,#007E50"})"></i><span>${pct}%</span></div>`;
    return `<div class="gw"><div class="gc">
<div class="gi"${g.img ? ` style="background-image:url('${g.img}')"` : ""}></div>
<button class="gm" onclick="openGoalDialog('${g.id}')" aria-label="Menü">⋮</button>
<div class="gs">${fmt(g.saved || 0)}</div>
<div class="gn">${esc(g.name)}</div>
    </div><div class="gp">${bar}<div class="gt">${t ? fmt(g.target) : "kein Ziel"}</div></div></div>`;
  }).join("");
  $("sv-free").innerText = free > 0.004 ? `${fmt(free)} noch nicht verteilt` : free < -0.004 ? `${fmt(-free)} mehr verteilt als vorhanden` : "";
}
function setGoalImg(inp) {
  readImg(inp, 256, "image/jpeg", (d) => { goalImgTmp = d; $("goal-img").style.backgroundImage = `url('${d}')`; });
}
function openGoalDialog(id) {
  editingGoalId = id || null;
  const g = goals.find((g) => g.id === id);
  $("goal-modal-title").innerText = g ? "Edit Goal" : "Add Goal";
  $("goal-name").value = g ? g.name : "";
  $("goal-saved").value = g && g.saved ? editStr(g.saved) : "";
  $("goal-target").value = g && g.target ? editStr(g.target) : "";
  goalImgTmp = g && g.img ? g.img : null;
  $("goal-img").style.backgroundImage = goalImgTmp ? `url('${goalImgTmp}')` : "none";
  $("goal-delete").style.display = g ? "block" : "none";
  $("goal-modal").style.display = "flex";
  $("goal-name").focus();
}
function closeGoalDialog() {
  $("goal-modal").style.display = "none";
}
function saveGoal() {
  const name = $("goal-name").value.trim();
  if (!name) {
    alert("Please enter a name");
    return;
  }
  const saved = parseNum($("goal-saved").value);
  const target = parseNum($("goal-target").value);
  const data = {
    name,
    saved: isNaN(saved) ? 0 : Math.round(saved * 100) / 100,
    target: isNaN(target) ? 0 : Math.round(Math.abs(target) * 100) / 100,
    img: goalImgTmp || "",
  };
  const g = goals.find((g) => g.id === editingGoalId);
  if (g) Object.assign(g, data);
  else goals.push({ id: "g" + Date.now(), ...data });
  saveGoals();
  closeGoalDialog();
  renderGoals();
}
function deleteGoal() {
  const g = goals.find((g) => g.id === editingGoalId);
  if (!g || !confirm(`Remove "${g.name}"?`)) return;
  goals = goals.filter((x) => x !== g);
  saveGoals();
  closeGoalDialog();
  renderGoals();
}
["goal-name", "goal-saved", "goal-target"].forEach((id) =>
  $(id).addEventListener("keydown", (e) => e.key === "Enter" && saveGoal()),
);
$("goal-modal").addEventListener("click", (e) => {
  if (e.target === $("goal-modal")) closeGoalDialog();
});
renderGoals();


// Wechselkurs-Feld
$("aud-rate").addEventListener("focus", () => {
  $("aud-rate").value = String(getRate()).replace(".", ",");
  $("aud-rate").style.color = "#000000";
});
$("aud-rate").addEventListener("blur", () => {
  const r = parseNum($("aud-rate").value);
  if (!isNaN(r) && r > 0 && r !== getRate()) {
    localStorage.setItem("aud_rate", String(r));
    localStorage.setItem("aud_rate_date", localDate());
  }
  renderDashboard();
});
$("aud-rate").addEventListener(
  "keydown",
  (e) => e.key === "Enter" && e.target.blur(),
);

// Datum wechselt um Mitternacht (auch wenn die App im Hintergrund war)
function checkNewDay() {
  const now = localDate();
  if (now === lastDay) return;
  // Formular und gewählte Woche wandern mit, wenn sie noch auf "heute" standen
  if ($("x-date").value === lastDay) $("x-date").value = now;
  if (selMonday === monOfStr(lastDay)) selMonday = null;
  lastDay = now;
  bookContracts(); // heute fällige Verträge eintragen
  renderDashboard(); // neue Woche ab Montag
  if ($("shifts-view").style.display === "block") renderShifts(); // heutigen Tag neu markieren
  if ($("contracts-view").style.display === "block") renderContracts(); // fällige Zahlungen neu berechnen
}
setInterval(checkNewDay, 15000);
document.addEventListener("visibilitychange", checkNewDay);

try {
  navigator.storage &&
    navigator.storage.persist &&
    navigator.storage.persist();
} catch (e) {}


// --- 5. DASHBOARD ---
// $-Werte: gespeichert in $, Umrechnung mit dem Kurs ($ pro 1 EUR)
function getRate() {
  const r = parseFloat(localStorage.getItem("aud_rate"));
  return r > 0 ? r : DEFAULT_RATE;
}
function renderDashboard() {
  renderAvatar(); renderCards(); renderLeft(); renderExpenses(); renderRate(); renderGoals();
}
function renderRate() {
  $("aud-rate").value = String(Math.round(getRate() * 10000) / 10000).replace(".", ",") + "$";
  $("aud-rate").style.color = GREY;
  const rd = localStorage.getItem("aud_rate_date");
  $("rate-date").innerText = rd ? "Geändert am " + fmtDate(rd)
    : localStorage.getItem("aud_rate") ? "Änderungsdatum unbekannt" : "Standardkurs";
}

// ---------- Hilfen ----------
function closeM(id) { $(id).style.display = "none"; }
function isoWeek(s) {
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y0 = t.getUTCFullYear();
  return { y: y0, w: Math.ceil(((t - Date.UTC(y0, 0, 1)) / 864e5 + 1) / 7) };
}
function weekKey(s) { const x = isoWeek(s); return x.y + "-W" + String(x.w).padStart(2, "0"); }
function monOfStr(s) { const [y, m, d] = s.split("-").map(Number); return mondayOf(new Date(y, m - 1, d)); }

// ---------- Profilbild ----------
function renderAvatar() {
  const a = localStorage.getItem("dash_avatar");
  document.querySelectorAll(".avatar").forEach((e) => (e.style.backgroundImage = a ? `url("${a}")` : "none"));
}
// Bild wählen, quadratisch zuschneiden, verkleinern -> cb(dataURL)
function readImg(inp, size, type, cb) {
  const f = inp.files[0]; inp.value = "";
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      const cv = document.createElement("canvas"), m = Math.min(im.width, im.height);
      cv.width = cv.height = size;
      cv.getContext("2d").drawImage(im, (im.width - m) / 2, (im.height - m) / 2, m, m, 0, 0, size, size);
      cb(cv.toDataURL(type, 0.85));
    };
    im.src = r.result;
  };
  r.readAsDataURL(f);
}
function setAvatar(inp) {
  readImg(inp, 256, "image/jpeg", (d) => {
    try { localStorage.setItem("dash_avatar", d); } catch (e) { alert("Bild konnte nicht gespeichert werden"); }
    renderAvatar();
  });
}

// ---------- Kontenkarten (eigener Speicher "dash_cards", getrennt von Ausgaben) ----------
function setCards(c) { localStorage.setItem("dash_cards", JSON.stringify(c)); }
function getCards() {
  try { const c = JSON.parse(localStorage.getItem("dash_cards")); if (Array.isArray(c)) return c; } catch (e) {}
  const c = DCARDS.map((x) => ({ ...x, bal: "", aud: "", num: "", bsb: "", exp: "" }));
  setCards(c);
  return c;
}
function cardSet(id, k, v) {
  const c = getCards(), x = c.find((x) => x.id === id);
  if (!x) return;
  x[k] = v; setCards(c);
  if (k === "aud") { const n = parseNum(v); $("eur-" + id).innerText = fmt(isNaN(n) ? 0 : roundHalf(n / getRate())); }
  if (k === "aud" || k === "bal") { updTotal(); renderLeft(); }
  if (k === "name") fillAccounts();
}

// ---------- Kontostände bewegen ----------
// Dollar-Konten führen ihren Stand in "aud", alle anderen in "bal" (€).
function isAud(c) { return c.k === "acc" || c.k === "aud"; }
// Betrag in der Währung des Kontos (Umrechnung in € wie überall auf .00/.50)
function inCardCur(c, amt, cur) {
  if (isAud(c)) return cur === "AUD" ? amt : round2(amt * getRate());
  return cur === "AUD" ? roundHalf(amt / getRate()) : amt;
}
function moveCard(id, delta) {
  const cs = getCards(), c = cs.find((c) => c.id === id);
  if (!c || !delta) return;
  const k = isAud(c) ? "aud" : "bal", n = parseNum(c[k]), v = round2((isNaN(n) ? 0 : n) + delta);
  c[k] = isAud(c) ? fmtAud(v) : fmt(v);
  setCards(cs);
}
// Zieht einen Betrag vom Konto ab und merkt sich an x, wie viel es war (für Löschen und Ändern)
function takeFrom(x, acc, amt, cur) {
  const c = getCards().find((c) => c.id === acc);
  delete x.acc; delete x.accAmt;
  if (!c) return;
  x.acc = acc;
  x.accAmt = inCardCur(c, amt, cur);
  moveCard(acc, -x.accAmt);
}
function giveBack(x) { if (x && x.acc) moveCard(x.acc, x.accAmt); }
function accName(id) { const c = getCards().find((c) => c.id === id); return c ? c.name || "Konto" : ""; }
function accOptions(sel) {
  return `<option value="">Kein Konto</option>` + getCards().map((c) => `<option value="${esc(c.id)}"${c.id === sel ? " selected" : ""}>${esc(c.name || "Konto")}</option>`).join("");
}
function fillAccounts() { $("x-acc").innerHTML = accOptions(localStorage.getItem("x_acc") || ""); }

// ---------- Umbuchung zwischen eigenen Konten (keine Ausgabe) ----------
// Speicher: "transfers" [ {id, date, from, to, out, in} ], Beträge in der Währung des jeweiligen Kontos
function openTransfer() {
  const cs = getCards();
  if (cs.length < 2) { alert("Dafür brauchst du mindestens zwei Konten"); return; }
  $("tr-from").innerHTML = $("tr-to").innerHTML = cs.map((c) => `<option value="${esc(c.id)}">${esc(c.name || "Konto")}</option>`).join("");
  $("tr-to").selectedIndex = 1;
  $("tr-out").value = ""; $("tr-in").value = ""; $("tr-in").dataset.touched = "";
  transferHint(); renderTransfers();
  $("tr-modal").style.display = "flex";
}
function transferHint() {
  const cs = getCards(), a = cs.find((c) => c.id === $("tr-from").value), b = cs.find((c) => c.id === $("tr-to").value);
  const n = Math.abs(parseNum($("tr-out").value)), other = isAud(a) !== isAud(b);
  $("tr-outcur").innerText = isAud(a) ? "$" : "€";
  $("tr-incur").innerText = isAud(b) ? "$" : "€";
  $("tr-inrow").style.display = other ? "block" : "none";
  if (!$("tr-in").dataset.touched || !other)
    $("tr-in").value = isNaN(n) ? "" : inCardCur(b, n, isAud(a) ? "AUD" : "EUR").toFixed(2).replace(".", ",");
  $("tr-hint").innerText = a === b ? "Bitte zwei verschiedene Konten wählen" : "";
}
function saveTransfer() {
  const from = $("tr-from").value, to = $("tr-to").value, out = Math.abs(parseNum($("tr-out").value)), inn = Math.abs(parseNum($("tr-in").value));
  if (from === to) return;
  if (!out || !inn) { alert("Bitte einen gültigen Betrag eingeben"); return; }
  const t = { id: Date.now(), date: localDate(), from, to, out: round2(out), in: round2(inn) };
  moveCard(from, -t.out); moveCard(to, t.in);
  saveList("transfers", [...loadList("transfers"), t]);
  closeM("tr-modal"); renderDashboard();
}
function renderTransfers() {
  const cs = getCards(), m = (id, v) => { const c = cs.find((c) => c.id === id); return c && isAud(c) ? fmtAud(v) : fmt(v); };
  $("tr-list").innerHTML = loadList("transfers").slice(-10).reverse()
    .map((t) => `<div class="xi"><div class="xa">${m(t.from, t.out)}</div><div class="xk"><div class="xtx">${esc(accName(t.from) || "?")} → ${esc(accName(t.to) || "?")}<small>${fmtDate(t.date)}</small></div></div><button class="xx" onclick="undoTransfer(${t.id})" aria-label="Rückgängig machen">✕</button></div>`).join("")
    || '<p class="list-empty">Noch keine Umbuchungen</p>';
}
function undoTransfer(id) {
  const t = loadList("transfers").find((t) => t.id === id);
  if (!t || !confirm("Diese Umbuchung rückgängig machen?")) return;
  moveCard(t.from, t.out); moveCard(t.to, -t.in);
  saveList("transfers", loadList("transfers").filter((x) => x.id !== id));
  renderTransfers(); renderDashboard();
}
function textOn(a, b) {
  const l = (h) => { const n = parseInt(h.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
  return (l(a) + l(b)) / 2 > 150 ? "#1d1d1b" : "#fff";
}
function renderCards() {
  const b = $("cards"), sl = b.scrollLeft, cs = getCards();
  const tot = `<div class="bc" style="background:linear-gradient(135deg,#9D2442,#F68D8D);color:${textOn("#9D2442", "#F68D8D")}">
      <div class="ct"><span style="font-size:15px;font-weight:500">Gesamt</span></div>
      <div><div class="cbal" id="tot-val">${fmt(totalEur())}</div><div class="tdebt" id="tot-debt">${totalWithDebt()}</div></div>
      <div></div>
    </div>`;
  b.innerHTML = tot + cs.map((c) => {
    const i = c.id, isA = c.k === "acc" || c.k === "aud", n = parseNum(c.aud);
    const f = (k, ph, cl) => `<input class="cin ${cl || ""}" value="${esc(c[k] || "")}" placeholder="${ph}" autocomplete="off" oninput="cardSet('${i}','${k}',this.value)">`;
    const fl = (l, k, ph) => `<label class="cl">${l}</label>${f(k, ph)}`;
    const bal = isA
      ? `<div><div class="cbal" id="eur-${i}" onclick="this.nextElementSibling.focus()">${fmt(isNaN(n) ? 0 : roundHalf(n / getRate()))}</div>${f("aud", "0,00$", "caud")}</div>`
      : `<div>${f("bal", "0,00€", "cbal")}</div>`;
    const nums = c.k === "iban" ? fl("IBAN", "num", "DE00 0000 0000 0000 0000 00")
      : c.k === "acc" ? `<div class="cr"><div>${fl("BSB", "bsb", "")}</div><div>${fl("Account Number", "num", "")}</div></div>` : "";
    const logo = `<label class="clogo"${c.logo ? ` style="background-image:url('${c.logo}')"` : ""}><input type="file" accept="image/*" onchange="setLogo('${i}',this)"></label>`;
    return `<div class="bc" style="background:linear-gradient(135deg,${esc(c.c1)},${esc(c.c2)});color:${textOn(c.c1, c.c2)}">
      <div class="ct">${f("name", "Name", "cn")}<button class="cm" onclick="openCardMenu('${i}')" aria-label="Menü">···</button></div>
      ${logo}
      ${bal}
      <div class="cb"><div class="cf">${nums}</div><div class="ce">${fl("Gültig bis", "exp", "MM/JJ")}</div></div>
    </div>`;
  }).join("") + debtCard();
  $("dots").innerHTML = "<span></span>".repeat(cs.length + 2);
  b.scrollLeft = sl; onCardScroll();
}
function onCardScroll() {
  const b = $("cards"), k = [...b.children];
  if (!k.length) return;
  const mid = b.scrollLeft + b.clientWidth / 2;
  let best = 0, bd = 1e9;
  k.forEach((e, i) => { const d = Math.abs(e.offsetLeft + e.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = i; } });
  k.forEach((e, i) => e.classList.toggle("on", i === best));
  [...$("dots").children].forEach((e, i) => e.classList.toggle("on", i === best));
}
function openCardDialog() { $("cadd-name").value = ""; $("cadd-modal").style.display = "flex"; $("cadd-name").focus(); }
function addCard() {
  const n = $("cadd-name").value.trim();
  if (!n) { alert("Bitte einen Namen eingeben"); return; }
  const c = getCards();
  c.push({ id: "c" + Date.now(), name: n, c1: $("cadd-c1").value, c2: $("cadd-c2").value, k: "", bal: "", aud: "", num: "", bsb: "", exp: "" });
  setCards(c); closeM("cadd-modal"); renderCards();
  $("cards").scrollTo({ left: $("cards").children[c.length].offsetLeft - 20, behavior: "smooth" });
}
function openCardMenu(id) {
  const c = getCards().find((x) => x.id === id);
  if (!c) return;
  cardDelId = id; $("cdel-title").innerText = c.name || "Karte"; $("cdel-sav").checked = c.sav !== false;
  $("cdel-modal").style.display = "flex";
 }
function setSav(v) {
  const c = getCards(), x = c.find((x) => x.id === cardDelId);
  if (x) { x.sav = v; setCards(c); renderLeft(); }
}
function setLogo(id, inp) {
  readImg(inp, 128, "image/png", (d) => {
    const c = getCards(), x = c.find((x) => x.id === id);
    if (!x) return;
    x.logo = d;
    try { setCards(c); } catch (e) { alert("Bild konnte nicht gespeichert werden"); return; }
    renderCards();
  });
}
function deleteCard() {
  const c = getCards().find((x) => x.id === cardDelId);
  if (!c || !confirm(`Karte „${c.name}“ wirklich löschen?`)) return;
  setCards(getCards().filter((x) => x.id !== cardDelId));
  closeM("cdel-modal"); renderDashboard();
}

// ---------- Diese Woche übrig (Wochenlimits und Puffer) ----------
// Speicher: "week_limits" { Kategorie: € pro Woche }, "buffer_target" (€)
function getLimits() {
  try { const l = JSON.parse(localStorage.getItem("week_limits")); if (l && typeof l === "object") return l; } catch (e) {}
  return DEFAULT_LIMITS;
}
function bufferTarget() {
  const n = parseFloat(localStorage.getItem("buffer_target"));
  return n >= 0 ? n : DEFAULT_BUFFER;
}
// Puffer = alles auf Konten, die nicht zu den Ersparnissen zählen
function bufferEur() { return round2(getCards().filter((c) => c.sav === false).reduce((s, c) => s + cardEur(c), 0)); }
function spentIn(list, cat) { return round2(list.filter((e) => e.cat === cat).reduce((s, e) => s + e.eur, 0)); }
function weekEx(mon) { const end = addDays(mon, 6); return getEx().filter((e) => e.date >= mon && e.date <= end); }
// Einmalige Ausgaben (e.once) zählen nicht zum Limit
function weekStatus() {
  const mon = mondayOf(), lim = getLimits(), list = weekEx(mon).filter((e) => !e.once);
  const rows = LIMIT_CATS.map((n) => ({ n, limit: lim[n] || 0, spent: spentIn(list, n) }));
  const on = rows.filter((r) => r.limit > 0), sum = (k) => round2(on.reduce((s, r) => s + r[k], 0));
  return { rows, limit: sum("limit"), spent: sum("spent"), left: round2(sum("limit") - sum("spent")), days: daysUntil(addDays(mon, 6)) + 1 };
}
// Durchschnitt der letzten vollen Wochen (höchstens 4, frühestens ab der ersten Ausgabe)
function weekAverage(cat) {
  const all = getEx();
  if (!all.length) return null;
  const first = monOfStr(all.reduce((m, e) => (e.date < m ? e.date : m), all[0].date)), sums = [];
  for (let i = 1; i <= 4; i++) {
    const mon = addDays(mondayOf(), -7 * i);
    if (mon >= first) sums.push(spentIn(weekEx(mon).filter((e) => !e.once), cat));
  }
  return sums.length ? { eur: round2(sums.reduce((a, b) => a + b, 0) / sums.length), weeks: sums.length } : null;
}
function dueSoon(days) {
  const from = addDays(localDate(), 1), to = addDays(localDate(), days);
  return getContracts().flatMap((c) => (c.end ? [] : paymentsBetween(c, from, to).map((p) => ({ c, ...p })))).sort((a, b) => a.d.localeCompare(b.d));
}
function renderLeft() {
  const w = weekStatus(), on = w.rows.filter((r) => r.limit > 0), none = w.rows.filter((r) => !r.limit).map((r) => r.n);
  const bar = (v, max, cl) => `<div class="lbar"><i class="${cl}" style="width:${max > 0 ? Math.min(Math.max((v / max) * 100, 0), 100) : 0}%"></i></div>`;
  $("l-left").innerText = on.length ? fmt(w.left) : "–";
  $("l-left").classList.toggle("over", w.left < 0);
  $("l-sub").innerText = !on.length ? "Lege zuerst deine Wochenlimits fest"
    : w.left < 0 ? "über deinem Limit für diese Woche"
    : w.days > 1 ? `bis Sonntag, etwa ${fmt(roundHalf(w.left / w.days))} pro Tag` : "für heute, morgen beginnt eine neue Woche";
  $("l-rows").innerHTML = on.map((r) => {
    const p = r.spent / r.limit;
    return `<div class="lrow"><div class="ltop"><span>${esc(r.n)}</span><b${p > 1 ? ' class="over"' : ""}>${fmt(r.spent)}<small> von ${fmt(r.limit)}</small></b></div>${bar(r.spent, r.limit, p > 1 ? "red" : p >= 0.8 ? "orange" : "")}</div>`;
  }).join("") + (on.length && none.length ? `<div class="lnone">Ohne Limit: ${none.map(esc).join(", ")}</div>` : "");
  const daily = getCards().some((c) => c.sav === false), b = bufferEur(), t = bufferTarget();
  $("l-buf").innerHTML = daily
    ? `<div class="ltop"><span>Puffer</span><b>${fmt(b)}<small> von ${fmt(t)}</small></b></div>${bar(b, t, "navy")}`
    : `<div class="lnone">Puffer: Schalte bei deinen Alltagskonten (···) „In Ersparnisse einrechnen“ aus</div>`;
  const due = dueSoon(14), sum = { EUR: 0, AUD: 0 };
  due.forEach((x) => (sum[x.c.cur] += x.amt));
  $("l-due").innerHTML = due.length ? `<span>In 14 Tagen fällig</span><b>${fmt(inCur(sum, "EUR"))}<small> · ${due.length} ${due.length === 1 ? "Zahlung" : "Zahlungen"} ›</small></b>` : "";
}
function openLimits() {
  const lim = getLimits();
  $("lim-rows").innerHTML = LIMIT_CATS.map((n, i) => {
    const a = weekAverage(n);
    return `<label class="shr"><span>${esc(n)}${a ? `<small>zuletzt Ø ${fmt(a.eur)} (${a.weeks} ${a.weeks === 1 ? "Woche" : "Wochen"})</small>` : ""}</span><input type="text" inputmode="decimal" id="lim-${i}" value="${lim[n] ? editStr(lim[n]) : ""}" placeholder="kein Limit" autocomplete="off"></label>`;
  }).join("");
  $("lim-buf").value = editStr(bufferTarget());
  $("lim-modal").style.display = "flex";
}
function saveLimits() {
  const out = {};
  LIMIT_CATS.forEach((n, i) => { const v = Math.abs(parseNum($("lim-" + i).value)); if (v > 0) out[n] = round2(v); });
  const b = Math.abs(parseNum($("lim-buf").value));
  localStorage.setItem("week_limits", JSON.stringify(out));
  localStorage.setItem("buffer_target", String(isNaN(b) ? 0 : round2(b)));
  closeM("lim-modal"); renderLeft();
}

// ---------- Ausgaben (Speicher "dash_expenses") ----------
// {id, name, cat, date, cur, amt, eur, once?, acc?, accAmt?, split?, con?}
// once = zählt nicht zum Limit, acc/accAmt = von welchem Konto wie viel abgezogen wurde,
// split = gehört zu dieser geteilten Ausgabe (nur dein Anteil), con = kommt von diesem Vertrag
function getEx() { try { const e = JSON.parse(localStorage.getItem("dash_expenses")); return Array.isArray(e) ? e : []; } catch (x) { return []; } }
function setEx(a) { localStorage.setItem("dash_expenses", JSON.stringify(a)); }
function exEur(e) { return e.cur === "AUD" ? roundHalf(e.amt / getRate()) : e.amt; }
function shiftSel(n) { selMonday = addDays(selMonday || mondayOf(), 7 * n); renderExpenses(); }
function pickWeek(v) { selMonday = v; renderExpenses(); }
function renderExpenses() {
  if (!selMonday) selMonday = mondayOf();
  const all = getEx(), mon = selMonday, key = weekKey(mon);
  ["x-cat", "xe-cat"].forEach((id) => { if (!$(id).options.length) $(id).innerHTML = CATS.map((c) => `<option>${esc(c.n)}</option>`).join(""); });
  fillAccounts();
  if (!$("x-date").value) $("x-date").value = localDate();
  $("x-cur").value = localStorage.getItem("x_cur") || "EUR";
  let a = addDays(mondayOf(), -84), b = addDays(mondayOf(), 28);
  all.forEach((e) => { const m = monOfStr(e.date); if (m < a) a = m; if (m > b) b = m; });
  if (mon < a) a = mon; if (mon > b) b = mon;
  let o = "";
  for (let k = a; k <= b; k = addDays(k, 7)) { const w = isoWeek(k); o += `<option value="${k}"${k === mon ? " selected" : ""}>Woche ${w.w} · ${w.y}</option>`; }
  $("x-sel").innerHTML = o;
  const wk = isoWeek(mon);
  $("x-title").innerText = mon === mondayOf() ? "Ausgaben diese Woche" : "Ausgaben";
  $("x-wk").innerHTML = `Woche ${wk.w}<br>${weekRange(mon)}`;
  const list = all.filter((e) => weekKey(e.date) === key).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id);
  const sums = CATS.map((c) => round2(list.filter((e) => e.cat === c.n).reduce((s, e) => s + e.eur, 0)));
  const total = round2(sums.reduce((s, v) => s + v, 0));
  const p = total > 0 ? allocate(100, sums) : sums.map(() => 0);
  const C = 251.327; let off = 0;
  let svg = `<circle cx="50" cy="50" r="40" fill="none" stroke="#e4e2dd" stroke-width="16"/>`;
  if (total > 0) sums.forEach((v, i) => {
    if (v <= 0) return;
    const l = (v / total) * C;
    svg += `<circle cx="50" cy="50" r="40" fill="none" stroke="${CATS[i].c}" stroke-width="16" stroke-dasharray="${l} ${C - l}" stroke-dashoffset="${-off}" transform="rotate(-90 50 50)"/>`;
    off += l;
  });
  $("x-svg").innerHTML = svg;
  $("x-total").innerText = fmt(total);
  $("x-leg").innerHTML = CATS.map((c, i) => `<div class="lg"><i style="background:${c.c}"></i><span>${esc(c.n)}</span><b>${p[i]}%</b></div>`).join("");
  $("x-list").innerHTML = list.length
    ? list.map((e) => {
        const c = CATS.find((c) => c.n === e.cat) || OTHER_CAT;
        const tags = [e.name ? esc(c.n) : "", fmtDate(e.date), esc(accName(e.acc)), e.split ? "dein Anteil" : "", e.con ? "Vertrag" : "", e.once ? "einmalig" : ""].filter(Boolean).join(" · ");
        const del = e.split ? "" : `<button class="xx" onclick="event.stopPropagation();delEx(${e.id})" aria-label="Löschen">✕</button>`;
        return `<div class="xi" onclick="openEx(${e.id})"><div class="xa">${fmt(e.eur)}${e.cur === "AUD" ? `<small>${fmtAud(e.amt)}</small>` : ""}</div><div class="xk"><i style="background:${c.c}"></i><div class="xtx">${esc(e.name || c.n)}<small>${tags}</small></div></div>${del}</div>`;
      }).join("")
    : '<p class="list-empty">Keine Ausgaben in dieser Woche</p>';
}
function addExpense() {
  const n = Math.abs(parseNum($("x-amt").value)), d = $("x-date").value;
  if (isNaN(n) || n === 0 || !d) { alert("Bitte gültigen Betrag und Datum eingeben"); return; }
  const e = { id: Date.now(), name: $("x-name").value.trim(), cat: $("x-cat").value, date: d, cur: $("x-cur").value, amt: round2(n), eur: 0 };
  e.eur = exEur(e);
  if ($("x-once").checked) e.once = true;
  const acc = $("x-acc").value;
  localStorage.setItem("x_acc", acc);
  takeFrom(e, acc, e.amt, e.cur);
  const a = getEx(); a.push(e); setEx(a);
  $("x-amt").value = ""; $("x-name").value = ""; $("x-once").checked = false; selMonday = monOfStr(d); renderDashboard();
}
function delEx(id) {
  const e = getEx().find((e) => e.id === id);
  if (!e || !confirm("Diese Ausgabe wirklich löschen?" + (accName(e.acc) ? ` Der Betrag geht zurück auf „${accName(e.acc)}“.` : ""))) return;
  giveBack(e);
  setEx(getEx().filter((e) => e.id !== id)); renderDashboard();
}
function openEx(id) {
  const e = getEx().find((e) => e.id === id);
  if (!e) return;
  if (e.split) { openSplit(e.split); return; }
  exEditId = id;
  $("xe-acc").innerHTML = accOptions(e.acc);
  $("xe-once").checked = !!e.once;
  $("xe-name").value = e.name || "";
  $("xe-cur").value = e.cur; $("xe-amt").value = String(e.amt).replace(".", ",");
  $("xe-cat").value = e.cat; $("xe-date").value = e.date;
  $("xe-modal").style.display = "flex";
}
function saveEx() {
  const n = Math.abs(parseNum($("xe-amt").value)), d = $("xe-date").value;
  if (isNaN(n) || n === 0 || !d) { alert("Bitte gültigen Betrag und Datum eingeben"); return; }
  const a = getEx(), e = a.find((e) => e.id === exEditId);
  if (!e) return;
  const acc = $("xe-acc").value, cur = $("xe-cur").value, amt = round2(n);
  // Konto nur anfassen, wenn sich Betrag, Währung oder Konto geändert haben
  if (acc !== (e.acc || "") || cur !== e.cur || amt !== e.amt) {
    giveBack(e);
    takeFrom(e, acc, amt, cur);
    e.cur = cur; e.amt = amt; e.eur = exEur(e);
  }
  e.name = $("xe-name").value.trim();
  e.cat = $("xe-cat").value; e.date = d;
  if ($("xe-once").checked) e.once = true; else delete e.once;
  setEx(a); closeM("xe-modal"); selMonday = monOfStr(d); renderDashboard();
}

// --- 6. BACKUP (sichert den kompletten localStorage) ---
function exportBackup() {
  localStorage.setItem("last_backup", localDate());
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k.startsWith("echo_")) data[k] = localStorage.getItem(k); // der Echo-Schlüssel bleibt auf diesem Gerät
  }
  const blob = new Blob(
    [JSON.stringify({ app: "cells", version: 1, data }, null, 2)],
    { type: "application/json" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `cells-backup-${localDate()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  renderBackupInfo();
}

$("backup-file").addEventListener("change", (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    let data = null;
    try {
      const obj = JSON.parse(reader.result);
      if (obj && obj.app === "cells" && obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) data = obj.data;
    } catch (err) {}
    if (!data || !Object.keys(data).length || Object.values(data).some((v) => typeof v !== "string")) {
      alert("Diese Datei ist kein gültiges Cells-Backup. Deine Daten sind unverändert.");
      return;
    }
    if (!confirm("Das Backup ersetzt ALLE aktuellen Daten. Fortfahren?")) return;
    if (restoreData(data)) location.reload();
    else alert("Das Backup konnte nicht geladen werden. Deine bisherigen Daten sind wieder da.");
  };
  reader.readAsText(file);
});
// Ersetzt alle Daten. Klappt das nicht (z. B. Speicher voll), kommt der alte Stand zurück.
function restoreData(data) {
  const old = Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]));
  const write = (d) => { localStorage.clear(); Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, v)); };
  const echo = Object.entries(old).filter(([k]) => k.startsWith("echo_")); // Verbindung zu Echo behalten
  try {
    write({ ...Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith("echo_"))), ...Object.fromEntries(echo) });
    return true;
  } catch (e) {
    write(old);
    return false;
  }
}

function renderBackupInfo() {
  const last = localStorage.getItem("last_backup");
  const el = $("backup-info");
  if (!last) {
    el.innerText = "Noch kein Backup";
    el.style.color = RED;
    return;
  }
  const days = Math.floor(
    (new Date(localDate()) - new Date(last)) / 86400000,
  );
  const [y, m, d] = last.split("-");
  el.innerText = `Letztes Backup: ${d}.${m}.${y}`;
  el.style.color = days > 30 ? RED : GREY;
}

// --- 8. NAVIGATION & MENÜ ---
function toggleMenu() {
  const m = $("menu");
  m.style.display = m.style.display === "block" ? "none" : "block";
}
function showView(id) {
  VIEWS.forEach(
    (v) => ($(v).style.display = v === id ? "block" : "none"),
  );
  document
    .querySelectorAll("#menu button")
    .forEach((b) =>
      b.classList.toggle("active", b.dataset.view === id),
    );
  $("menu").style.display = "none";
  window.scrollTo(0, 0);
  if (id === "dashboard-view") renderDashboard();
  if (id === "split-view") { renderAvatar(); renderSplit(); }
  if (id === "shifts-view") { renderAvatar(); renderShifts(); }
  if (id === "contracts-view") { renderAvatar(); renderContracts(); }
          if (id === "savings-view") { renderAvatar(); renderSavings(); }
  if (id === "percentages-view") {
    renderAvatar();
    renderPercentages();
    renderIncome();
  }
  if (id === "backup-view") { renderBackupInfo(); renderDashboard(); renderEcho(); }
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("#menu, #menu-btn"))
    $("menu").style.display = "none";
});

// --- 14. PROZENTE (Lohn auf die Ziele verteilen, Einkommen speichern) ---
// Jedes Ziel hat einen Anteil "pct" am Lohn. Beträge sind auf .00/.50 gerundet.
let shareId = null, incomeId = null, selMonth = null;
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const GLOBE = `<svg viewBox="0 0 48 48" fill="none" stroke="#5c1f2e" stroke-width="2" aria-hidden="true"><circle cx="24" cy="24" r="21"/><ellipse cx="24" cy="24" rx="9" ry="21"/><path d="M3 24h42M7 13h34M7 35h34"/></svg>`;

// Alte Einstellungen der Percentages-Seite (nur noch für die einmalige Übernahme)
function getPct() {
  let s = {};
  try {
    s = JSON.parse(localStorage.getItem("pct_settings")) || {};
  } catch (e) {}
  const out = {};
  Object.keys(PCT_DEFAULTS).forEach((k) => {
    const v = Number(s[k]);
    out[k] = isFinite(v) && v >= 0 ? v : PCT_DEFAULTS[k];
  });
  return out;
}
// Einmalig: bisherige Prozente auf die passenden Ziele übertragen
function migrateShares() {
  if (localStorage.getItem("goal_pct_done")) return;
  const p = getPct(), of = (k) => round2((p.savings * p[k]) / 100);
  [
    [of("travels"), ["travels"], ["travels", "travel", "reisen"]],
    [of("college"), ["studies"], ["college", "uni", "studium"]],
    [of("car"), ["car"], ["car", "auto"]],
    [of("computer"), [], ["computer", "pc", "laptop"]],
    [p.etf, [], ["worldetf", "world etf", "etf"]],
    [p.reserves, [], ["reserves", "reserven", "rücklagen"]],
  ].forEach(([share, ids, names]) => {
    const free = goals.filter((g) => g.pct === undefined);
    const g = free.find((g) => names.includes(g.name.trim().toLowerCase())) || free.find((g) => ids.includes(g.id));
    if (g) g.pct = share;
  });
  saveGoals();
  localStorage.setItem("goal_pct_done", "1");
}
// Verteilt "units" (ganze Halb-Euro-Einheiten) nach Prozent, Rest nach größtem Nachkommaanteil
function allocate(units, pcts) {
  const sum = pcts.reduce((a, b) => a + b, 0);
  if (units <= 0 || sum <= 0) return pcts.map(() => 0);
  const ideal = pcts.map((p) => (units * p) / sum);
  const out = ideal.map(Math.floor);
  const rest = units - out.reduce((a, b) => a + b, 0);
  const order = ideal
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < rest; k++) out[order[k % order.length].i]++;
  return out;
}
function pctCur() {
  return localStorage.getItem("pct_cur") || "AUD";
}
function setPctCur(c) {
  localStorage.setItem("pct_cur", c);
  renderPercentages();
}
function computePct() {
  const raw = parseNum($("pct-wage").value);
  const wage = isNaN(raw) ? 0 : Math.abs(raw);
  const cur = pctCur();
  const wageEur = cur === "AUD" ? roundHalf(wage / getRate()) : roundHalf(wage);
  const pcts = goals.map((g) => g.pct || 0);
  const total = round2(pcts.reduce((a, b) => a + b, 0));
  const units = Math.round((wageEur * 2 * total) / 100);
  const amounts = allocate(units, pcts);
  const split = goals.map((g, i) => ({ id: g.id, name: g.name, pct: pcts[i], eur: amounts[i] / 2 }));
  return { wage, cur, wageEur, total, split };
}
function renderPercentages() {
  const c = computePct(), box = $("pct-rows"), top = box.scrollTop;
  ["EUR", "AUD"].forEach((k) => $("cur-" + k).classList.toggle("on", c.cur === k));
  $("pct-rate-info").innerText =
    c.cur === "AUD" ? (c.wage > 0 ? `= ${fmt(c.wageEur)} · ` : "") + `1 € = ${pctStr(getRate())}$` : "";
  box.innerHTML = goals.length
    ? goals.map((g, i) => `
  <button class="prow" onclick="openShare('${g.id}')">
    <span class="pimg"${g.img ? ` style="background-image:url('${g.img}')"` : ""}>${g.img ? "" : GLOBE}</span>
    <span class="pname"><span>${esc(g.name)}</span><small>${pctStr(c.split[i].pct)}%</small></span>
    <span class="pamt">${fmt(c.split[i].eur)}</span>
  </button>`).join("")
    : '<p class="list-empty">Noch keine Ziele. Lege sie unter Ersparnisse an.</p>';
  box.scrollTop = top;
  $("pct-free").innerText = !goals.length ? ""
    : c.total > 100 ? `${pctStr(c.total)}% verteilt, das sind mehr als 100%`
    : c.total < 100 ? `${pctStr(round2(100 - c.total))}% noch nicht verteilt` : "";
}
function openShare(id) {
  const g = goals.find((g) => g.id === id);
  if (!g) return;
  shareId = id;
  $("share-title").innerText = g.name;
  $("share-pct").value = g.pct ? pctStr(g.pct) : "";
  $("share-modal").style.display = "flex";
  $("share-pct").focus();
}
function saveShare() {
  const g = goals.find((g) => g.id === shareId), n = parseNum($("share-pct").value);
  if (g) {
    g.pct = isNaN(n) ? 0 : Math.min(100, Math.max(0, round2(n)));
    saveGoals();
  }
  closeM("share-modal");
  renderPercentages();
}
function setHistory() {
  localStorage.setItem("pct_history", JSON.stringify(pctHistory));
}
function savePct() {
  const c = computePct();
  if (!(c.wage > 0)) {
    alert("Bitte zuerst deinen Lohn eingeben");
    return;
  }
  const date = localDate();
  pctHistory.unshift({
    id: Date.now(),
    name: $("pct-name").value.trim(),
    date,
    cur: c.cur,
    wage: c.wage,
    rate: getRate(),
    wageEur: c.wageEur,
    split: c.split.filter((x) => x.pct > 0),
  });
  setHistory();
  $("pct-name").value = "";
  selMonth = date.slice(0, 7);
  $("in-det").open = true;
  renderIncome();
}
function addToGoals() {
  const c = computePct(), parts = c.split.filter((x) => x.eur > 0);
  if (!(c.wage > 0)) {
    alert("Bitte zuerst deinen Lohn eingeben");
    return;
  }
  if (c.total > 100) {
    alert("Deine Anteile ergeben mehr als 100%");
    return;
  }
  if (!parts.length) {
    alert("Tippe ein Ziel an, um seinen Anteil festzulegen");
    return;
  }
  if (!confirm("Diese Beträge zu deinen Zielen hinzufügen?\n\n" + parts.map((x) => `${x.name}: ${fmt(x.eur)}`).join("\n"))) return;
  parts.forEach((x) => {
    const g = goals.find((g) => g.id === x.id);
    if (g) g.saved = round2((g.saved || 0) + x.eur);
  });
  saveGoals();
  renderGoals();
  alert("Zu deinen Zielen hinzugefügt.");
}

// Einkommen pro Monat
function addMonths(m, n) {
  const [y, mo] = m.split("-").map(Number);
  return localDate(new Date(y, mo - 1 + n, 1)).slice(0, 7);
}
function shiftMonth(n) {
  selMonth = addMonths(selMonth || localDate().slice(0, 7), n);
  renderIncome();
}
function pickMonth(v) {
  selMonth = v;
  renderIncome();
}
function renderIncome() {
  const now = localDate().slice(0, 7);
  if (!selMonth) selMonth = now;
  const expenses = getEx();
  let a = addMonths(now, -12), b = now;
  [...pctHistory, ...expenses].forEach((x) => {
    const m = String(x.date).slice(0, 7);
    if (m < a) a = m;
    if (m > b) b = m;
  });
  if (selMonth < a) a = selMonth;
  if (selMonth > b) b = selMonth;
  let o = "";
  for (let m = a; m <= b; m = addMonths(m, 1))
    o += `<option value="${m}"${m === selMonth ? " selected" : ""}>${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}</option>`;
  $("in-sel").innerHTML = o;
  const inMonth = (x) => String(x.date).slice(0, 7) === selMonth;
  const list = pctHistory.filter(inMonth).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id);
  $("in-total").innerText = fmt(round2(list.reduce((s, h) => s + h.wageEur, 0)));
  $("in-spent").innerText = fmt(round2(expenses.filter(inMonth).reduce((s, e) => s + e.eur, 0)));
  $("in-list").innerHTML = list.length
    ? list.map((h) => `<div class="xi" onclick="openIncome(${h.id})"><div class="xa">${fmt(h.wageEur)}${h.cur === "AUD" ? `<small>${fmtAud(h.wage)}</small>` : ""}</div><div class="xk">${esc(h.name || "Lohn")}</div><div class="xdt">${fmtDate(h.date)}</div><button class="xx" onclick="event.stopPropagation();deletePct(${h.id})" aria-label="Löschen">✕</button></div>`).join("")
    : '<p class="list-empty">Kein Einkommen in diesem Monat</p>';
}
// Aufteilung eines Eintrags (auch für Einträge der alten Percentages-Seite)
function splitOf(h) {
  if (h.split) return h.split;
  const names = { travels: "Travels", college: "College", car: "Car", computer: "Computer", etf: "WorldETF", reserves: "Reserves" };
  return Object.keys(names)
    .filter((k) => h.parts && h.parts[k] > 0)
    .map((k) => ({ name: names[k], eur: h.parts[k] }));
}
function openIncome(id) {
  const h = pctHistory.find((h) => h.id === id);
  if (!h) return;
  incomeId = id;
  $("in-name").value = h.name || "";
  $("in-date").value = h.date;
  $("in-split").innerHTML = splitOf(h)
    .map((x) => `<div class="pct-line"><span>${esc(x.name)}${x.pct ? ` (${pctStr(x.pct)}%)` : ""}</span><span>${fmt(x.eur)}</span></div>`)
    .join("");
  $("in-modal").style.display = "flex";
}
function saveIncome() {
  const h = pctHistory.find((h) => h.id === incomeId);
  if (h) {
    h.name = $("in-name").value.trim();
    h.date = $("in-date").value || h.date;
    selMonth = h.date.slice(0, 7);
    setHistory();
  }
  closeM("in-modal");
  renderIncome();
}
function deletePct(id) {
  if (!confirm("Dieses Einkommen wirklich löschen?")) return;
  pctHistory = pctHistory.filter((h) => h.id !== id);
  setHistory();
  renderIncome();
}

// Lohn-Feld
$("pct-wage").addEventListener("input", renderPercentages);
$("pct-wage").addEventListener("focus", () => {
  $("pct-wage").value = editStr($("pct-wage").value);
});
$("pct-wage").addEventListener("blur", () => {
  const n = parseNum($("pct-wage").value);
  $("pct-wage").value = isNaN(n) ? "" : fmt(Math.abs(n)).replace("€", "");
});
["pct-wage", "pct-name"].forEach((id) =>
  $(id).addEventListener("keydown", (e) => e.key === "Enter" && e.target.blur()),
);
$("share-pct").addEventListener("keydown", (e) => e.key === "Enter" && saveShare());
// --- 15. GETEILTE AUSGABEN (wie Tricount) ---
// Speicher: "split_people", "split_entries", "split_in_total", "split_cur"
// Gerechnet wird in ganzen Cent, getrennt nach € und $. Umgerechnet wird erst bei der Anzeige.
function loadList(k) {
  try { const a = JSON.parse(localStorage.getItem(k)); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function saveList(k, a) { localStorage.setItem(k, JSON.stringify(a)); }
function getPeople() { return loadList("split_people"); }
function getSplits() { return loadList("split_entries"); }
function nameOf(id) {
  if (id === "me") return "Ich";
  const p = getPeople().find((p) => p.id === id);
  return p ? p.name : "?";
}
function cents(n) { return Math.round(n * 100); }
function money(n, cur) { return cur === "AUD" ? fmtAud(n) : fmt(n); }
function splitCur() { return localStorage.getItem("split_cur") || "EUR"; }
function setSplitCur(c) { localStorage.setItem("split_cur", c); renderSplit(); }
// {EUR, AUD} in Cent -> Betrag in der gewünschten Währung
function inCur(v, cur) {
  const c = cur === "AUD" ? v.AUD + v.EUR * getRate() : v.EUR + v.AUD / getRate();
  return Math.round(c) / 100;
}
// Schulden werden auf 50 Cent gerundet angezeigt und abgerechnet. Einzelne Einträge bleiben genau.
function debtIn(v, cur) { return roundHalf(inCur(v, cur)) || 0; }

// Offene Anteile: noch nicht abgerechnet. e.off = gerade ausgeblendet.
function openItems() {
  const out = [];
  getSplits().forEach((e) => {
    if (e.type === "pay") return;
    Object.entries(e.shares).forEach(([p, c]) => {
      if (p !== e.payer && c && !(e.done && e.done[p])) out.push({ e, from: p, to: e.payer, cur: e.cur, c });
    });
  });
  return out;
}
function pairKey(a, b) { return a < b ? a + "|" + b : b + "|" + a; }
function neg(v) { return { EUR: -v.EUR, AUD: -v.AUD }; }
// Je Personenpaar: "from schuldet to". v = eingeblendet, hidden = ausgeblendet
function pairDebts() {
  const map = {};
  openItems().forEach((it) => {
    const key = pairKey(it.from, it.to), [from, to] = key.split("|");
    const d = map[key] || (map[key] = { from, to, v: { EUR: 0, AUD: 0 }, hidden: { EUR: 0, AUD: 0 }, items: [], off: 0 });
    const sign = it.from === from ? 1 : -1;
    if (it.e.off) { d.hidden[it.cur] += sign * it.c; d.off++; }
    else { d.v[it.cur] += sign * it.c; d.items.push(it); }
  });
  // früher zu viel / zu wenig gezahlt
  carries().forEach((c) => {
    const key = pairKey(c.from, c.to), [from, to] = key.split("|");
    const d = map[key] || (map[key] = { from, to, v: { EUR: 0, AUD: 0 }, hidden: { EUR: 0, AUD: 0 }, items: [], off: 0 });
    d.carry = c.from === d.from ? c.v : neg(c.v);
  });
  return Object.values(map).map((d) => {
    d.carry = d.carry || { EUR: 0, AUD: 0 };
    if (inCur(d.items.length || hasCarry(d) ? plus(d.v, d.carry) : d.hidden, "EUR") < 0) {
      [d.from, d.to] = [d.to, d.from]; d.v = neg(d.v); d.hidden = neg(d.hidden); d.carry = neg(d.carry);
    }
    return d;
  });
}
function plus(a, b) { return { EUR: a.EUR + b.EUR, AUD: a.AUD + b.AUD }; }
function hasCarry(d) { return debtIn(d.carry, "EUR") !== 0; }
// Unterschiede aus Rückzahlungen (zu viel / zu wenig), ebenfalls "from schuldet to"
// Was gerundet 0 ergibt, bleibt gespeichert und taucht auf, sobald es zusammen 50 Cent sind
function carries() {
  const map = {};
  getSplits().filter((p) => p.type === "pay" && p.adj).forEach((p) => {
    const key = pairKey(p.from, p.to), sign = p.from < p.to ? 1 : -1;
    const v = map[key] || (map[key] = { EUR: 0, AUD: 0 });
    v[p.cur] += sign * (p.due - p.paid);
    v.EUR -= sign * p.adj.EUR;
    v.AUD -= sign * p.adj.AUD;
  });
  return Object.entries(map).map(([key, v]) => {
    let [from, to] = key.split("|");
    if (inCur(v, "EUR") < 0) { [from, to] = [to, from]; v = neg(v); }
    return { from, to, v };
  }).filter((d) => debtIn(d.v, "EUR") > 0);
}
function carryFor(from, to) {
  const c = carries().find((c) => pairKey(c.from, c.to) === pairKey(from, to));
  return !c ? { EUR: 0, AUD: 0 } : c.from === from ? c.v : neg(c.v);
}
// Dein Stand: alles Offene, auch Ausgeblendetes (das Geld ist ja noch offen)
function myDebt(cur = "EUR") {
  let get = 0, owe = 0, raw = 0;
  pairDebts().forEach((d) => {
    if (d.from !== "me" && d.to !== "me") return;
    const sign = d.from === "me" ? -1 : 1, open = plus(d.v, d.hidden);
    const n = sign * debtIn(plus(open, d.carry), cur);
    raw += sign * debtIn(open, cur);
    if (n > 0) get += n; else owe -= n;
  });
  return { get: round2(get), owe: round2(owe), net: round2(get - owe), raw: round2(raw) };
}

// ---------- Debt-Karte auf dem Dashboard ----------
function debtInTotal() { return localStorage.getItem("split_in_total") !== "0"; }
function setDebtInTotal(v) {
  localStorage.setItem("split_in_total", v ? "1" : "0");
  renderCards();
}
function openDebtMenu() {
  $("dc-total").checked = debtInTotal();
  $("dc-modal").style.display = "flex";
}
function debtCard() {
  const m = myDebt();
  return `<div class="bc" style="background:linear-gradient(135deg,#1d2a44,#5c6f9e);color:#fff">
<div class="ct"><span style="flex:1;font-size:15px;font-weight:500">Schulden</span><button class="cm" onclick="openDebtMenu()" aria-label="Menü">···</button></div>
<div><div class="cbal">${fmt(m.net)}${Math.abs(m.net - m.raw) >= 0.005 ? `<small class="vorig">${fmt(m.raw)}</small>` : ""}</div></div>
<div class="dnet">Du bekommst ${fmt(m.get)}<br>Du schuldest ${fmt(m.owe)}</div>
<div class="cb"><span class="dnet">${debtInTotal() ? "Unter Gesamt angezeigt" : "Nicht unter Gesamt"}</span><button class="dgo" onclick="showView('split-view')">Öffnen ›</button></div>
    </div>`;
}

// ---------- Ansicht ----------
function renderSplit() {
  const cur = splitCur(), other = cur === "EUR" ? "AUD" : "EUR", m = myDebt(cur), debtsNow = pairDebts();
  ["EUR", "AUD"].forEach((k) => $("sp-" + k).classList.toggle("on", cur === k));
  $("sp-net").innerHTML = money(m.net, cur) + (Math.abs(m.net - m.raw) >= 0.005 ? `<small class="vorig">${money(m.raw, cur)}</small>` : "");
  $("sp-sub").innerText = `Du bekommst ${money(m.get, cur)} · Du schuldest ${money(m.owe, cur)}`;

  const mine = (d) => d.from === "me" || d.to === "me";
  const colOf = (d) => (d.to === "me" ? "#007E50" : d.from === "me" ? RED : "#1d1d1b");
  // deine Schulden zuerst, dann die der anderen untereinander
  debtsNow.sort((a, b) => mine(b) - mine(a));
  $("sp-debts").innerHTML = debtsNow.length
    ? debtsNow.map((d) => {
        const who = d.to === "me" ? `${esc(nameOf(d.from))} schuldet dir`
          : d.from === "me" ? `Du schuldest ${esc(nameOf(d.to))}`
          : `${esc(nameOf(d.from))} schuldet ${esc(nameOf(d.to))}`;
        // Ursprungswährungen zeigen, wenn die Anzeige umgerechnet ist
        const tot = plus(d.v, d.carry);
        const orig = hasCarry(d) ? `<span class="sorig">${money(debtIn(d.v, cur), cur)}</span>` : "";
        const parts = tot[other]
          ? [[tot.EUR, "EUR"], [tot.AUD, "AUD"]].filter((p) => p[0]).sort((a, b) => b[0] - a[0])
              .map((p, i) => (p[0] < 0 ? "− " : i ? "+ " : "") + money(Math.abs(p[0]) / 100, p[1])).join(" ")
          : "";
        const h = debtIn(d.hidden, cur), [hf, ht] = h < 0 ? [d.to, d.from] : [d.from, d.to];
        const hwho = ht === "me" ? `${esc(nameOf(hf))} schuldet dir` : hf === "me" ? `du schuldest ${esc(nameOf(ht))}` : `${esc(nameOf(hf))} schuldet ${esc(nameOf(ht))}`;
        const hid = d.off ? `<small>ausgeblendet: ${hwho} ${money(Math.abs(h), cur)}</small>` : "";
        return `<div class="srow"><div class="stop"><div class="swho">${who}${hid}</div><div class="samt" style="color:${colOf(d)}">${orig}${money(debtIn(tot, cur), cur)}${parts ? `<small>${parts}</small>` : ""}</div></div>
    ${d.items.length || hasCarry(d) ? `<button class="spay" onclick="openPay('${d.from}','${d.to}')">Als bezahlt markieren</button>` : ""}</div>`;
      }).join("")
    : '<p class="list-empty">Alles ausgeglichen ✓</p>';

  const hiddenCount = new Set(openItems().filter((i) => i.e.off).map((i) => i.e.id)).size;
  if (hiddenCount) $("sp-sub").innerText += " (mit Ausgeblendetem)";
  $("sp-hidden").innerHTML = hiddenCount
    ? `<div class="shidden"><span>${hiddenCount} ${hiddenCount === 1 ? "Eintrag" : "Einträge"} ausgeblendet</span><button onclick="showAll()">Alle einblenden</button></div>`
    : "";

  const diffs = carries().sort((a, b) => mine(b) - mine(a));
  $("sp-diffs").innerHTML = diffs.length
    ? diffs.map((d) => {
        // Satz aus Sicht dessen, der zuletzt gezahlt hat
        const last = getSplits().filter((p) => p.type === "pay" && !p.clear && pairKey(p.from, p.to) === pairKey(d.from, d.to))
          .sort((a, b) => b.id - a.id)[0];
        const payer = last ? last.from : d.from, rec = payer === d.from ? d.to : d.from;
        const word = payer === d.from ? "zu wenig" : "zu viel";
        const who = payer === "me" ? `Du hast ${esc(nameOf(rec))}` : `${esc(nameOf(payer))} hat ${rec === "me" ? "dir" : esc(nameOf(rec))}`;
        return `<div class="srow"><div class="stop"><div class="swho">${who} <b>${word}</b> gezahlt<small>oben schon eingerechnet</small></div><div class="samt" style="color:${colOf(d)}">${money(debtIn(d.v, cur), cur)}</div></div>
    <button class="spay" onclick="clearCarry('${d.from}','${d.to}')">Unterschied erledigt</button></div>`;
      }).join("")
    : '<p class="list-empty">Keine Unterschiede</p>';

  const list = getSplits().sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id);
  $("sp-list").innerHTML = list.length
    ? list.map((e) => {
        const del = `<button class="xx" onclick="event.stopPropagation();delSplit(${e.id})" aria-label="Löschen">✕</button>`;
        if (e.type === "pay") {
          const due = e.clear ? "Unterschied erledigt" : "Rückzahlung";
          const amt = e.clear ? "–" : money(e.paid / 100, e.cur);
          return `<div class="xi"><span class="xdone">✓</span><div class="xa">${amt}${e.clear ? "" : `<small>fällig ${money(e.due / 100, e.cur)}</small>`}</div><div class="xk"><i style="background:#007E50"></i><div class="xtx">${due}<small>${esc(nameOf(e.from))} → ${esc(nameOf(e.to))} · ${fmtDate(e.date)}</small></div></div>${del}</div>`;
        }
        const c = CATS.find((c) => c.n === e.cat) || OTHER_CAT;
        const o = e.cur === "EUR" ? "AUD" : "EUR";
        const conv = debtIn({ EUR: 0, AUD: 0, [e.cur]: cents(e.amt) }, o);
        const open = Object.entries(e.shares).some(([p, v]) => p !== e.payer && v && !(e.done && e.done[p]));
        const some = e.done && Object.keys(e.done).length > 0;
        const box = open
          ? `<input type="checkbox" ${e.off ? "" : "checked"} onclick="event.stopPropagation()" onchange="toggleOff(${e.id},this.checked)" aria-label="Mitzählen">`
          : `<span class="xdone">${some ? "✓" : ""}</span>`;
        const state = some ? (open ? " · teils bezahlt" : " · bezahlt") : "";
        return `<div class="xi${open && e.off ? " off" : ""}" onclick="openSplit(${e.id})">${box}<div class="xa">${money(e.amt, e.cur)}<small>≈ ${money(conv, o)}</small></div><div class="xk"><i style="background:${c.c}"></i><div class="xtx">${esc(e.title || c.n)}<small>${e.title ? esc(c.n) + " · " : ""}${e.payer === "me" ? "du hast" : esc(nameOf(e.payer)) + " hat"} bezahlt · ${fmtDate(e.date)}${state}</small></div></div>${del}</div>`;
      }).join("")
    : '<p class="list-empty">Noch keine Ausgaben</p>';

  $("sp-people").innerHTML = '<span class="chip me">Ich</span>' + getPeople().filter((p) => !p.gone)
    .map((p) => `<span class="chip">${esc(p.name)}<button class="xx" onclick="removePerson('${p.id}')" aria-label="Person entfernen">✕</button></span>`).join("");
}

// ---------- Personen ----------
function addPerson() {
  const name = $("sp-person").value.trim();
  if (!name) return;
  const a = getPeople();
  if (name.toLowerCase() === "ich" || a.some((p) => !p.gone && p.name.toLowerCase() === name.toLowerCase())) {
    alert("Diesen Namen gibt es schon");
    return;
  }
  a.push({ id: "p" + Date.now(), name });
  saveList("split_people", a);
  $("sp-person").value = "";
  renderSplit();
}
// Entfernen nur ohne offene Schulden. Der Name bleibt für alte Einträge erhalten.
function removePerson(id) {
  if ([...pairDebts(), ...carries()].some((d) => d.from === id || d.to === id)) {
    alert(`${nameOf(id)} hat noch offene Beträge. Bitte zuerst ausgleichen.`);
    return;
  }
  if (!confirm(`${nameOf(id)} entfernen?`)) return;
  saveList("split_people", getPeople().map((p) => (p.id === id ? { ...p, gone: true } : p)));
  renderSplit();
}
$("sp-person").addEventListener("keydown", (e) => e.key === "Enter" && addPerson());

// ---------- Ausgabe anlegen / bearbeiten ----------
function openSplit(id) {
  const e = getSplits().find((e) => e.id === id && e.type !== "pay");
  if (e && e.done && Object.keys(e.done).length) { alert(LOCKED()); return; }
  const used = e ? [e.payer, ...Object.keys(e.shares)] : [];
  const ids = ["me", ...getPeople().filter((p) => !p.gone || used.includes(p.id)).map((p) => p.id)];
  if (ids.length < 2) { alert("Bitte zuerst unten eine Person hinzufügen"); return; }
  splitDraft = {
    id: e ? e.id : null,
    mode: e ? e.mode : "eq",
    rows: ids.map((p) => ({
      id: p,
      on: e ? p in e.shares : true,
      val: e && p in e.shares ? String(e.shares[p] / 100).replace(".", ",") : "",
    })),
  };
  $("sp-title").innerText = e ? "Ausgabe bearbeiten" : "Geteilte Ausgabe";
  $("sp-cat").innerHTML = CATS.map((c) => `<option>${esc(c.n)}</option>`).join("");
  $("sp-payer").innerHTML = ids.map((p) => `<option value="${p}">${esc(nameOf(p))}</option>`).join("");
  $("sp-name").value = e ? e.title : "";
  $("sp-cur").value = e ? e.cur : splitCur();
  $("sp-amt").value = e ? String(e.amt).replace(".", ",") : "";
  $("sp-cat").value = e ? e.cat : CATS[1].n;
  $("sp-date").value = e ? e.date : localDate();
  $("sp-payer").value = e ? e.payer : "me";
  // ältere Einträge bleiben, wie sie sind: nichts wird nachträglich doppelt gezählt
  $("sp-asex").checked = e ? getEx().some((x) => x.split === e.id) : true;
  $("sp-acc").innerHTML = accOptions(e ? e.acc : localStorage.getItem("x_acc") || "");
  renderShares();
  $("sp-modal").style.display = "flex";
}
function draftTotal() {
  const n = Math.abs(parseNum($("sp-amt").value));
  return isNaN(n) ? 0 : cents(n);
}
// Gleich verteilen; übrige Cent trägt zuerst, wer bezahlt hat
function equalShares() {
  const payer = $("sp-payer").value, total = draftTotal();
  const on = splitDraft.rows.filter((r) => r.on).map((r) => r.id)
    .sort((a, b) => (b === payer) - (a === payer));
  const out = {};
  on.forEach((p, i) => (out[p] = Math.floor(total / on.length) + (i < total % on.length ? 1 : 0)));
  return out;
}
function renderShares() {
  const amt = splitDraft.mode === "amt";
  $("sp-eq").classList.toggle("on", !amt);
  $("sp-am").classList.toggle("on", amt);
  $("sp-shares").innerHTML = splitDraft.rows.map((r, i) => `<label class="shr">
  <input type="checkbox" ${r.on ? "checked" : ""} onchange="toggleShare(${i},this.checked)">
  <span>${esc(nameOf(r.id))}</span>
  ${amt ? `<input type="text" inputmode="decimal" value="${esc(r.val)}" placeholder="0,00" ${r.on ? "" : "disabled"} oninput="splitDraft.rows[${i}].val=this.value;splitPreview()">` : `<b id="sp-v${i}"></b>`}
</label>`).join("");
  splitPreview();
}
function toggleShare(i, on) {
  splitDraft.rows[i].on = on;
  renderShares();
}
function setSplitMode(mode) {
  // beim Wechsel zu "Beträge" mit der gleichen Aufteilung vorausfüllen
  if (mode === "amt" && splitDraft.mode === "eq" && draftTotal()) {
    const eq = equalShares();
    splitDraft.rows.forEach((r) => (r.val = r.on ? (eq[r.id] / 100).toFixed(2).replace(".", ",") : ""));
  }
  splitDraft.mode = mode;
  renderShares();
}
function amountShares() {
  const out = {};
  splitDraft.rows.filter((r) => r.on).forEach((r) => {
    const n = Math.abs(parseNum(r.val));
    out[r.id] = isNaN(n) ? 0 : cents(n);
  });
  return out;
}
function splitPreview() {
  const cur = $("sp-cur").value, hint = $("sp-hint");
  hint.className = "shint";
  $("sp-accrow").style.display = $("sp-payer").value === "me" ? "block" : "none";
  if (splitDraft.mode === "eq") {
    const eq = equalShares();
    splitDraft.rows.forEach((r, i) => ($("sp-v" + i).innerText = money((eq[r.id] || 0) / 100, cur)));
    hint.innerText = Object.keys(eq).length ? "" : "Mindestens eine Person auswählen";
    return;
  }
  const total = draftTotal(), rest = total - Object.values(amountShares()).reduce((a, b) => a + b, 0);
  if (!total) hint.innerText = "Bitte oben den Gesamtbetrag eingeben";
  else if (rest > 0) hint.innerText = `Noch ${money(rest / 100, cur)} offen`;
  else if (rest < 0) hint.innerText = `${money(-rest / 100, cur)} zu viel`;
  else { hint.innerText = "Passt genau ✓"; hint.className = "shint ok"; }
}
function saveSplit() {
  const total = draftTotal(), date = $("sp-date").value;
  if (!total || !date) { alert("Bitte gültigen Betrag und Datum eingeben"); return; }
  const shares = splitDraft.mode === "eq" ? equalShares() : amountShares();
  const sum = Object.values(shares).reduce((a, b) => a + b, 0);
  if (sum !== total) { alert("Die Beträge müssen zusammen den Gesamtbetrag ergeben"); return; }
  const data = {
    id: splitDraft.id || Date.now(), type: "ex", title: $("sp-name").value.trim(),
    cat: $("sp-cat").value, date, cur: $("sp-cur").value, amt: total / 100,
    payer: $("sp-payer").value, mode: splitDraft.mode, shares,
  };
  const old = getSplits().find((e) => e.id === data.id), acc = data.payer === "me" ? $("sp-acc").value : "";
  data.off = !!old?.off;
  // Hast du bezahlt, geht der ganze Betrag vom Konto ab (nicht nur dein Anteil)
  if (old && (old.acc || "") === acc && old.amt === data.amt && old.cur === data.cur) {
    if (old.acc) Object.assign(data, { acc: old.acc, accAmt: old.accAmt });
  } else {
    giveBack(old);
    takeFrom(data, acc, data.amt, data.cur);
  }
  saveList("split_entries", [...getSplits().filter((e) => e.id !== data.id), data]);
  linkShare(data, $("sp-asex").checked);
  closeM("sp-modal");
  $("sp-det").open = true;
  renderSplit();
}
// Dein Anteil als eigene Ausgabe (ohne Konto, das Konto hängt am geteilten Eintrag)
function linkShare(s, on) {
  const a = getEx(), old = a.find((e) => e.split === s.id), rest = a.filter((e) => e.split !== s.id), mine = s.shares.me || 0;
  if (on && mine) {
    const e = { id: old ? old.id : Date.now() + 1, name: s.title, cat: s.cat, date: s.date, cur: s.cur, amt: mine / 100, eur: 0, split: s.id };
    e.eur = exEur(e);
    rest.push(e);
  }
  setEx(rest);
}
function LOCKED() { return "Dieser Eintrag ist schon (teilweise) bezahlt. Lösche zuerst die Rückzahlung."; }
function toggleOff(id, on) {
  saveList("split_entries", getSplits().map((e) => (e.id === id ? { ...e, off: !on } : e)));
  renderSplit();
}
function showAll() {
  saveList("split_entries", getSplits().map((e) => (e.off ? { ...e, off: false } : e)));
  renderSplit();
}
function openPay(from, to) {
  const d = pairDebts().find((d) => d.from === from && d.to === to);
  if (!d || (!d.items.length && !hasCarry(d))) return;
  payDraft = { from, to, touched: false };
  $("pay-title").innerText = from === "me" ? `Du zahlst ${nameOf(to)}`
    : to === "me" ? `${nameOf(from)} zahlt dir` : `${nameOf(from)} zahlt ${nameOf(to)}`;
  $("pay-items").innerHTML = d.items.map((it) =>
    `<div class="pct-line"><span>${esc(it.e.title || it.e.cat)} · ${fmtDate(it.e.date)}</span><span>${money(((it.from === from ? 1 : -1) * it.c) / 100, it.cur)}</span></div>`).join("")
    || '<p class="list-empty">Nur der Unterschied von früher</p>';
  const has = debtIn(carryFor(from, to), "EUR") !== 0;
  $("pay-adjrow").style.display = has ? "flex" : "none";
  $("pay-adj").checked = has;
  $("pay-cur").value = splitCur();
  $("pay-accrow").style.display = from === "me" || to === "me" ? "block" : "none";
  $("pay-acclab").innerText = from === "me" ? "Von welchem Konto?" : "Auf welches Konto?";
  $("pay-acc").innerHTML = accOptions(localStorage.getItem("pay_acc") || "");
  updatePay();
  $("pay-modal").style.display = "flex";
}
function payCalc() {
  const { from, to } = payDraft, cur = $("pay-cur").value;
  const d = pairDebts().find((d) => d.from === from && d.to === to);
  const adj = $("pay-adj").checked ? carryFor(from, to) : { EUR: 0, AUD: 0 };
  const due = cents(debtIn(plus(d.v, adj), cur));
  return { d, adj, cur, due };
}
function updatePay() {
  const { cur, due } = payCalc(), hint = $("pay-hint");
  $("pay-adjv").innerText = money(debtIn(carryFor(payDraft.from, payDraft.to), cur), cur);
  $("pay-due").innerText = money(due / 100, cur);
  if (!payDraft.touched) $("pay-amt").value = (Math.max(due, 0) / 100).toFixed(2).replace(".", ",");
  const n = parseNum($("pay-amt").value);
  const diff = isNaN(n) ? null : cents(n) - due;
  hint.className = diff === 0 ? "shint ok" : "shint";
  hint.innerText = diff === null ? "" : diff === 0 ? "Passt genau ✓"
    : `${money(Math.abs(diff) / 100, cur)} ${diff > 0 ? "zu viel" : "zu wenig"}, wird gemerkt`;
}
function savePay() {
  const n = parseNum($("pay-amt").value);
  if (isNaN(n) || n < 0) { alert("Bitte den bezahlten Betrag eingeben"); return; }
  const { from, to } = payDraft, { d, adj, cur, due } = payCalc(), id = Date.now();
  const settled = {}; // Eintrag -> Personen, deren Anteil damit bezahlt ist
  d.items.forEach((it) => (settled[it.e.id] = [...(settled[it.e.id] || []), it.from]));
  // Ausgeblendete Einträge dieser beiden zählen danach wieder mit
  const again = new Set(openItems().filter((it) => it.e.off && pairKey(it.from, it.to) === pairKey(from, to)).map((it) => it.e.id));
  const entries = getSplits().map((e) => {
    const out = { ...e };
    if (settled[e.id]) {
      out.done = { ...e.done };
      settled[e.id].forEach((p) => (out.done[p] = id));
    }
    if (again.has(e.id)) out.off = false;
    return out;
  });
  const pay = { id, type: "pay", date: localDate(), from, to, eur: d.v.EUR, aud: d.v.AUD, adj, cur, due, paid: cents(n) };
  if (from === "me" || to === "me") {
    localStorage.setItem("pay_acc", $("pay-acc").value);
    takeFrom(pay, $("pay-acc").value, from === "me" ? n : -n, cur); // negativ = Geld kommt an
  }
  entries.push(pay);
  saveList("split_entries", entries);
  closeM("pay-modal");
  renderSplit();
}
function clearCarry(from, to) {
  if (!confirm("Diesen Unterschied als erledigt abhaken?")) return;
  saveList("split_entries", [...getSplits(), { id: Date.now(), type: "pay", clear: true, date: localDate(), from, to, eur: 0, aud: 0, adj: carryFor(from, to), cur: "EUR", due: 0, paid: 0 }]);
  renderSplit();
}
function delSplit(id) {
  const entry = getSplits().find((e) => e.id === id);
  if (!entry) return;
  const pay = entry.type === "pay";
  if (!pay && entry.done && Object.keys(entry.done).length) { alert(LOCKED()); return; }
  if (!confirm(pay ? "Diese Rückzahlung rückgängig machen?" : "Diesen Eintrag wirklich löschen?")) return;
  giveBack(entry);
  setEx(getEx().filter((e) => e.split !== id));
  let rest = getSplits().filter((e) => e.id !== id);
  if (pay) rest = rest.map((e) => (e.done
    ? { ...e, done: Object.fromEntries(Object.entries(e.done).filter(([, v]) => v !== id)) }
    : e));
  saveList("split_entries", rest);
  renderSplit();
}

// --- 16. SCHICHTEN (Kalender, Stunden und Lohn) ---
// Speicher: "shift_types"   [ {id, name, color, a, b, wage, cur, gone?} ]
//           "shift_entries" { "YYYY-MM-DD": {type, a, b, wage, cur} } – eine Schicht pro Tag
//           "shift_mode" (w/m/y), "shift_cur" (EUR/AUD)
// a/b = Start/Ende in Minuten seit Mitternacht. Jeder Tag merkt sich seinen eigenen Lohn.
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
function getShiftTypes() { return loadList("shift_types"); }
function getShifts() {
  try {
    const s = JSON.parse(localStorage.getItem("shift_entries"));
    return s && typeof s === "object" && !Array.isArray(s) ? s : {};
  } catch (e) { return {}; }
}
function setShifts(s) { localStorage.setItem("shift_entries", JSON.stringify(s)); }
function shiftMode() { return localStorage.getItem("shift_mode") || "m"; }
function shiftCur() { return localStorage.getItem("shift_cur") || "EUR"; }
function setShiftCur(c) { localStorage.setItem("shift_cur", c); renderShifts(); }

// 450 -> "7:30am"
function clock(m) {
  const h = Math.floor(m / 60), q = m % 60;
  return (h % 12 || 12) + (q ? ":" + q : "") + (h < 12 ? "am" : "pm");
}
// Ende vor dem Start = Schicht geht über Mitternacht
function shiftMins(e) { return e.b > e.a ? e.b - e.a : e.b - e.a + 1440; }
function hoursStr(m) { return pctStr(m / 60) + " h"; }
function shiftPay(e) { return round2((shiftMins(e) / 60) * e.wage); }
function sumMins(list) { return list.reduce((s, [, e]) => s + shiftMins(e), 0); }
function sumPay(list, cur) {
  const v = { EUR: 0, AUD: 0 };
  list.forEach(([, e]) => (v[e.cur] += cents(shiftPay(e))));
  return inCur(v, cur);
}
function weekdayOf(key) {
  const [y, m, d] = key.split("-").map(Number);
  return WEEKDAYS[(new Date(y, m - 1, d).getDay() + 6) % 7];
}

// ---------- Zeitraum ----------
// Erster und letzter Tag der gewählten Woche / des Monats / des Jahres
function shiftRange() {
  const mode = shiftMode(), [y, m] = selShiftDay.split("-").map(Number);
  if (mode === "w") { const a = monOfStr(selShiftDay); return [a, addDays(a, 6)]; }
  if (mode === "m") return [localDate(new Date(y, m - 1, 1)), localDate(new Date(y, m, 0))];
  return [`${y}-01-01`, `${y}-12-31`];
}
function stepPeriod(key, n) {
  const mode = shiftMode();
  return mode === "w" ? addDays(key, 7 * n) : mode === "m" ? addMonths(key.slice(0, 7), n) + "-01" : `${Number(key.slice(0, 4)) + n}-01-01`;
}
function shiftPeriod(n) { selShiftDay = stepPeriod(shiftRange()[0], n); renderShifts(); }
function pickShiftPeriod(v) { selShiftDay = v; renderShifts(); }
function setShiftMode(mode) {
  // liegt heute im gezeigten Zeitraum, bleibt es auch im neuen sichtbar
  const [a, b] = shiftRange(), now = localDate();
  if (now >= a && now <= b) selShiftDay = now;
  localStorage.setItem("shift_mode", mode);
  renderShifts();
}
function openShiftMonth(m) { selShiftDay = m + "-01"; localStorage.setItem("shift_mode", "m"); renderShifts(); }
function periodLabel(key) {
  const mode = shiftMode(), y = key.slice(0, 4);
  return mode === "w" ? `Woche ${isoWeek(key).w} · ${weekRange(key)}` : mode === "m" ? `${MONTHS[Number(key.slice(5, 7)) - 1]} ${y}` : y;
}
function shiftsIn(a, b) {
  return Object.entries(getShifts()).filter(([k]) => k >= a && k <= b).sort((x, y) => x[0].localeCompare(y[0]));
}

// ---------- Ansicht ----------
function shiftYear(y, cur) {
  const now = localDate();
  return `<div class="fgrid y">${MONTHS.map((name, i) => {
    const m = `${y}-${String(i + 1).padStart(2, "0")}`, list = shiftsIn(m + "-01", m + "-31");
    return `<button class="fmon${now.startsWith(m) ? " now" : ""}" onclick="openShiftMonth('${m}')"><small>${name}</small><b>${list.length ? money(sumPay(list, cur), cur) : "–"}</b><small>${hoursStr(sumMins(list))}</small></button>`;
  }).join("")}</div>`;
}
function shiftGrid(a, b, types) {
  const mode = shiftMode(), now = localDate(), shifts = getShifts(), end = addDays(monOfStr(b), 6);
  let h = WEEKDAYS.map((d, i) => `<div class="fwd${i > 4 ? " we" : ""}">${d}</div>`).join("");
  for (let k = monOfStr(a), i = 0; k <= end; k = addDays(k, 1), i++) {
    const e = shifts[k], c = e && esc(types.find((t) => t.id === e.type).color);
    const cls = (i % 7 > 4 ? " we" : "") + (k < a || k > b ? " out" : "") + (k === now ? " today" : "");
    const pill = e ? `<span class="fp"><b style="background:${c};color:${textOn(c, c)}">${clock(e.a)}</b><span style="background:${c}33">${clock(e.b)}</span></span>` : "";
    h += `<button class="fday${cls}" onclick="openShiftDay('${k}')" aria-label="${fmtDate(k)}${e ? `, ${clock(e.a)} bis ${clock(e.b)}` : ""}"><span class="fn">${Number(k.slice(8))}</span>${pill}${e && mode === "w" ? `<span class="fh">${hoursStr(shiftMins(e))}</span>` : ""}</button>`;
  }
  return `<div class="fgrid ${mode}">${h}</div>`;
}
function renderShifts() {
  if (!selShiftDay) selShiftDay = localDate();
  const mode = shiftMode(), cur = shiftCur(), types = getShiftTypes(), [a, b] = shiftRange(), list = shiftsIn(a, b);
  ["w", "m", "y"].forEach((k) => $("f-" + k).classList.toggle("on", mode === k));
  ["EUR", "AUD"].forEach((k) => $("f-" + k).classList.toggle("on", cur === k));
  let o = "";
  for (let i = mode === "y" ? -3 : -12; i <= (mode === "y" ? 3 : 12); i++) {
    const k = stepPeriod(a, i);
    o += `<option value="${k}"${i ? "" : " selected"}>${periodLabel(k)}</option>`;
  }
  $("f-sel").innerHTML = o;
  $("f-cal").innerHTML = mode === "y" ? shiftYear(a.slice(0, 4), cur) : shiftGrid(a, b, types);

  const count = (n) => `${n} ${n === 1 ? "Schicht" : "Schichten"}`;
  const open = [...document.querySelectorAll(".fg[open]")].map((d) => d.dataset.type); // aufgeklappt lassen
  $("f-range").innerText = periodLabel(a);
  $("f-pay").innerHTML = types.map((t) => {
    const l = list.filter(([, e]) => e.type === t.id);
    if (!l.length) return "";
    return `<details class="fg" data-type="${t.id}"${open.includes(t.id) ? " open" : ""}><summary><i class="fdot" style="background:${esc(t.color)}"></i><span class="fnm">${esc(t.name)}<small>${count(l.length)}</small></span><span class="fam">${money(sumPay(l, cur), cur)}<small>${hoursStr(sumMins(l))}</small></span><span class="farr">›</span></summary>
    ${l.map((x) => `<div class="fl2" onclick="openShiftDay('${x[0]}')"><span>${weekdayOf(x[0])}, ${fmtDate(x[0]).slice(0, 6)}</span><span>${clock(x[1].a)}–${clock(x[1].b)}</span><span>${hoursStr(shiftMins(x[1]))}</span><span>${money(sumPay([x], cur), cur)}</span></div>`).join("")}</details>`;
  }).join("") || '<p class="list-empty">Keine Schichten in diesem Zeitraum</p>';
  $("f-total").innerText = money(sumPay(list, cur), cur);
  $("f-sub").innerText = `${hoursStr(sumMins(list))} · ${count(list.length)}`;

  $("f-types").innerHTML = types.filter((t) => !t.gone).map((t) => `<button class="ftype" onclick="openShiftType('${t.id}')"><span class="fsw" style="background:${esc(t.color)}"></span><span class="fnm">${esc(t.name)}<small>${clock(t.a)}–${clock(t.b)} · ${hoursStr(shiftMins(t))}</small></span><span class="fam">${money(t.wage, t.cur)}<small>pro Stunde</small></span></button>`).join("")
    || '<p class="list-empty">Tippe auf +, um deine erste Schicht anzulegen</p>';
}

// ---------- Uhrzeit wählen (nur Viertelstunden) ----------
function timeSelects(box, v, onchange) {
  const opt = (x, text, on) => `<option value="${x}"${on ? " selected" : ""}>${text}</option>`;
  const hours = Array.from({ length: 24 }, (_, h) => opt(h, `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`, h === Math.floor(v / 60)));
  const quarters = [0, 15, 30, 45].map((q) => opt(q, ":" + String(q).padStart(2, "0"), q === v % 60));
  $(box).innerHTML = `<select aria-label="Stunde" onchange="${onchange}">${hours.join("")}</select><select aria-label="Minuten" onchange="${onchange}">${quarters.join("")}</select>`;
}
function timeFrom(box) {
  const [h, q] = $(box).children;
  return Number(h.value) * 60 + Number(q.value);
}

// ---------- Tag eintragen / anpassen ----------
function openShiftDay(key) {
  const e = getShifts()[key], [, m, d] = key.split("-").map(Number);
  shiftDraft = { key, e: e ? { ...e } : null };
  $("sday-title").innerText = `${weekdayOf(key)}, ${d}. ${MONTHS[m - 1]}`;
  renderShiftDay();
  $("sday-modal").style.display = "flex";
}
function renderShiftDay() {
  const e = shiftDraft.e, types = getShiftTypes().filter((t) => !t.gone || (e && e.type === t.id));
  $("sday-pick").innerHTML = types.length
    ? `<div class="fpick${e ? " edit" : ""}">${types.map((t) => `<button${e && e.type === t.id ? ' class="on"' : ""} style="background:${esc(t.color)};color:${textOn(t.color, t.color)}" onclick="pickShift('${t.id}')">${esc(t.name)}<small>${clock(t.a)}–${clock(t.b)}</small></button>`).join("")}</div>`
    : `<p class="list-empty">Noch keine Schichten angelegt</p><button class="xbtn" onclick="closeM('sday-modal');openShiftType()">Schicht anlegen</button>`;
  $("sday-edit").style.display = e ? "block" : "none";
  if (!e) return;
  timeSelects("sday-a", e.a, "updateShiftDay()");
  timeSelects("sday-b", e.b, "updateShiftDay()");
  updateShiftDay();
}
// Leerer Tag: ein Tipp trägt die Schicht ein. Belegter Tag: Schicht wechseln, dann speichern.
function pickShift(id) {
  const t = getShiftTypes().find((t) => t.id === id), had = shiftDraft.e;
  if (!t || (had && had.type === id)) return;
  shiftDraft.e = { type: id, a: t.a, b: t.b, wage: t.wage, cur: t.cur };
  if (had) renderShiftDay();
  else saveShiftDay();
}
function updateShiftDay() {
  const e = shiftDraft.e;
  e.a = timeFrom("sday-a");
  e.b = timeFrom("sday-b");
  const same = e.a === e.b;
  $("sday-h").innerText = same ? "–" : hoursStr(shiftMins(e));
  $("sday-e").innerText = same ? "–" : money(shiftPay(e), e.cur);
  $("sday-hint").className = same ? "shint" : "shint ok";
  $("sday-hint").innerText = same ? "Start und Ende sind gleich" : e.b < e.a ? "Endet am nächsten Tag" : "";
}
function saveShiftDay() {
  const { key, e } = shiftDraft;
  if (e.a === e.b) return;
  setShifts({ ...getShifts(), [key]: e });
  closeM("sday-modal");
  renderShifts();
}
function deleteShiftDay() {
  if (!confirm("Diese Schicht wirklich entfernen?")) return;
  const s = getShifts();
  delete s[shiftDraft.key];
  setShifts(s);
  closeM("sday-modal");
  renderShifts();
}

// ---------- Meine Schichten ----------
function openShiftType(id) {
  const t = getShiftTypes().find((t) => t.id === id);
  shiftTypeId = t ? id : null;
  $("stype-title").innerText = t ? "Schicht bearbeiten" : "Neue Schicht";
  $("stype-name").value = t ? t.name : "";
  $("stype-color").value = t ? t.color : "#c74f97";
  timeSelects("stype-a", t ? t.a : 450, "shiftTypeHint()");
  timeSelects("stype-b", t ? t.b : 900, "shiftTypeHint()");
  $("stype-cur").value = t ? t.cur : shiftCur();
  $("stype-wage").value = t ? String(t.wage).replace(".", ",") : "";
  $("stype-old").checked = false;
  $("stype-del").style.display = t ? "block" : "none";
  shiftTypeHint();
  $("stype-modal").style.display = "flex";
}
function shiftTypeHint() {
  const t = getShiftTypes().find((t) => t.id === shiftTypeId);
  const wage = parseNum($("stype-wage").value), cur = $("stype-cur").value, e = { a: timeFrom("stype-a"), b: timeFrom("stype-b"), wage };
  const changed = t && (wage !== t.wage || cur !== t.cur) && Object.values(getShifts()).some((s) => s.type === t.id);
  $("stype-oldrow").style.display = changed ? "flex" : "none";
  const same = e.a === e.b;
  $("stype-hint").className = same ? "shint" : "shint ok";
  $("stype-hint").innerText = same ? "Start und Ende sind gleich" : hoursStr(shiftMins(e)) + (wage > 0 ? " · " + money(shiftPay(e), cur) : "");
}
function saveShiftType() {
  const name = $("stype-name").value.trim(), wage = parseNum($("stype-wage").value), a = timeFrom("stype-a"), b = timeFrom("stype-b");
  if (!name) { alert("Bitte einen Namen eingeben"); return; }
  if (a === b) { alert("Start und Ende dürfen nicht gleich sein"); return; }
  if (isNaN(wage) || wage < 0) { alert("Bitte deinen Lohn pro Stunde eingeben"); return; }
  const data = { name, color: $("stype-color").value, a, b, wage: round2(wage), cur: $("stype-cur").value };
  const types = getShiftTypes(), t = types.find((t) => t.id === shiftTypeId);
  if (t) {
    // geänderte Zeiten gelten nur für neue Tage, der Lohn auf Wunsch auch für alte
    if ($("stype-old").checked && $("stype-oldrow").style.display !== "none") {
      const s = getShifts();
      Object.values(s).forEach((e) => { if (e.type === t.id) { e.wage = data.wage; e.cur = data.cur; } });
      setShifts(s);
    }
    Object.assign(t, data);
  } else types.push({ id: "s" + Date.now(), ...data });
  saveList("shift_types", types);
  closeM("stype-modal");
  renderShifts();
}
// Bereits eingetragene Tage bleiben erhalten, die Schicht ist nur nicht mehr auswählbar
function deleteShiftType() {
  const types = getShiftTypes(), t = types.find((t) => t.id === shiftTypeId);
  if (!t || !confirm(`„${t.name}“ wirklich löschen? Bereits eingetragene Tage bleiben erhalten.`)) return;
  t.gone = true;
  saveList("shift_types", types);
  closeM("stype-modal");
  renderShifts();
}

// --- 17. VERTRÄGE (Abos und Raten) ---
// Speicher: "contracts" [ {id, name, color, img, cur, every, first, total, notice, prices, pauses, end?, acc, asEx, bookFrom} ], "contract_cur"
// acc = Konto, asEx = Zahlungen als Ausgabe eintragen, bookFrom = ab diesem Tag ist noch nichts eingetragen
// prices = [{from, c}] Preis in Cent ab Datum, pauses = [{from, until}] Zahlungen nach from bis einschließlich until fallen aus,
// total in Cent (0 = unbegrenzt), end = gelöscht am. Bezahltes wird immer aus den Terminen berechnet.
const EVERY = { w: { t: "pro Woche", perMonth: 52 / 12 }, m: { t: "pro Monat", n: 1, perMonth: 1 }, q: { t: "pro Quartal", n: 3, perMonth: 1 / 3 }, y: { t: "pro Jahr", n: 12, perMonth: 1 / 12 } };
const MAX_PAYMENTS = 5000;
let contractId = null, contractImg = "";
function getContracts() { return loadList("contracts"); }
function contractCur() { return localStorage.getItem("contract_cur") || "EUR"; }
function setContractCur(c) { localStorage.setItem("contract_cur", c); renderContracts(); }
function saveContracts(a) {
  try { saveList("contracts", a); } catch (e) { alert("Vertrag konnte nicht gespeichert werden (Speicher voll)"); return false; }
  return true;
}
// Gleicher Tag n Monate später, am Monatsende gekürzt (31.01. -> 28.02. -> 31.03.)
function plusMonths(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return localDate(new Date(y, m - 1 + n, Math.min(d, new Date(y, m + n, 0).getDate())));
}
function dueDate(c, i) { return c.every === "w" ? addDays(c.first, 7 * i) : plusMonths(c.first, i * EVERY[c.every].n); }
function priceAt(c, date) { return c.prices.reduce((p, x) => (x.from <= date ? x : p), c.prices[0]).c; }
function activePause(c) { const t = localDate(); return c.pauses.find((p) => p.from <= t && t <= p.until); }
function daysUntil(date) { return Math.round((new Date(date) - new Date(localDate())) / 864e5); }
// Geht alle Termine durch: bezahlt bis heute, nächste Zahlung, offene Raten, Kosten der nächsten 12 Monate
function contractInfo(c) {
  const today = localDate(), inYear = plusMonths(today, 12);
  const r = { paid: 0, count: 0, last: null, today: 0, next: null, nextC: 0, left: 0, year: 0 };
  let sum = 0;
  for (let i = 0; i < MAX_PAYMENTS; i++) {
    const d = dueDate(c, i);
    if ((c.end && d > c.end) || (c.total && sum >= c.total)) break;
    if (!c.total && r.next && d > inYear) break;
    if (c.pauses.some((p) => d > p.from && d <= p.until)) continue;
    const amt = c.total ? Math.min(priceAt(c, d), c.total - sum) : priceAt(c, d);
    sum += amt;
    if (d <= today) {
      r.paid += amt; r.count++; r.last = d;
      if (d === today) r.today = amt;
    } else {
      if (!r.next) { r.next = d; r.nextC = amt; }
      r.left++;
      if (d <= inYear) r.year += amt;
    }
  }
  r.done = !!c.total && r.paid >= c.total;
  r.past = !!c.end || r.done;
  r.price = priceAt(c, r.next || r.last || today);
  return r;
}
// Alle Zahlungen von "from" bis "to" (einschließlich)
function paymentsBetween(c, from, to) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < MAX_PAYMENTS; i++) {
    const d = dueDate(c, i);
    if (d > to || (c.end && d > c.end) || (c.total && sum >= c.total)) break;
    if (c.pauses.some((p) => d > p.from && d <= p.until)) continue;
    const amt = c.total ? Math.min(priceAt(c, d), c.total - sum) : priceAt(c, d);
    sum += amt;
    if (d >= from) out.push({ d, amt });
  }
  return out;
}
// Trägt fällige Zahlungen ein: als Ausgabe (asEx) und/oder als Abzug vom Konto (acc). Jeder Tag wird nur einmal
// geprüft. Verträge von früher starten erst morgen, damit nichts doppelt zählt, was schon von Hand eingetragen ist.
function bookContracts() {
  const today = localDate(), a = getContracts(), ex = getEx();
  let changed = false, n = 0;
  a.forEach((c) => {
    if (!c.bookFrom) Object.assign(c, { bookFrom: addDays(today, 1), asEx: !c.total, acc: c.acc || "" });
    else if (c.bookFrom > today) return;
    else {
      paymentsBetween(c, c.bookFrom, today).forEach((p) => {
        const e = { id: Date.now() + n++, name: c.name, cat: "Abos", date: p.d, cur: c.cur, amt: p.amt / 100, eur: 0, con: c.id };
        e.eur = exEur(e);
        takeFrom(e, c.acc, e.amt, e.cur);
        if (c.asEx) ex.push(e);
      });
      c.bookFrom = addDays(today, 1);
    }
    changed = true;
  });
  if (changed && saveContracts(a)) setEx(ex);
}
function ctMoney(c, v) { return money(v / 100, c.cur); }
function ratesText(n) { return `noch ${n} ${n === 1 ? "Rate" : "Raten"}`; }
function noticeSoon(c) { return c.notice && daysUntil(c.notice) >= 0 && daysUntil(c.notice) <= 30; }

function contractRow(c, r) {
  const p = activePause(c), sm = (t, cl) => `<small${cl ? ` class="${cl}"` : ""}>${t}</small>`;
  const lines = [];
  if (r.past) lines.push(r.done ? `Abbezahlt ✓ am ${fmtDate(r.last)}` : `Gelöscht am ${fmtDate(c.end)}`);
  else {
    if (p) lines.push(`Pausiert bis ${fmtDate(p.until)}`);
    if (r.next) lines.push(`Nächste: ${fmtDate(r.next)}`);
  }
  if (!c.total) lines.push(`Bisher ${ctMoney(c, r.paid)} bezahlt`);
  const notice = !r.past && c.notice && daysUntil(c.notice) >= 0 ? sm(`Kündbar bis ${fmtDate(c.notice)}`, noticeSoon(c) ? "due" : "") : "";
  const pct = c.total ? Math.floor((r.paid / c.total) * 100) : 0;
  const bar = c.total
    ? `<span class="cbar"><i${r.done ? ` class="full"` : ""} style="width:${pct}%"></i></span><span class="cinf">${ctMoney(c, r.paid)} von ${ctMoney(c, c.total)} bezahlt${r.past ? "" : " · " + ratesText(r.left)}</span>` : "";
  const logo = `<span class="clg" style="background-color:${esc(c.color)};color:${textOn(c.color, c.color)}${c.img ? `;background-image:url('${c.img}')` : ""}">${c.img ? "" : esc(c.name.charAt(0).toUpperCase())}</span>`;
  return `<button class="ctr${r.past || p ? " off" : ""}" onclick="openContractInfo('${c.id}')"><span class="cth">${logo}<span class="fnm">${esc(c.name)}${lines.map((t) => sm(t)).join("")}${notice}</span><span class="fam">${ctMoney(c, r.price)}<small>${EVERY[c.every].t}</small></span></span>${bar}</button>`;
}
function renderContracts() {
  const cur = contractCur(), all = getContracts().map((c) => ({ c, r: contractInfo(c) }));
  const now = all.filter((x) => !x.r.past), past = all.filter((x) => x.r.past), running = now.filter((x) => !activePause(x.c));
  ["EUR", "AUD"].forEach((k) => $("ct-" + k).classList.toggle("on", cur === k));
  const sum = (list, f) => money(inCur(list.reduce((s, x) => { s[x.c.cur] += f(x); return s; }, { EUR: 0, AUD: 0 }), cur), cur);
  $("ct-month").innerText = sum(running, (x) => x.r.price * EVERY[x.c.every].perMonth);
  $("ct-year").innerText = `${sum(now, (x) => x.r.year)} in den nächsten 12 Monaten`;
  $("ct-count").innerText = `${running.length} ${running.length === 1 ? "aktiver Vertrag" : "aktive Verträge"}${now.length > running.length ? ` · ${now.length - running.length} pausiert` : ""}`;

  // heute fällige Zahlungen (auch die letzte Rate) stehen ganz oben
  const due = [];
  all.forEach(({ c, r }) => {
    if (r.today && !c.end) due.push({ c, d: localDate(), v: r.today });
    if (!r.past && r.next) due.push({ c, d: r.next, v: r.nextC });
  });
  due.sort((a, b) => a.d.localeCompare(b.d));
  $("ct-next").innerHTML = due.slice(0, 5).map((x) => {
    const n = daysUntil(x.d);
    return `<div class="cnext"><span>${esc(x.c.name)}</span><small>${n === 0 ? "heute" : n === 1 ? "morgen" : `in ${n} Tagen`}</small><b>${ctMoney(x.c, x.v)}</b></div>`;
  }).join("") || '<p class="list-empty">Keine Zahlungen geplant</p>';

  now.sort((a, b) => !!activePause(a.c) - !!activePause(b.c) || String(a.r.next).localeCompare(String(b.r.next)));
  $("ct-list").innerHTML = now.map((x) => contractRow(x.c, x.r)).join("") || '<p class="list-empty">Tippe auf +, um deinen ersten Vertrag anzulegen</p>';
  const endOf = (x) => x.c.end || x.r.last;
  past.sort((a, b) => endOf(b).localeCompare(endOf(a)));
  $("ct-pastsum").innerText = "Vergangene Verträge" + (past.length ? ` (${past.length})` : "");
  $("ct-past").innerHTML = past.map((x) => contractRow(x.c, x.r)).join("") || '<p class="list-empty">Noch keine vergangenen Verträge</p>';
}

// ---------- Vertrag ansehen, pausieren, löschen ----------
function openContractInfo(id) {
  const c = getContracts().find((c) => c.id === id);
  if (!c) return;
  contractId = id;
  const r = contractInfo(c), p = activePause(c), nextPrice = c.prices.find((x) => x.from > localDate());
  const rows = [["Preis", `${ctMoney(c, r.price)} ${EVERY[c.every].t}`]];
  if (nextPrice && !r.past) rows.push([`Preis ab ${fmtDate(nextPrice.from)}`, ctMoney(c, nextPrice.c)]);
  rows.push(["Erste Zahlung", fmtDate(c.first)]);
  rows.push(["Bisher bezahlt", `${ctMoney(c, r.paid)} (${r.count} ${r.count === 1 ? "Zahlung" : "Zahlungen"})`]);
  if (c.total) rows.push(["Gesamtbetrag", ctMoney(c, c.total)]);
  if (c.total && !r.past) rows.push(["Noch offen", `${ctMoney(c, c.total - r.paid)} (${r.left} ${r.left === 1 ? "Rate" : "Raten"})`]);
  if (p && !r.past) rows.push(["Pausiert bis", fmtDate(p.until)]);
  if (!r.past && r.next) rows.push(["Nächste Zahlung", `${fmtDate(r.next)} · ${ctMoney(c, r.nextC)}`]);
  if (c.notice && !r.past) rows.push(["Kündbar bis", fmtDate(c.notice)]);
  if (!r.past) rows.push(["Konto", esc(accName(c.acc)) || "Kein Konto"], ["Als Ausgabe eintragen", c.asEx ? "Ja" : "Nein"]);
  if (r.done) rows.push(["Abbezahlt am", fmtDate(r.last)]);
  if (c.end) rows.push(["Gelöscht am", fmtDate(c.end)]);
  $("cd-title").innerText = c.name;
  $("cd-info").innerHTML = rows.map((x) => `<div class="pct-line"><span>${x[0]}</span><span>${x[1]}</span></div>`).join("");
  const btn = (cl, fn, t) => `<button class="${cl}" onclick="${fn}()">${t}</button>`;
  $("cd-btns").innerHTML = r.past
    ? (c.end && !r.done ? btn("xbtn", "restoreContract", "Wieder aktivieren") : "") + btn("soft", "editContract", "Bearbeiten") + btn("fdel", "eraseContract", "Endgültig löschen")
    : btn("xbtn", "editContract", "Bearbeiten") + (p ? btn("soft", "endPause", "Pause beenden") : btn("soft", "openPause", "Pausieren")) + btn("fdel", "deleteContract", "Löschen");
  $("cd-modal").style.display = "flex";
}
function editContract() { closeM("cd-modal"); openContract(contractId); }
// Ändert den offenen Vertrag, speichert und zeigt die Seite neu
function changeContract(fn) {
  const a = getContracts(), c = a.find((c) => c.id === contractId);
  if (!c) return;
  fn(c);
  if (!saveContracts(a)) return;
  closeM("cd-modal"); closeM("cp-modal");
  renderContracts();
}
function deleteContract() {
  const c = getContracts().find((c) => c.id === contractId);
  if (!c || !confirm(`„${c.name}“ wirklich löschen? Du findest ihn danach unter „Vergangene Verträge“.`)) return;
  changeContract((c) => { c.end = localDate(); });
}
// Die Zeit zwischen Löschen und Aktivieren zählt als Pause, damit nichts nachberechnet wird
function restoreContract() {
  changeContract((c) => {
    const until = addDays(localDate(), -1);
    if (until > c.end) c.pauses.push({ from: c.end, until });
    delete c.end;
  });
}
function eraseContract() {
  const a = getContracts(), c = a.find((c) => c.id === contractId);
  if (!c || !confirm(`„${c.name}“ endgültig löschen? Der Vertrag verschwindet dann ganz aus der App.`)) return;
  saveContracts(a.filter((x) => x !== c));
  closeM("cd-modal");
  renderContracts();
}
function openPause() {
  const c = getContracts().find((c) => c.id === contractId);
  if (!c) return;
  closeM("cd-modal");
  $("cp-title").innerText = `${c.name} pausieren`;
  $("cp-n").value = ""; $("cp-unit").value = "m";
  pauseHint();
  $("cp-modal").style.display = "flex";
  $("cp-n").focus();
}
function newPause() {
  const s = $("cp-n").value.trim(), n = /^\d+$/.test(s) ? Number(s) : 0, u = $("cp-unit").value, from = localDate();
  if (!n) return null;
  return { from, until: u === "m" ? plusMonths(from, n) : addDays(from, n * (u === "w" ? 7 : 1)) };
}
function pauseHint() {
  const c = getContracts().find((c) => c.id === contractId), p = newPause();
  const r = c && p ? contractInfo({ ...c, pauses: [...c.pauses, p] }) : null;
  $("cp-hint").className = "shint ok";
  $("cp-hint").innerText = r ? `Pausiert bis ${fmtDate(p.until)}${r.next ? ` · nächste Zahlung ${fmtDate(r.next)}` : ""}` : "";
}
function savePause() {
  const p = newPause();
  if (!p) { $("cp-hint").className = "shint"; $("cp-hint").innerText = "Bitte eine Zahl eingeben, z. B. 3"; return; }
  changeContract((c) => { c.pauses.push(p); });
}
function endPause() {
  changeContract((c) => {
    const p = activePause(c);
    if (!p) return;
    p.until = addDays(localDate(), -1);
    c.pauses = c.pauses.filter((x) => x.until > x.from);
  });
}

// ---------- Vertrag anlegen / bearbeiten ----------
function setContractImg(inp) {
  readImg(inp, 128, "image/png", (d) => { contractImg = d; $("ct-img").style.backgroundImage = `url('${d}')`; });
}
function openContract(id) {
  const c = getContracts().find((c) => c.id === id);
  contractId = c ? id : null;
  const euro = (v) => (v / 100).toFixed(2).replace(".", ",");
  $("ct-title").innerText = c ? "Vertrag bearbeiten" : "Neuer Vertrag";
  $("ct-name").value = c ? c.name : "";
  $("ct-cur").value = c ? c.cur : contractCur();
  $("ct-amt").value = c ? euro(c.prices[c.prices.length - 1].c) : "";
  $("ct-every").value = c ? c.every : "m";
  $("ct-first").value = c ? c.first : localDate();
  $("ct-total").value = c && c.total ? euro(c.total) : "";
  $("ct-notice").value = c ? c.notice : "";
  $("ct-color").value = c ? c.color : "#9d2442";
  $("ct-all").checked = false;
  $("ct-acc").innerHTML = accOptions(c ? c.acc : localStorage.getItem("ct_acc") || "");
  $("ct-asex").checked = c ? !!c.asEx : true;
  $("ct-asex").dataset.touched = c ? "1" : "";
  const planned = c ? c.prices[c.prices.length - 1].from : "";
  $("ct-from").value = planned > localDate() ? planned : (c && contractInfo(c).next) || localDate();
  contractImg = c ? c.img : "";
  $("ct-img").style.backgroundImage = contractImg ? `url('${contractImg}')` : "none";
  contractPriceRow();
  $("ct-modal").style.display = "flex";
}
function centsOf(id) { const n = parseNum($(id).value); return isNaN(n) ? 0 : cents(Math.abs(n)); }
// Preis geändert und schon etwas bezahlt? Dann fragen, ab wann der neue Preis gilt
function priceChanged() {
  const c = getContracts().find((c) => c.id === contractId), v = centsOf("ct-amt");
  return !!c && v > 0 && v !== c.prices[c.prices.length - 1].c && contractInfo(c).count > 0;
}
function contractPriceRow() {
  $("ct-pricerow").style.display = priceChanged() ? "block" : "none";
  $("ct-fromrow").style.display = $("ct-all").checked ? "none" : "block";
}
function saveContract() {
  const name = $("ct-name").value.trim(), v = centsOf("ct-amt"), total = centsOf("ct-total"), first = $("ct-first").value;
  if (!name) { alert("Bitte einen Namen eingeben"); return; }
  if (!v) { alert("Bitte einen gültigen Betrag eingeben"); return; }
  if (!first || first < "2000-01-01" || first > "2100-01-01") { alert("Bitte das Datum der ersten Zahlung eingeben"); return; }
  if (total / v > 1000) { alert("Der Gesamtbetrag ergibt mehr als 1000 Raten. Bitte prüfe die Beträge."); return; }
  const a = getContracts(), c = a.find((c) => c.id === contractId);
  const data = { name, color: $("ct-color").value, img: contractImg, cur: $("ct-cur").value, every: $("ct-every").value, first, total, notice: $("ct-notice").value, acc: $("ct-acc").value, asEx: $("ct-asex").checked };
  localStorage.setItem("ct_acc", data.acc);
  // neue Verträge: ab heute eintragen, frühere Zahlungen nicht nachholen
  if (!c) a.push({ id: "v" + Date.now() + "_" + a.length, ...data, prices: [{ from: first, c: v }], pauses: [], bookFrom: localDate() });
  else {
    if (priceChanged() && !$("ct-all").checked) {
      const from = $("ct-from").value;
      if (!from) { alert("Bitte eingeben, ab wann der neue Preis gilt"); return; }
      c.prices = [...c.prices.filter((p) => p.from < from), { from, c: v }];
    } else if (v !== c.prices[c.prices.length - 1].c) c.prices = [{ from: first, c: v }];
    Object.assign(c, data);
  }
  if (!saveContracts(a)) return;
  bookContracts();
  closeM("ct-modal");
  renderContracts();
}
// Raten gehören oft zu einem Kauf, der schon als Ausgabe eingetragen ist. Deshalb dort zuerst aus.
function contractTotalHint() {
  if (!$("ct-asex").dataset.touched) $("ct-asex").checked = !centsOf("ct-total");
}

// --- 18. ECHO (schickt eine Zusammenfassung an die Planner-Tabelle) ---
// Speicher nur auf diesem Gerät, nie im Backup: "echo_url", "echo_key", "echo_sent", "echo_last", "echo_error"
// Kontonummern, Karten, Bilder und der Schlüssel landen nie in der Tabelle.
const ECHO_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const ECHO_WEEKS = 12; // so viele Wochen Ausgaben gehen mit
let echoTimer = null, echoBusy = false;
// Lange Ziffernfolgen in selbst getippten Namen (z. B. eine Kontonummer) werden unkenntlich gemacht
function echoText(s) { return String(s || "").replace(/\d(?:[ -]?\d){5,}/g, "•••"); }
function echoTabs() {
  const today = localDate(), mon = mondayOf(), w = weekStatus(), week = weekEx(mon), lim = getLimits(), cards = getCards();
  const sav = round2(savList().reduce((s, c) => s + cardEur(c), 0));
  const day = {
    "Date": today,
    "Total €": totalEur(),
    "Savings €": sav,
    "Buffer €": bufferEur(),
    "Buffer target €": bufferTarget(),
    "Weekly limits €": w.limit,
    "Left this week €": w.limit ? w.left : "",
    "Limits": Object.entries(lim).map(([k, v]) => `${k} ${fmt(v)}`).join("; "),
    "Accounts": cards.map((c) => `${echoText(c.name) || "Konto"} ${isAud(c) ? fmtAud(parseNum(c.aud) || 0) : fmt(parseNum(c.bal) || 0)}${c.sav === false ? "" : " (savings)"}`).join("; "),
    "Goals": goals.map((g) => `${echoText(g.name)} ${fmt(g.saved || 0)}${g.target ? " of " + fmt(g.target) : ""}${g.pct ? `, share ${pctStr(g.pct)}%` : ""}`).join("; "),
    "Savings not in goals €": round2(sav - goals.reduce((s, g) => s + (g.saved || 0), 0)),
    "Due next 14 days": dueSoon(14).map((x) => `${x.d} ${echoText(x.c.name)} ${ctMoney(x.c, x.amt)}${accName(x.c.acc) ? " from " + echoText(accName(x.c.acc)) : ""}`).join("; "),
    "Cancel by": getContracts().filter((c) => c.notice && !contractInfo(c).past && c.notice >= today).map((c) => `${c.notice} ${echoText(c.name)}`).join("; "),
    "Open splits": pairDebts().filter((d) => d.from === "me" || d.to === "me").map((d) => {
      const v = debtIn(plus(plus(d.v, d.hidden), d.carry), "EUR") * (d.from === "me" ? -1 : 1), other = echoText(nameOf(d.from === "me" ? d.to : d.from));
      return Math.abs(v) < 0.005 ? "" : v < 0 ? `Silas owes ${other} ${fmt(-v)}` : `${other} owes Silas ${fmt(v)}`;
    }).filter(Boolean).join("; "),
    "Shifts this week": echoShifts(mon),
    "Shifts next week": echoShifts(addDays(mon, 7)),
    "A$ per €": getRate(),
    "One-off this week €": round2(week.filter((e) => e.once).reduce((s, e) => s + e.eur, 0)),
  };
  CATS.forEach((c) => (day[`Week: ${c.n} €`] = spentIn(week, c.n)));
  const spend = getEx().filter((e) => e.date >= addDays(mon, -7 * ECHO_WEEKS)).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .map((e) => [e.date, echoText(e.name), e.cat, e.eur, e.amt, e.cur, echoText(accName(e.acc)), e.split ? "own share of a split" : e.con ? "subscription" : e.once ? "one-off" : ""]);
  return {
    "Cells": { head: Object.keys(day), rows: [Object.values(day)] },
    "Cells spending": { head: ["Date", "Name", "Category", "€", "Amount", "Currency", "Account", "Kind"], rows: spend },
  };
}
function echoShifts(mon) {
  const l = shiftsIn(mon, addDays(mon, 6));
  return l.length ? `${l.length} shifts, ${hoursStr(sumMins(l))}, ${money(sumPay(l, "AUD"), "AUD")} before tax` : "";
}
function hashOf(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return s.length + "-" + h; }
async function sendEcho(force) {
  const url = localStorage.getItem("echo_url"), key = localStorage.getItem("echo_key");
  if (!url || !key || echoBusy) return;
  const tabs = echoTabs(), hash = hashOf(JSON.stringify(tabs));
  if (!force && hash === localStorage.getItem("echo_last") && !localStorage.getItem("echo_error")) return;
  const now = new Date(), sent = `${localDate(now)} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const body = JSON.stringify({ key, sent, tabs }), stop = new AbortController(), timer = setTimeout(() => stop.abort(), 25000);
  echoBusy = true; renderEcho();
  try {
    // text/plain: Google Apps Script beantwortet keine CORS-Voranfragen
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, signal: stop.signal, keepalive: body.length < 20000 });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error === "key" ? "Der Schlüssel stimmt nicht" : "Die Tabelle hat die Daten nicht angenommen");
    localStorage.setItem("echo_last", hash);
    localStorage.setItem("echo_sent", sent);
    localStorage.removeItem("echo_error");
  } catch (e) {
    localStorage.setItem("echo_error", /Schlüssel|Tabelle/.test(e.message) ? e.message : "Keine Verbindung, nächster Versuch beim Öffnen");
  }
  clearTimeout(timer);
  echoBusy = false; renderEcho();
}
// Nach jeder Eingabe kurz warten, dann senden, falls sich etwas geändert hat
function queueEcho() { clearTimeout(echoTimer); echoTimer = setTimeout(sendEcho, 4000); }
["click", "change", "focusout"].forEach((t) => document.addEventListener(t, queueEcho));
window.addEventListener("online", queueEcho);
document.addEventListener("visibilitychange", () => { if (document.hidden) { clearTimeout(echoTimer); sendEcho(); } else queueEcho(); });
function renderEcho() {
  const on = !!localStorage.getItem("echo_url"), sent = localStorage.getItem("echo_sent"), err = localStorage.getItem("echo_error");
  $("echo-off").style.display = on ? "none" : "block";
  $("echo-on").style.display = $("echo-cut").style.display = on ? "block" : "none";
  const [d, t] = (sent || "").split(" ");
  $("echo-info").innerText = !on ? "Nicht verbunden" : echoBusy ? "Sendet …" : sent ? `Zuletzt gesendet: ${d === localDate() ? "heute" : fmtDate(d)}, ${clock(Number(t.slice(0, 2)) * 60 + Number(t.slice(3)))}` : "Noch nichts gesendet";
  $("echo-err").innerText = on && !echoBusy && err ? err : "";
}
function connectEcho() {
  const url = $("echo-url").value.trim(), key = $("echo-key").value.trim();
  if (!ECHO_URL.test(url)) { alert("Die Adresse muss mit https://script.google.com/macros/s/ beginnen und mit /exec enden"); return; }
  if (key.length < 20) { alert("Bitte den ganzen Schlüssel einfügen"); return; }
  localStorage.setItem("echo_url", url); localStorage.setItem("echo_key", key);
  $("echo-url").value = ""; $("echo-key").value = "";
  sendEcho(true);
}
function disconnectEcho() {
  if (!confirm("Verbindung zu Echo trennen? Die Tabelle bleibt, wie sie ist.")) return;
  Object.keys(localStorage).filter((k) => k.startsWith("echo_")).forEach((k) => localStorage.removeItem(k));
  renderEcho();
}
// Zeigt genau das, was gesendet wird
function previewEcho() {
  const t = echoTabs(), day = t["Cells"];
  $("ep-rows").innerHTML = day.head.map((h, i) => `<div class="pct-line"><span>${esc(h)}</span><span>${esc(day.rows[0][i] === "" ? "–" : day.rows[0][i])}</span></div>`).join("")
    + `<p class="lnone">Dazu ${t["Cells spending"].rows.length} einzelne Ausgaben der letzten ${ECHO_WEEKS} Wochen mit Name, Kategorie, Betrag und Konto.</p>`;
  $("ep-modal").style.display = "flex";
}

// --- START (ganz am Ende, damit alle Konstanten von oben bereit sind) ---
migrateShares();
renderBackupInfo();
bookContracts();
showView("dashboard-view");
queueEcho();
