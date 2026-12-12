import { launch } from "./browser.mjs";
import { preview } from "vite";
import { insertPreset } from "./start.mjs";
const server = await preview({ preview: { port: 4998, strictPort: true }, logLevel: "error" });
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript(() => {
  const Real = window.Worker;
  window.ops = []; window.replies = [];
  window.workers = [];
  window.Worker = class extends Real {
    constructor(...a) { super(...a); window.workers.push(this); const post = this.postMessage.bind(this); this.postMessage = (m) => (window.ops.push([performance.now(), m?.op ?? m?.type ?? "?", m?.id]), post(m)); this.addEventListener("message", (e) => { const d = e.data; if (d && typeof d.ms === "number") { window.replies.push([performance.now(), d.id, d.ms]); } }); }
  };
});
const page = await context.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto("http://localhost:4998/#design");
await page.waitForSelector("#start-hint", { state: "visible" });
const rebuilt = () => page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: 300000 });
await insertPreset(page, "box", false);
await page.click("#insert"); await page.click("#insert-example-robot-arm");
await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 273, null, { timeout: 60000 });
await rebuilt();
await page.waitForTimeout(2000);
let t = Date.now();
await page.reload();
await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 273, null, { timeout: 60000 });
await page.waitForTimeout(300);
await rebuilt();
const reloadOps = await page.evaluate(() => window.ops);
console.log("reload ms", Date.now() - t, "ops", await page.evaluate(() => window.ops.length));
await page.waitForTimeout(2000);
const fr = (ms) => page.evaluate((ms) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else res([n, Math.round((performance.now()-t0)/n)]); }; requestAnimationFrame(f); }), ms);
console.log("idle frames [n, ms/frame] full scene", await fr(3000));
await page.evaluate(() => { window.ops = []; window.replies = []; });

const cdp = await context.newCDPSession(page); await cdp.send("Profiler.enable"); await cdp.send("Profiler.start");
t = Date.now();
if (process.env.NODRAW) await page.evaluate(() => { for (const P of [WebGL2RenderingContext.prototype]) { P.drawElements = () => {}; P.drawArrays = () => {}; } });
await page.evaluate(() => { const w = window.workers.at(-1); w.dispatchEvent(new ErrorEvent("error", { message: "probe" })); });
await page.waitForTimeout(300);
await rebuilt();
console.log("restart ms", Date.now() - t);
const { profile } = await cdp.send("Profiler.stop");
const self = new Map(); const byId = new Map(profile.nodes.map(n=>[n.id,n]));
const dt = profile.timeDeltas; const counts = new Map(); profile.samples.forEach((id,i)=>counts.set(id,(counts.get(id)??0)+(dt[i]??0)));
for (const [id,us] of counts) { const n=byId.get(id); const k=n.callFrame.functionName+" "+n.callFrame.url.split("/").pop()+":"+n.callFrame.lineNumber; self.set(k,(self.get(k)??0)+us); }
console.log([...self].sort((a,b)=>b[1]-a[1]).slice(0,25).map(([k,v])=>Math.round(v/1000)+"ms "+k).join("\n"));
// inclusive by parent chain
const parent = new Map(); for (const n of profile.nodes) for (const c of n.children??[]) parent.set(c,n.id);
const incl = new Map(); for (const [id,us] of counts) { const seen=new Set(); let x=id; while(x!==undefined){ const n=byId.get(x); const k=n.callFrame.functionName+" "+n.callFrame.url.split("/").pop()+":"+n.callFrame.lineNumber; if(!seen.has(k)){seen.add(k); incl.set(k,(incl.get(k)??0)+us);} x=parent.get(x);} }
console.log("INCL\n"+[...incl].sort((a,b)=>b[1]-a[1]).slice(0,40).map(([k,v])=>Math.round(v/1000)+"ms "+k).join("\n"));
const ops = await page.evaluate(() => window.ops);
const gaps = ops.slice(1).map((o,i)=>[Math.round(o[0]-ops[i][0]), ops[i][1], o[1]]); gaps.sort((a,b)=>b[0]-a[0]); console.log(JSON.stringify(gaps.slice(0,15)));
const span = (l) => { const g=l.slice(1).map((o,i)=>o[0]-l[i][0]); return [Math.round(l.at(-1)[0]-l[0][0]), Math.round(g.reduce((a,b)=>a+b,0)/g.length)]; };
console.log("restart span,mean gap", span(ops), "reload", span(reloadOps));
const reps = await page.evaluate(() => window.replies); const sent = new Map(ops.map(o=>[o[2],o[0]]));
let wms=0, rt=0, n=0; for (const [at,id,ms] of reps) { if (!sent.has(id)) continue; wms+=ms; rt+=at-sent.get(id); n++; }
console.log("replies", n, "worker ms sum", Math.round(wms), "round trip sum", Math.round(rt));
const c = {}; for (const [, o] of ops) c[o] = (c[o] ?? 0) + 1;
console.log(ops.length, JSON.stringify(c));
await browser.close(); server.close();
