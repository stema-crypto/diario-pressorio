const path = require("path");
// impara dalle righe 1-10 (come se l'utente le avesse corrette) e prova sulle 11-21
const fs=require("fs"),jpeg=require("jpeg-js"),DP=require("./dp-core.js");
DP.loadNet(JSON.parse(fs.readFileSync(path.join(__dirname, "weights.json"))));
const src=fs.readFileSync(path.join(__dirname, "test.js"),"utf8"); const GT=eval(src.slice(src.indexOf("const GT = ")+11, src.indexOf("];",src.indexOf("const GT = "))+1));
const im=jpeg.decode(fs.readFileSync(path.join(__dirname, "..", "test", "foglio-prova.jpg")),{useTArray:true});
const I=DP._internal; const g=I.toGray(im.data,im.width,im.height); const q=I.findFiducials(g,im.width,im.height);
const ink=I.inkMap(I.warp(g,im.width,im.height,q)); const L=I.gridLines(ink);
const trainRows=+process.argv[2]||10; const samples=[];
for(let r=0;r<trainRows;r++){const gt=GT[r];
 const fields=[[1,"ora",gt[1].replace(":","")],[2,"sys",String(gt[2])],[3,"dia",String(gt[3])],[4,"freq",String(gt[4])]];
 for(const [c,k,t] of fields){const R=I.cellRect(L,r,c,0.15*DP.S);const cell=I.crop(ink,R);const seg=I.segmentCell(cell,k);if(seg.empty)continue;const a=DP.alignTarget(cell,seg.units,seg.maxH,t);if(a)samples.push(...a);}
 // data
 const R=I.cellRect(L,r,0,0.15*DP.S);const cell=I.crop(ink,R);const seg=I.segmentCell(cell,"data");
 if(!seg.empty&&seg.units.length){const [d,m]=gt[0].split("/");const mid=cell.w/2;
  const a1=DP.alignTarget(cell,seg.units.filter(u=>u.cx<mid),seg.maxH,d);const a2=DP.alignTarget(cell,seg.units.filter(u=>u.cx>=mid),seg.maxH,m);if(a1)samples.push(...a1);if(a2)samples.push(...a2);}
}
console.log("campioni personali:",samples.length);
fs.writeFileSync(path.join(__dirname, "personal.json"),JSON.stringify(samples));
