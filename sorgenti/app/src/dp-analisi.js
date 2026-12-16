/* Diario pressorio – lettura delle sequenze (nessuna interpretazione clinica).
   Confronta ogni misurazione con i valori abituali della stessa persona nei giorni precedenti,
   raggruppa i valori fuori dal solito in episodi e descrive come si ripetono e si avvicinano. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DPAnalisi = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const H = 3600e3;
  const med = (a) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const t = (x) => new Date(x.date + "T" + x.ora).getTime();
  const fascia = (x) => (x.meal ? x.meal : x.ora < "11:00" ? "colazione" : x.ora < "16:00" ? "pranzo" : "cena");
  const NOMEF = { colazione: "mattina", pranzo: "mezzogiorno", cena: "sera" };
  const gm = (ms) => { const d = new Date(ms); return `${d.getDate()}/${d.getMonth() + 1}`; };
  const hhmm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const durata = (ms) => { const h = Math.round(ms / H); return h < 36 ? `${h} ore` : `${Math.round(h / 24)} giorni`; };

  // opzioni: soglie assolute dell'utente + scostamenti dal solito
  function analizza(misure, imp, o = {}) {
    // scostamenti: quelli impostati dall'utente (imp.dFreq, imp.dSys, imp.diffMin), altrimenti 15/15/25
    const pos = (v, d) => (Number(v) > 0 ? Number(v) : d);
    const O = Object.assign({ giorniBase: 7, minBase: 4, dFreq: pos(imp.dFreq, 15), dSys: pos(imp.dSys, 15), diffMin: pos(imp.diffMin, 25), gapOre: 36 }, o);
    const D = misure.slice().sort((a, b) => t(a) - t(b)).map((x) => Object.assign({}, x, { ts: t(x) }));
    // valori abituali: mediana dei 7 giorni precedenti escludendo le misure già fuori dal solito
    const normali = [];
    for (const x of D) {
      const prev = normali.filter((y) => y.ts < x.ts && y.ts >= x.ts - O.giorniBase * 24 * H);
      const pool = prev.length >= O.minBase ? prev : normali.length >= O.minBase ? normali.slice(-O.minBase * 2) : null;
      x.base = pool ? { freq: med(pool.filter((y) => y.freq).map((y) => y.freq)), sys: med(pool.map((y) => y.sys)), dia: med(pool.map((y) => y.dia)) } : null;
      const f = [];
      if (x.freq && (x.freq >= imp.freqAlta || (x.base && x.base.freq && x.freq >= x.base.freq + O.dFreq))) f.push("battiti");
      if (x.freq && x.freq <= imp.freqBassa) f.push("battitiBassi");
      if (x.sys <= imp.sysBassa || (x.base && x.sys <= x.base.sys - O.dSys)) f.push("massimaBassa");
      if (x.sys >= imp.sysAlta) f.push("massimaAlta");
      if (x.dia >= imp.diaAlta) f.push("minimaAlta");
      if (x.dia <= imp.diaBassa) f.push("minimaBassa");
      if (x.sys - x.dia <= O.diffMin) f.push("differenza");
      if (f.includes("battiti") && f.includes("massimaBassa")) f.push("insieme");
      x.flag = f;
      x.strano = f.some((k) => ["battiti", "battitiBassi", "massimaBassa", "differenza"].includes(k));
      if (!x.strano) normali.push(x);
    }
    // episodi: misurazioni fuori dal solito una dopo l'altra (nessuna misura normale in mezzo, pause brevi)
    const ep = [];
    let cur = null;
    for (const x of D) {
      if (x.strano) {
        if (cur && x.ts - cur.fine <= O.gapOre * H) { cur.misure.push(x); cur.fine = x.ts; }
        else { cur = { inizio: x.ts, fine: x.ts, misure: [x] }; ep.push(cur); }
      } else if (cur) { cur.rientro = cur.rientro || x.ts; cur = null; }
    }
    const ultimo = D[D.length - 1];
    ep.forEach((e) => {
      e.aperto = !e.rientro && e.misure.includes(ultimo);
      e.maxFreq = Math.max(...e.misure.map((x) => x.freq || 0));
      e.minSys = Math.min(...e.misure.map((x) => x.sys));
      e.tipi = [...new Set(e.misure.flatMap((x) => x.flag))];
    });
    // frasi descrittive
    const fr = [];
    const conBase = D.filter((x) => x.base && x.base.freq);
    if (conBase.length) {
      const b = conBase[conBase.length - 1].base;
      fr.push({ k: "base", t: `Valori abituali degli ultimi ${O.giorniBase} giorni (escluse le misure fuori dal solito): battiti intorno a ${Math.round(b.freq)}, pressione intorno a ${Math.round(b.sys)}/${Math.round(b.dia)}.` });
    }
    const epB = ep.filter((e) => e.tipi.includes("battiti"));
    if (epB.length) {
      fr.push({ k: "episodi", t: `${epB.length} ${epB.length === 1 ? "episodio" : "episodi"} di battiti sopra il solito: ${epB.map((e) => `${gm(e.inizio)} (${e.misure.map((x) => x.freq).join(", ")})`).join("; ")}.` });
      if (epB.length >= 3) {
        const gaps = epB.slice(1).map((e, i) => e.inizio - epB[i].inizio);
        const g = gaps.map((x) => Math.round(x / (24 * H) * 10) / 10);
        const calo = gaps.length >= 2 && gaps[gaps.length - 1] < gaps[0] * 0.75;
        fr.push({ k: "ravvicinati", t: `Distanza tra un episodio e il successivo: ${g.map((x) => String(x).replace(".", ",")).join(" → ")} giorni${calo ? ", gli episodi si stanno avvicinando" : ""}.`, alert: calo });
      }
      const durate = epB.map((e) => e.misure.length);
      if (durate.length >= 2 && durate[durate.length - 1] > Math.max(...durate.slice(0, -1))) fr.push({ k: "durata", t: `L'ultimo episodio è il più lungo: ${durate[durate.length - 1]} misurazioni consecutive (prima al massimo ${Math.max(...durate.slice(0, -1))}).`, alert: true });
      const maxPrima = epB.length >= 2 ? Math.max(...epB.slice(0, -1).map((e) => e.maxFreq)) : null;
      const last = epB[epB.length - 1];
      if (maxPrima && last.maxFreq > maxPrima) fr.push({ k: "picco", t: `L'ultimo episodio ha il valore di battiti più alto finora: ${last.maxFreq} (prima al massimo ${maxPrima}).`, alert: true });
    }
    const aperto = ep.find((e) => e.aperto);
    if (aperto) fr.push({ k: "aperto", t: `Le ultime ${aperto.misure.length} misurazioni, in ${durata(aperto.fine - aperto.inizio || H)}, sono tutte fuori dal solito: non c'è ancora stato un rientro.`, alert: true });
    const rientri = epB.filter((e) => e.rientro);
    if (rientri.length) fr.push({ k: "rientri", t: `Gli episodi di battiti alti precedenti sono rientrati dopo ${rientri.map((e) => durata(e.rientro - e.inizio)).join(", ")}.` });
    const ins = D.filter((x) => x.flag.includes("insieme"));
    if (ins.length) fr.push({ k: "insieme", t: `${ins.length === 1 ? "Una misurazione ha" : ins.length + " misurazioni hanno"} battiti sopra il solito insieme alla massima sotto il solito: ${ins.map((x) => `${gm(x.ts)} ${x.ora} (${x.sys}/${x.dia}, ${x.freq})`).join("; ")}.`, alert: true });
    const dif = D.filter((x) => x.flag.includes("differenza"));
    if (dif.length) fr.push({ k: "differenza", t: `Differenza tra massima e minima di ${O.diffMin} o meno: ${dif.map((x) => `${gm(x.ts)} ${x.ora} (${x.sys}/${x.dia}, differenza ${x.sys - x.dia})`).join("; ")}.`, alert: true });
    // ricorrenze per momento della giornata, per tipo di scostamento
    const strane = D.filter((x) => x.strano);
    const tot = {}; D.forEach((x) => (tot[fascia(x)] = (tot[fascia(x)] || 0) + 1));
    for (const [k, nome] of [["battiti", "battiti sopra il solito"], ["massimaBassa", "massima sotto il solito"]]) {
      const v = D.filter((x) => x.flag.includes(k)); if (v.length < 3) continue;
      const c = {}; v.forEach((x) => (c[fascia(x)] = (c[fascia(x)] || 0) + 1));
      const top = Object.entries(c).sort((p, q) => q[1] - p[1])[0];
      fr.push(top[1] / v.length >= 0.6
        ? { k: "momento", t: `${nome[0].toUpperCase() + nome.slice(1)}: ${top[1]} volte su ${v.length} di ${NOMEF[top[0]]} (su ${tot[top[0]]} misurazioni fatte a quell'ora).` }
        : { k: "momento", t: `${nome[0].toUpperCase() + nome.slice(1)}: in vari momenti della giornata (${Object.entries(c).map(([q, n]) => `${NOMEF[q]} ${n}`).join(", ")}).` });
    }
    // frequenza degli episodi: ultimi 7 giorni contro i 7 precedenti
    if (D.length && ultimo.ts - D[0].ts > 10 * 24 * H) {
      const n7 = strane.filter((x) => x.ts > ultimo.ts - 7 * 24 * H).length, p7 = strane.filter((x) => x.ts <= ultimo.ts - 7 * 24 * H && x.ts > ultimo.ts - 14 * 24 * H).length;
      if (n7 !== p7) fr.push({ k: "settimana", t: `Misurazioni fuori dal solito: ${n7} negli ultimi 7 giorni, ${p7} nei 7 giorni prima.`, alert: n7 > p7 + 1 });
    }
    if (!strane.length) fr.push({ k: "nulla", t: "Nessuna misurazione si discosta dai valori abituali né dalle soglie." });
    return { D, episodi: ep, frasi: fr };
  }

  const NOTE = { battiti: "battiti sopra il solito", battitiBassi: "battiti bassi", massimaBassa: "massima sotto il solito", massimaAlta: "massima alta", minimaAlta: "minima alta", minimaBassa: "minima bassa", differenza: "differenza ridotta" };
  function nota(x) { return (x.flag || []).filter((k) => NOTE[k]).map((k) => NOTE[k]).join(", "); }
  return { analizza, nota, NOTE };
});
