(() => {
  if (window.__ux) return 'already';
  const log = [];
  const of = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input.url;
    const rec = { t: Math.round(performance.now()), url, req: null, status: null, resp: null };
    try { rec.req = init && typeof init.body === 'string' ? JSON.parse(init.body) : null; } catch { rec.req = null; }
    log.push(rec);
    return of.apply(this, arguments).then((res) => {
      rec.status = res.status;
      res.clone().json().then((j) => { rec.resp = j; }).catch(() => {});
      return res;
    });
  };
  const desc = (x) => {
    const t = (x.innerText || '').trim().replace(/\s+/g, ' ');
    return { cls: x.className, text: t.slice(0, 300), buttons: [...x.querySelectorAll('button')].map((b) => '{' + b.textContent + '}') };
  };
  const state = () => ({
    status: document.getElementById('status').textContent,
    rc: document.getElementById('btnReconnect').hidden ? 'hidden' : 'SHOWN',
    note: document.getElementById('composerNote').hidden ? '' : document.getElementById('composerNote').textContent,
  });
  const watch = () => new Promise((resolve) => {
    const stream = document.getElementById('stream');
    const start = performance.now();
    const n0 = stream.children.length;
    const l0 = log.length;
    const ms = [];
    const seen = new Set();
    let last = '';
    let lastAt = performance.now();
    (async () => {
      while (performance.now() - start < 12000) {
        await new Promise((r) => setTimeout(r, 150));
        const nodes = [...stream.children].slice(n0);
        for (const n of nodes) {
          if (!seen.has(n)) { seen.add(n); if (!n.classList.contains('user')) ms.push(Math.round(performance.now() - start)); }
        }
        const s = nodes.map((e) => e.textContent.length).join(',');
        const now = performance.now();
        if (s !== last) { last = s; lastAt = now; }
        if (ms.length && !log.slice(l0).some((r) => r.status === null) && now - lastAt >= 3000) break;
      }
      resolve({
        ms, state: state(),
        nodes: [...stream.children].slice(n0).map(desc),
        fn: ((log.slice(l0).find((r) => r.req && String(r.req.frame).startsWith('[F]:')) || {}).req || {}).frame?.slice(0, 140),
        resp: log.slice(l0).filter((r) => r.resp && r.resp.cards).map((r) => ({ state: r.resp.state, spoken: r.resp.spoken,
          cards: r.resp.cards.map((c) => c.event + (c.data.decision ? '/' + c.data.decision : '') + ': ' + (c.data.reasons || c.data.note || []).join('；')) })),
        a: log.slice(l0).filter((r) => r.req && String(r.req.frame).startsWith('[A]:')).map((r) => r.req.frame.slice(0, 220)),
      });
    })();
  });
  window.__ux = {
    log, state, watch,
    say: (text) => {
      document.getElementById('textInput').value = text;
      document.getElementById('textForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return watch();
    },
    click: (label) => {
      const b = [...document.querySelectorAll('#stream .card button')].find((x) => x.textContent.trim() === label && !x.disabled);
      if (!b) return 'button not found: ' + label;
      b.click();
      return 'clicked ' + label;
    },
  };
  return 'ok';
})()
