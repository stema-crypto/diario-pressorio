const path = require("path");
const fs = require("fs");
const jpeg = require("jpeg-js");
const { PNG } = require("pngjs");
const DP = require("./dp-core.js");

DP.loadNet(JSON.parse(fs.readFileSync(__dirname + "/weights.json")));
const file = path.join(__dirname, "..", "test", "foglio-prova.jpg");
if (process.argv[2]) DP.setPersonal(JSON.parse(fs.readFileSync(process.argv[2])));
const FROM = +(process.argv[3] || 1);
const im = jpeg.decode(fs.readFileSync(file), { useTArray: true, maxMemoryUsageInMB: 2048 });

const GT = [
  ["1/11", "7:45", 120, 80, 87, "prima", "colazione"],
  ["1/11", "19:50", 110, 62, 56, "prima", "cena"],
  ["2/11", "7:30", 110, 92, 65, "prima", "colazione"],
  ["2/11", "12:30", 136, 68, 72, "dopo", "pranzo"],
  ["2/11", "20:20", 124, 83, 95, "prima", "cena"],
  ["3/11", "6:40", 100, 62, 86, "prima", "colazione"],
  ["3/11", "12:50", 102, 67, 88, "dopo", "pranzo"],
  ["4/11", "7:30", 107, 73, 92, "dopo", "colazione"],
  ["5/11", "9:30", 122, 58, 73, "dopo", "colazione"],
  ["5/11", "18:50", 133, 91, 68, "prima", "cena"],
  ["6/11", "7:20", 119, 88, 86, "prima", "colazione"],
  ["6/11", "11:40", 108, 76, 92, "prima", "pranzo"],
  ["6/11", "19:30", 96, 83, 76, "prima", "cena"],
  ["7/11", "7:25", 109, 78, 86, "prima", "colazione"],
  ["7/11", "19:30", 119, 85, 83, "prima", "cena"],
  ["8/11", "6:40", 129, 86, 72, "prima", "colazione"],
  ["8/11", "13:00", 103, 92, 76, "dopo", "pranzo"],
  ["9/11", "7:20", 98, 94, 65, "dopo", "colazione"],
  ["9/11", "12:30", 116, 98, 92, "dopo", "pranzo"],
  ["9/11", "18:30", 119, 63, 83, "prima", "cena"],
  ["10/11", "8:20", 115, 77, 78, "dopo", "colazione"],
];

const t0 = Date.now();
const res = DP.readSheet(im.data, im.width, im.height);
console.log("tempo", Date.now() - t0, "ms");
if (res.error) { console.log(res.error); process.exit(1); }

const keys = ["date", "ora", "sys", "dia", "freq", "timing", "meal"];
let ok = 0, tot = 0, flagged = 0, wrongUnflagged = 0;
for (const row of res.rows) {
  if (row.row < FROM) continue;
  const gt = GT[row.row - 1];
  const out = keys.map((k, i) => {
    const f = row[k], v = f.value, good = String(v) === String(gt[i]);
    tot++; if (good) ok++;
    const low = f.conf < 0.5; if (low) flagged++; if (!good && !low) wrongUnflagged++;
    return `${good ? " " : "✗"}${String(v).padEnd(9)}${low ? "?" : " "}`;
  });
  console.log(String(row.row).padStart(2), out.join(" "), " raw:", row.sys.raw || "", row.dia.raw || "", row.freq.raw || "");
}
console.log(`righe ${res.rows.length}/21  corretti ${ok}/${tot}  segnalati ${flagged}  sbagliati non segnalati ${wrongUnflagged}`);

// debug: immagine raddrizzata
const png = new PNG({ width: res.CW, height: res.CH });
for (let i = 0; i < res.warped.length; i++) { const v = Math.round(res.warped[i] * 255); png.data[4 * i] = png.data[4 * i + 1] = png.data[4 * i + 2] = v; png.data[4 * i + 3] = 255; }
fs.writeFileSync(__dirname + "/debug_warp.png", PNG.sync.write(png));
