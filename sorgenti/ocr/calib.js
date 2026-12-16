const path = require("path");
const fs=require("fs"),jpeg=require("jpeg-js"),DP=require("./dp-core.js");
DP.loadNet(JSON.parse(fs.readFileSync(path.join(__dirname, "weights.json"))));
const src=fs.readFileSync(path.join(__dirname, "test.js"),"utf8"); const GT=eval(src.slice(src.indexOf("const GT = ")+11, src.indexOf("];",src.indexOf("const GT = "))+1));
const im=jpeg.decode(fs.readFileSync(path.join(__dirname, "..", "test", "foglio-prova.jpg")),{useTArray:true});
const res=DP.readSheet(im.data,im.width,im.height);const pts=[];
for(const r of res.rows){const g=GT[r.row-1];["date","ora","sys","dia","freq"].forEach((k,i)=>pts.push({ok:String(r[k].value)===String(g[i]),c:r[k].conf}));}
for(const t of [0.1,0.15,0.2,0.25,0.3,0.4,0.5]){const fl=pts.filter(p=>p.c<t).length, wu=pts.filter(p=>p.c>=t&&!p.ok).length, ok=pts.filter(p=>p.ok).length;console.log(t,"segnalati",fl,"/",pts.length,"sbagliati non segnalati",wu,"corretti",ok);}
