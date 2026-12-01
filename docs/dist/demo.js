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

// src/kernel/rng.ts
function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = h << 13 | h >>> 19;
  }
  return () => {
    h = Math.imul(h ^ h >>> 16, 2246822507);
    h = Math.imul(h ^ h >>> 13, 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}
function mulberry32(seed) {
  let s = seed >>> 0;
  const step = () => {
    s = s + 1831565813 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return (t ^ t >>> 14) >>> 0;
  };
  return {
    next: () => step() / 4294967296,
    int: () => step(),
    getState: () => s,
    setState: (v) => {
      s = v >>> 0;
    }
  };
}
function makeChannelRng(seed, channel) {
  return mulberry32(xmur3(seed + "::" + channel)());
}

// src/client/demo.ts
var canvas = document.getElementById("scene");
var ctx = canvas.getContext("2d");
var clockEl = document.getElementById("clock");
var seasonEl = document.getElementById("season");
var fpsEl = document.getElementById("fps");
var params = new URLSearchParams(location.search);
var W = 640;
var H = 360;
var SEA_TOP = 286;
var C = {
  skyDay: "#47adfc",
  skyDayHi: "#70c7fc",
  seaDeep: "#045d96",
  seaGlint: "#cae9fc",
  ink: "#170d0a",
  wood: "#763e25",
  woodDark: "#4b2717",
  woodDark2: "#30180f",
  wood2: "#653019",
  parchment: "#faf8f4",
  gold: "#fde1ab",
  tan: "#f9c28e",
  stone: "#acb5c0",
  olive: "#a8a84c"
};
var day = 3;
var hour = Number(params.get("hour") ?? 8);
var raining = params.get("rain") === "1";
var fast = false;
var weather = makeChannelRng("1469-bruges", "weather");
var crowdRng = makeChannelRng("1469-bruges", "market");
var walkers = Array.from({ length: 30 }, () => {
  const pick = [C.wood, C.woodDark2, C.stone, C.olive, C.tan];
  return {
    x: crowdRng.next() * (W - 40) + 20,
    speed: 8 + crowdRng.next() * 14,
    hue: pick[Math.floor(crowdRng.next() * pick.length)],
    bob: crowdRng.next() * Math.PI * 2
  };
});
var drops = Array.from({ length: 10 }, () => ({ x: weather.next() * W, y: weather.next() * H }));
var flashFrames = 0;
var nextFlashSec = 2 + weather.next() * 3;
var last = performance.now();
var fpsAcc = 0;
var fpsN = 0;
var fpsShown = 0;
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function mix(a, b, t) {
  return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
}
function hex(h) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
function skyColors(h) {
  const dayT = hex(C.skyDay), dayHi = hex(C.skyDayHi), night = hex("#10182e"), dawn = hex(C.tan);
  if (h >= 7 && h < 17) return { top: C.skyDay, bottom: C.skyDayHi };
  if (h >= 5 && h < 7) {
    const t = (h - 5) / 2;
    return { top: mix(night, dawn, t), bottom: mix(dawn, dayHi, t) };
  }
  if (h >= 17 && h < 19.5) {
    const t = (h - 17) / 2.5;
    return { top: mix(dayT, dawn, t), bottom: mix(dayHi, night, t) };
  }
  if (h >= 19.5 && h < 22) {
    const t = (h - 19.5) / 2.5;
    return { top: mix(dawn, night, t), bottom: mix(night, night, t) };
  }
  return { top: "#10182e", bottom: "#10182e" };
}
function drawSea(time, sunX, isNight) {
  ctx.fillStyle = C.seaDeep;
  ctx.fillRect(0, SEA_TOP, W, H - SEA_TOP);
  for (let i = 0; i < 6; i++) {
    const y = SEA_TOP + 8 + i * 12;
    const off = Math.sin(time * 1e-3 + i * 1.7) * 14 + i * 9;
    ctx.fillStyle = i % 2 === 0 ? C.skyDay : C.skyDayHi;
    for (let x = -40; x < W; x += 90) {
      ctx.fillRect(((x + off) % (W + 60) + W + 60) % (W + 60), y, 34 + i * 6, 2 + (i > 3 ? 1 : 0));
    }
  }
  if (sunX > 0) {
    ctx.fillStyle = isNight ? C.parchment : C.gold;
    for (let y = SEA_TOP + 4; y < H - 4; y += 6) {
      const wob = Math.sin(time * 3e-3 + y * 0.4) * 6;
      ctx.fillRect(sunX + wob, y, 3, 2);
    }
  }
}
function drawSkyline(isNight, time) {
  ctx.fillStyle = C.woodDark2;
  ctx.fillRect(0, 236, W, 50);
  ctx.fillRect(470, 150, 16, 136);
  ctx.fillStyle = C.wood2;
  ctx.beginPath();
  ctx.moveTo(466, 150);
  ctx.lineTo(478, 132);
  ctx.lineTo(490, 150);
  ctx.fill();
  const gable = (x, w, h, body) => {
    ctx.fillStyle = body;
    ctx.fillRect(x, 286 - h, w, h);
    ctx.fillStyle = C.woodDark;
    ctx.beginPath();
    ctx.moveTo(x - 3, 286 - h);
    ctx.lineTo(x + w / 2, 286 - h - 18);
    ctx.lineTo(x + w + 3, 286 - h);
    ctx.fill();
  };
  gable(24, 90, 44, C.wood);
  gable(128, 74, 58, C.woodDark);
  gable(214, 96, 38, C.wood2);
  ctx.fillStyle = C.woodDark2;
  ctx.fillRect(0, 286, W, 22);
  ctx.fillStyle = C.wood;
  for (let x = 8; x < W; x += 26) ctx.fillRect(x, 288, 18, 3);
  if (isNight) {
    ctx.fillStyle = C.gold;
    for (const [x, y] of [[44, 256], [60, 256], [150, 244], [166, 244], [238, 262], [254, 262], [474, 200]]) {
      ctx.fillRect(x, y, 3, 4);
    }
  }
  ctx.fillStyle = C.woodDark;
  ctx.fillRect(330, 262, 120, 22);
  ctx.fillRect(352, 250, 76, 12);
  ctx.fillRect(386, 196, 3, 66);
  ctx.fillStyle = C.parchment;
  ctx.fillRect(392, 202, 26, 34);
  ctx.fillStyle = C.wood2;
  ctx.fillRect(330, 282, 120, 2);
  if (isNight) {
    ctx.fillStyle = C.gold;
    ctx.fillRect(386, 200, 2, 2);
  }
}
function drawWalkers(time) {
  for (const wk of walkers) {
    const bob = Math.sin(time * 0.012 + wk.bob) > 0 ? 0 : 1;
    const y = 306 + bob;
    ctx.fillStyle = C.ink;
    ctx.fillRect(wk.x - 3, y - 10, 8, 11);
    ctx.fillStyle = wk.hue;
    ctx.fillRect(wk.x - 2, y - 9, 6, 9);
    ctx.fillStyle = C.tan;
    ctx.fillRect(wk.x - 2, y - 13, 6, 5);
    ctx.fillStyle = C.ink;
    ctx.fillRect(wk.x - 2, y - 13, 6, 2);
  }
}
function updateWalkers(dt) {
  for (const wk of walkers) {
    wk.x += wk.speed * dt * (Math.sin(wk.bob) > 0 ? 1 : -1);
    if (wk.x < 16) wk.x = 16;
    if (wk.x > W - 16) wk.x = W - 16;
  }
}
function updateRain(dtSec, now) {
  if (!raining) {
    flashFrames = 0;
    return;
  }
  for (const d of drops) {
    d.y += 300 * dtSec;
    d.x += 150 * dtSec;
    if (d.y > H) {
      d.y = -14;
      d.x = weather.next() * (W + 60) - 30;
    }
    if (d.x > W + 20) d.x -= W + 40;
  }
  nextFlashSec -= dtSec;
  if (nextFlashSec <= 0 && flashFrames === 0) {
    flashFrames = 7;
    nextFlashSec = 1.2 + weather.next() * 2.5;
  }
  if (flashFrames > 0) flashFrames--;
  void now;
}
function drawRain() {
  if (!raining) return;
  ctx.fillStyle = "rgba(202,233,252,0.62)";
  for (const d of drops) ctx.fillRect(d.x, d.y, 1, 14);
}
function frame(now) {
  const dtMs = Math.min(50, now - last);
  last = now;
  const dtSec = dtMs / 1e3;
  const hourStep = fast ? 1.2 : 0.1;
  hour += dtMs / 1e3 * hourStep;
  while (hour >= 24) {
    hour -= 24;
    day += 1;
  }
  updateWalkers(dtSec);
  updateRain(dtSec, now);
  const isNight = hour < 5.5 || hour >= 19.5;
  const sunT = (hour - 6) / 13;
  const sunX = Math.round(sunT * W);
  const sunY = 60 + Math.sin(Math.max(0, Math.min(1, sunT)) * Math.PI) * 60;
  const sky = skyColors(hour);
  ctx.fillStyle = sky.top;
  ctx.fillRect(0, 0, W, SEA_TOP);
  if (hour >= 6 && hour < 19) {
    ctx.fillStyle = C.gold;
    ctx.fillRect(sunX - 6, Math.round(sunY) - 6, 12, 12);
    ctx.fillStyle = C.tan;
    ctx.fillRect(sunX - 6, Math.round(sunY) - 6, 12, 3);
  } else {
    const mx = (hour + 24 - 20) % 12 / 12 * W;
    ctx.fillStyle = C.parchment;
    ctx.fillRect(Math.round(mx), 46, 9, 9);
    ctx.fillStyle = sky.top;
    ctx.fillRect(Math.round(mx) + 4, 44, 9, 9);
    ctx.fillStyle = "rgba(250,248,244,0.8)";
    for (let i = 0; i < 24; i++) {
      const sx = (i * 97 + 31) % W, sy = (i * 53 + 11) % 180;
      if ((i + Math.floor(now / 700)) % 3 !== 0) ctx.fillRect(sx, sy, 1, 1);
    }
  }
  drawSea(now, hour >= 6 && hour < 19 ? sunX : Math.round((hour + 24 - 20) % 12 / 12 * W), isNight);
  drawSkyline(isNight, now);
  drawWalkers(now);
  drawRain();
  if (hour >= 19.5 || hour < 5.5) {
    ctx.fillStyle = "rgba(8,14,34,0.42)";
    ctx.fillRect(0, 0, W, H);
  } else if (hour >= 17 && hour < 19.5) {
    ctx.fillStyle = `rgba(150,60,20,${0.28 * (1 - Math.abs(18.25 - hour) / 1.75)})`;
    ctx.fillRect(0, 0, W, H);
  } else if (hour >= 5.5 && hour < 7) {
    ctx.fillStyle = `rgba(255,190,90,${0.16 * (1 - Math.abs(6.25 - hour) / 0.75)})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (flashFrames > 0) {
    ctx.fillStyle = flashFrames % 2 === 0 ? "rgba(250,248,244,0.34)" : "rgba(250,248,244,0.18)";
    ctx.fillRect(0, 0, W, H);
  }
  const d = dayToDate(day);
  const hh = String(Math.floor(hour)).padStart(2, "0");
  const mm = String(Math.floor(hour % 1 * 60)).padStart(2, "0");
  clockEl.textContent = `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")} ${hh}:${mm}`;
  seasonEl.textContent = northSeaSeasonOpen(d.month, d.day) ? "\u5317\u6D77\u897F\u7EBF\uFF1A\u822A\u884C\u5B63" : "\u5317\u6D77\u897F\u7EBF\uFF1A\u5C01\u822A";
  fpsAcc += dtSec;
  fpsN++;
  if (fpsAcc >= 0.5) {
    fpsShown = Math.round(fpsN / fpsAcc);
    fpsAcc = 0;
    fpsN = 0;
  }
  fpsEl.textContent = `\u5E27\u7387 ${fpsShown}\u3000\u4EBA\u7FA4 30\u3000\u96E8\u4E1D ${raining ? drops.length : 0}`;
  requestAnimationFrame(frame);
}
document.getElementById("btn-rain")?.addEventListener("click", () => {
  raining = !raining;
});
document.getElementById("btn-speed")?.addEventListener("click", () => {
  fast = !fast;
});
document.getElementById("btn-hour")?.addEventListener("click", () => {
  hour = 12;
});
document.getElementById("btn-night")?.addEventListener("click", () => {
  hour = 23;
});
requestAnimationFrame(frame);
