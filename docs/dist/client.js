// src/kernel/clock.ts
var EPOCH_MS = Date.UTC(1469, 2, 22);
var MS_PER_DAY = 864e5;
function dayToDate(day2) {
  const d = new Date(EPOCH_MS + day2 * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}
function northSeaSeasonOpen(month, day2) {
  const md = month * 100 + day2;
  return md >= 503 && md <= 914;
}

// src/client/main.ts
var canvas = document.getElementById("scene");
var stage = document.getElementById("stage");
var dateEl = document.getElementById("date");
var seasonEl = document.getElementById("season");
var logEl = document.getElementById("log");
var letterDate = document.getElementById("letter-date");
var ctx = canvas.getContext("2d");
if (!ctx) throw new Error("\u62FF\u4E0D\u5230\u753B\u5E03");
var scene = new Image();
scene.src = "assets/scene-bruges-640.png";
scene.onload = () => {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scene, 0, 0);
};
function fit() {
  const de = document.documentElement;
  const availW = de.clientWidth - 38;
  const availH = Math.max(240, de.clientHeight - 220);
  const raw = Math.min(availW / 640, availH / 360);
  const scale = raw >= 1 ? Math.floor(raw) : Math.max(raw, 0.4);
  canvas.style.width = 640 * scale + "px";
  canvas.style.height = 360 * scale + "px";
}
window.addEventListener("resize", fit);
new ResizeObserver(fit).observe(document.documentElement);
fit();
var day = 3;
function renderDate() {
  const d = dayToDate(day);
  dateEl.textContent = `${d.year} \u5E74 ${d.month} \u6708 ${d.day} \u65E5`;
  letterDate.textContent = `${d.year} \u5E74 ${d.month} \u6708 ${d.day} \u65E5\uFF0C\u4E8E\u5E03\u9C81\u65E5`;
  const open = northSeaSeasonOpen(d.month, d.day);
  seasonEl.textContent = open ? "\u822A\u884C\u5B63\xB7\u5F00" : "\u5C01\u822A";
  seasonEl.className = "num " + (open ? "season-open" : "season-closed");
}
renderDate();
function log(text) {
  for (const child of Array.from(logEl.children)) child.className = "old";
  const line = document.createElement("div");
  line.textContent = text;
  logEl.appendChild(line);
  while (logEl.children.length > 3) logEl.removeChild(logEl.firstChild);
}
document.getElementById("btn-market")?.addEventListener("click", () => log("\u5E02\u573A\u5F00\u95E8\uFF0C\u884C\u60C5\u4EE5\u672C\u6E2F\u4EF7\u76EE\u4E3A\u51C6\u3002"));
document.getElementById("btn-book")?.addEventListener("click", () => log("\u8D26\u7C3F\u672A\u5F00\uFF1A\u5F85\u5782\u76F4\u5207\u7247\u3002"));
document.getElementById("btn-sail")?.addEventListener("click", () => {
  const d = dayToDate(day);
  if (northSeaSeasonOpen(d.month, d.day)) log("\u51FA\u6E2F\uFF1A\u4F26\u6566\u7EBF\uFF0C\u987A\u98CE\u3002");
  else log("\u5C01\u822A\u671F\u51FA\u6E2F\uFF1A\u8FD9\u662F\u7B2C\u4E00\u6B21\u4E8F\u635F\u6559\u5B66\u70B9\u7684\u539F\u578B\u3002");
});
document.getElementById("btn-rest")?.addEventListener("click", () => {
  day += 1;
  renderDate();
  const d = dayToDate(day);
  log(`\u4F11\u606F\u4E00\u65E5\uFF0C\u9192\u6765\u662F ${d.year} \u5E74 ${d.month} \u6708 ${d.day} \u65E5\u3002`);
});
log("1469-03-25 \u5F00\u822A\u7B2C\u4E09\u5929\u3002\u5E03\u9C81\u65E5\uFF0C\u6C34\u8857\u5341\u56DB\u53F7\u3002");
