window.OfficePanels = (() => {
  function facts(s) {
    const jobs = (s?.history || []).filter((h) => h.kind !== 'chat'), today = new Date().toDateString();
    const finished = jobs.filter((h) => h.status === 'done'), bad = jobs.filter((h) => ['failed','error','timeout'].includes(h.status)).length, times = finished.map((h) => h.durationMs).filter((x) => x > 0).sort((a, b) => a - b);
    const total = Object.create(null); for (const h of jobs) for (const [k, ms] of Object.entries(h.agentsMs || {})) if (ms > 0) (total[k] ||= { ms: 0, jobs: 0, ok: 0 }, total[k].ms += ms, total[k].jobs++, total[k].ok += h.status === 'done' ? 1 : 0);
    const heat = Array.from({ length: 7 }, () => Array(24).fill(0)); for (const h of jobs) { const d = new Date(h.endedAt || h.createdAt); if (!Number.isNaN(+d)) heat[(d.getDay() + 6) % 7][d.getHours()]++; }
    return { jobs, done: finished.length, bad, other: jobs.length - finished.length - bad, today: finished.filter((h) => new Date(h.endedAt || h.createdAt).toDateString() === today).length, median: times.length ? times[times.length >> 1] : 0, agents: total, heat };
  }
  let signature = "";
  function update(s, actors) {
    const box = document.getElementById("officeActivityMap");
    if (!box) return;
    const f = facts(s), days = ["Du","Se","Ch","Pa","Ju","Sh","Ya"];
    const rows = Object.entries(f.agents).sort((a,b) => b[1].ms - a[1].ms)
      .map(([key,r]) => [actors[key]?.name || key,r]);
    const sig = JSON.stringify([f.heat,rows,f.done,f.jobs.length]);
    if (sig === signature) return;
    signature = sig;
    const max = Math.max(1, ...f.heat.flat());
    box.innerHTML = '<div class="oa-map"></div><div class="oa-load"></div>';
    const [map, load] = box.children;
    const add = (parent,tag,text) => {
      const node = document.createElement(tag);
      node.textContent = text;
      return parent.appendChild(node);
    };
    add(map,"strong","Hafta kunlari va soatlar · " + f.jobs.length + " ta vazifa");
    for (let i=0;i<7;i++) {
      add(map,"span",days[i]);
      f.heat[i].forEach((n,h) => {
        const cell = add(map,"i","");
        cell.title = days[i]+" "+h+":00 · "+n+" ta vazifa";
        cell.style.opacity = n ? .28+.72*n/max : .08;
      });
    }
    add(map,"span","");
    for (let h=0;h<24;h+=4) add(map,"small",String(h).padStart(2,"0")+":00");
    add(load,"strong","Agentlar ishlagan vaqt");
    if (!rows.length) add(load,"p","Vaqt haqidagi ma’lumot yakunlangan vazifalardan olinadi.");
    for (const [name,r] of rows.slice(0,6)) {
      const line = add(load,"div","");
      add(line,"span",name+" · "+r.jobs+" ta");
      const bar = add(line,"progress","");
      bar.max = rows[0][1].ms;
      bar.value = r.ms;
      bar.setAttribute("aria-label",name);
      add(line,"b",r.ms < 60000 ? Math.round(r.ms/1000)+" s" : Math.round(r.ms/60000)+" daq");
    }
  }
  return {facts, update};
})();

