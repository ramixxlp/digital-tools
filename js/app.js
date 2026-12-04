/* Sensing Map — interactive map of landscape sensing methods.
 * Plain JavaScript, no build step. Data comes from a CSV file (default: data/tools.csv).
 * See README.md for the data format and how to update it. */
(() => {
  'use strict';

  /* ------------------------------------------------------------------ config */
  const params = new URLSearchParams(location.search);
  const DATA_URL = params.get('data') || 'data/tools.csv';
  const C = 500;                       // map centre in SVG units (map is 1000 × 1000)
  const DOT = 28;                      // circle diameter in map units (≈22 px at 820 px)
  const R = { core: 160, ring: 200, land: 455, label: 474 }; // black disc, gradient ring, map edge, coupling labels
  // Angle shows coupling to the body, clockwise from Body (12 o'clock) to Crowd and back.
  // Each coupling owns a 40° wedge centred on its angle. ink is the text colour on its chip.
  const COUPLINGS = [
    { key: 'body',       label: 'Body',            at: 0,   col: '#D42A2F', ink: '#FFFFFF' },
    { key: 'worn',       label: 'Worn',            at: 40,  col: '#D42A2F', ink: '#FFFFFF' },
    { key: 'carried',    label: 'Carried',         at: 80,  col: '#F6C21C', ink: '#000000' },
    { key: 'tethered',   label: 'Tethered',        at: 120, col: '#F6C21C', ink: '#000000' },
    { key: 'piloted',    label: 'Piloted',         at: 160, col: '#F6C21C', ink: '#000000' },
    { key: 'placed',     label: 'Placed and left', at: 200, col: '#283E95', ink: '#FFFFFF' },
    { key: 'autonomous', label: 'Autonomous',      at: 240, col: '#283E95', ink: '#FFFFFF' },
    { key: 'orbital',    label: 'Orbital',         at: 280, col: '#283E95', ink: '#FFFFFF' },
    { key: 'crowd',      label: 'Crowd',           at: 320, col: '#D42A2F', ink: '#FFFFFF' },
    // Models have no sensor. They share the Autonomous wedge: the furthest a programme can go without a body.
    { key: 'none',       label: 'None (modelled)', at: 240, col: '#C98BF2', ink: '#000000', unlabelled: true },
  ];
  const COUP = Object.fromEntries(COUPLINGS.map((c) => [c.key, c]));
  const SECTORS = [                    // who senses: the solid inner ring, chips and Points of view
    { key: 'body',     label: 'Body',            col: '#D42A2F', from: 300, to: 420 },  // Crowd, Body, Worn
    { key: 'extended', label: 'Extended body',   col: '#F6C21C', from: 60,  to: 180 },  // Carried, Tethered, Piloted
    { key: 'external', label: 'External sensor', col: '#283E95', from: 180, to: 300 },  // Placed and left, Autonomous, Orbital
  ];
  const SEC = Object.fromEntries(SECTORS.map((s) => [s.key, s]));
  const REG = {                        // distance from the centre shows the register
    matter:  { label: 'Matter',  lo: 200, hi: 285 },
    form:    { label: 'Form',    lo: 285, hi: 370 },
    meaning: { label: 'Meaning', lo: 370, hi: 455 },
  };
  const REG_ORDER = ['matter', 'form', 'meaning'];
  // The ring labels sit on the three axes between Body, Extended body and External sensor:
  // [axis angle, text rotation, baseline offset]. They sit on the outer side of each point, which on the
  // bottom axis (upright text) means below it.
  const REG_AXES = [[60, 60, -8], [300, -60, -8], [180, 0, 19]];
  // Outline of each circle: how far the data travels from the measurement before it becomes landscape.
  const INFERENCE = {
    direct:    { label: 'Direct',                text: 'recorded first-hand, by an instrument or a person.' },
    derived:   { label: 'Derived',               text: 'calculated by a known formula.' },
    inferred:  { label: 'Inferred by a machine', text: 'a model classifies or inverts.' },
    people:    { label: 'Inferred by people',    text: 'coded or judged by a researcher (found footage: people and machines).' },
    predicted: { label: 'Modelled',              text: 'no sensor: data made from other data, beside Autonomous.' },
  };
  // CSV column names (case-insensitive). Any other column is shown as an extra row in the panel.
  const COLS = {
    num: ['no.', 'no', 'number', '#'],
    name: ['tool', 'method', 'name', 'title'],
    captured: ["what's being captured", 'what is being captured', 'captured', 'description'],
    body: ['body'],
    extended: ['extended body', 'extended'],
    external: ['external sensor', 'external'],
    coupling: ['coupling', 'platform', 'platforms'],
    matter: ['matter'],
    form: ['form'],
    meaning: ['meaning'],
    register: ['register', 'level'],
    inference: ['inference', 'outline'],
    interp: ['interpreted by', 'interpretation'],
    pov: ['points of view', 'point of view'],
    lens: ['lens'],
    limitation: ['limitation', 'limitations'],
    image: ['image', 'image url', 'image_url'],
    credit: ['image credit', 'credit'],
    biblio: ['bibliography', 'literature', 'readings', 'references'],
    id: ['id', 'slug'],
  };
  const LS = { current: 'sensingmap.current', saved: 'sensingmap.saved' };

  /* ------------------------------------------------------------------ helpers */
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rad = (d) => (d * Math.PI) / 180;
  const pt = (r, t, cx = C, cy = C) => [cx + r * Math.sin(rad(t)), cy - r * Math.cos(rad(t))];
  const f1 = (v) => v.toFixed(1);
  const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
  const letter = (i) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };

  /* ------------------------------------------------------------------ CSV */
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const head = text.split(/\r?\n/, 1)[0];
    const delim = [',', ';', '\t'].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = [];
    let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (ch !== '\r') field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  const truthy = (v) => /^(true|yes|y|x|1|✓|✔|wahr|ja|oui|vrai)$/i.test(String(v ?? '').trim());
  const normHead = (h) => String(h ?? '').trim().toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');

  // "Body: … Piloted: … External sensor: …" becomes one line per prefix, each with its colour.
  const POV = {
    'body': SEC.body, 'extended body': SEC.extended, 'external sensor': SEC.external,
    'piloted': COUP.piloted, 'no sensor': { label: 'No sensor', col: COUP.none.col },
  };
  function parsePov(text) {
    const re = /(Body|Extended body|External sensor|Piloted|No sensor)\s*:/gi;
    const marks = [...text.matchAll(re)];
    if (!marks.length) return [{ text: text.trim() }];
    const out = [];
    if (marks[0].index > 0 && text.slice(0, marks[0].index).trim()) out.push({ text: text.slice(0, marks[0].index).trim() });
    marks.forEach((m, i) => {
      const end = i + 1 < marks.length ? marks[i + 1].index : text.length;
      const k = POV[m[1].toLowerCase()];
      out.push({ label: k.label, col: k.col, text: text.slice(m.index + m[0].length, end).trim() });
    });
    return out;
  }

  // Google Drive share links ("…/file/d/<id>/view", "…open?id=<id>") point at a viewer page, not the
  // image itself; the thumbnail endpoint serves the picture. The file must be shared as "Anyone with the link".
  function imageSrc(url) {
    const m = /drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=|thumbnail\?(?:[^#]*&)?id=)([\w-]+)/.exec(url);
    return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1600` : url;
  }

  // One reading per line or per semicolon; a leading "1." / "1)" is dropped because the list numbers itself.
  const parseBiblio = (text) => text.split(/\r?\n|;/).map((s) => s.trim().replace(/^\d+\s*[.)]\s*/, '')).filter(Boolean);

  function toTools(rows) {
    rows = rows.filter((r) => r.some((v) => String(v ?? '').trim() !== ''));
    const issues = [];
    if (!rows.length) return { tools: [], issues: ['The file is empty.'] };
    const header = rows[0].map(normHead);
    const idx = {};
    for (const [k, names] of Object.entries(COLS)) idx[k] = header.findIndex((h) => names.includes(h));
    if (idx.name < 0) return { tools: [], issues: ['No "Tool" column found.'] };
    const used = new Set(Object.values(idx).filter((i) => i >= 0));
    const extras = header.map((h, i) => ({ i, label: String(rows[0][i] ?? '').trim() })).filter((c) => !used.has(c.i) && c.label);
    const get = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
    const ids = new Set();
    const tools = [];
    rows.slice(1).forEach((r, n) => {
      const name = get(r, 'name');
      if (!name) return;
      const line = n + 2;
      const sectors = SECTORS.map((s) => s.key).filter((k) => idx[k] >= 0 && truthy(r[idx[k]]));
      // One circle per coupling. Without a Coupling column, the Body / Extended body / External sensor ticks stand in.
      let couplings = [];
      if (idx.coupling >= 0) {
        get(r, 'coupling').split(/[,;/]/).map((s) => s.trim().toLowerCase()).filter(Boolean).forEach((s) => {
          const c = COUPLINGS.find((x) => s === x.label.toLowerCase() || s.startsWith(x.key));
          if (!c) issues.push(`Row ${line} (${name}): coupling "${s}" is not one of ${COUPLINGS.map((x) => x.label).join(', ')}.`);
          else if (!couplings.includes(c.key)) couplings.push(c.key);
        });
      } else couplings = sectors.map((s) => ({ body: 'body', extended: 'carried', external: 'autonomous' }[s]));
      if (!couplings.length) { issues.push(`Row ${line} (${name}): no coupling given, so it is not on the map.`); return; }
      // Ticking two or three of Matter / Form / Meaning places the circle between those rings.
      let registers = REG_ORDER.filter((k) => idx[k] >= 0 && truthy(r[idx[k]]));
      if (!registers.length) { const txt = get(r, 'register').toLowerCase(); registers = REG_ORDER.filter((k) => txt.includes(k)); }
      if (!registers.length) { issues.push(`Row ${line} (${name}): none of Matter, Form or Meaning is ticked; shown under Form.`); registers = ['form']; }
      // Inferred splits by who interprets: people (also people with machines) or a machine alone.
      const infText = get(r, 'inference').toLowerCase();
      // "Modelled" (older files: "Predicted") is kept under the key predicted.
      let inference = infText.startsWith('measured') ? 'direct' : /^model/.test(infText) ? 'predicted'
        : ['direct', 'derived', 'inferred', 'predicted'].find((k) => infText.startsWith(k));
      if (inference === 'inferred' && /human|people|person/i.test(get(r, 'interp'))) inference = 'people';
      if (!inference) {
        if (infText) issues.push(`Row ${line} (${name}): inference "${get(r, 'inference')}" is not Direct, Derived, Inferred or Modelled; shown as Direct.`);
        inference = 'direct';
      }
      let id = slug(get(r, 'id') || name), k = 2;
      while (ids.has(id)) id = `${slug(get(r, 'id') || name)}-${k++}`;
      ids.add(id);
      const pov = get(r, 'pov');
      tools.push({
        id, name, sectors, couplings, registers, inference,
        num: get(r, 'num'),
        captured: get(r, 'captured'),
        pov: pov ? parsePov(pov) : [],
        lens: get(r, 'lens'),
        limitation: get(r, 'limitation'),
        image: get(r, 'image'),
        credit: get(r, 'credit'),
        biblio: parseBiblio(get(r, 'biblio')),
        extras: extras.map((c) => ({ label: c.label, value: String(r[c.i] ?? '').trim() })).filter((e) => e.value),
      });
    });
    // Labels come from the No. column (e.g. "12", "P3"); without it, methods are numbered in row order.
    tools.forEach((t, i) => { t.idx = i; t.num ||= String(i + 1); });
    return { tools, issues };
  }

  /* ------------------------------------------------------------------ placement */
  // Each tool gets one circle per coupling, inside that coupling's wedge. Its distance from the centre
  // comes from its registers: the middle of one ring, or the average of several (two neighbouring rings
  // put it on the line between them). Circles are placed one at a time in the free spot nearest that
  // target, leaning towards the tool's other couplings so the dotted arcs between them stay short.
  // Circles between rings have the least room, so they go first.
  const ringMid = (k) => (REG[k].lo + REG[k].hi) / 2;
  const turn = (a, b) => ((b - a + 540) % 360) - 180;   // signed shortest angle from a to b
  const regLabels = () => REG_AXES.flatMap(([t, rot, dy]) => REG_ORDER.map((k) => {
    const [x, y] = pt(ringMid(k), t);
    return { k, t, rot, dy, x, y, w: REG[k].label.length * 11 };
  }));
  function layout(tools) {
    const places = [];
    tools.forEach((t) => t.couplings.forEach((c) => places.push({ pid: `${t.id}@${c}`, tool: t, coupling: c })));
    // The ring labels are obstacles too: a row of small discs along each word, which runs across its
    // axis just outside the label point.
    const obstacles = regLabels().flatMap((l) => {
      const out = [];
      const [cx, cy] = pt(ringMid(l.k) + 13, l.t);
      for (let d = -l.w / 2; d <= l.w / 2; d += 10) out.push({ x: cx + d * Math.cos(rad(l.t)), y: cy + d * Math.sin(rad(l.t)), r: 9 });
      return out;
    });
    const taken = [];
    const order = [...places].sort((a, b) => b.tool.registers.length - a.tool.registers.length || a.tool.idx - b.tool.idx);
    order.forEach((p) => {
      const c = COUP[p.coupling], t = p.tool;
      const target = t.registers.reduce((s, k) => s + ringMid(k), 0) / t.registers.length;
      const [rLo, rHi] = t.registers.length === 1
        ? [REG[t.registers[0]].lo + DOT / 2 + 3, REG[t.registers[0]].hi - DOT / 2 - 3]
        : [target - 10, target + 10];
      const lean = Math.sign(t.couplings.reduce((s, k) => s + Math.sign(turn(c.at, COUP[k].at)), 0));
      const want = c.at + lean * 10;
      let best = null;
      for (let r = rLo; r <= rHi + 0.01; r += 3) {
        const m = ((DOT / 2 + 4) / r) * (180 / Math.PI);  // keep clear of the wedge's dashed edges
        for (let a = c.at - 20 + m; a <= c.at + 20 - m; a += 0.5) {
          const [x, y] = pt(r, a);
          let clear = Infinity;
          for (const q of taken) clear = Math.min(clear, Math.hypot(q.x - x, q.y - y) - DOT);
          for (const o of obstacles) clear = Math.min(clear, Math.hypot(o.x - x, o.y - y) - DOT / 2 - o.r);
          const cost = (clear >= 4 ? 0 : 1000 + (4 - clear) * 50) + rad(Math.abs(a - want)) * r + Math.abs(r - target) * 1.5;
          if (!best || cost < best.cost) best = { cost, x, y };
        }
      }
      p.x = best.x; p.y = best.y;
      p.box = { at: c.at, rLo, rHi };
      taken.push(p);
    });
    // Where a wedge is too crowded for the greedy pass, nudge overlapping circles apart, keeping each
    // inside its own wedge and ring range.
    const clampIn = (p) => {
      const r = Math.min(p.box.rHi, Math.max(p.box.rLo, Math.hypot(p.x - C, p.y - C)));
      const m = 20 - ((DOT / 2 + 4) / r) * (180 / Math.PI);
      const off = Math.min(m, Math.max(-m, turn(p.box.at, (Math.atan2(p.x - C, C - p.y) * 180) / Math.PI)));
      [p.x, p.y] = pt(r, p.box.at + off);
    };
    for (let it = 0; it < 300; it++) {
      let moved = false;
      for (let i = 0; i < places.length; i++) {
        for (let j = i + 1; j < places.length; j++) {
          const a = places[i], b = places[j];
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, need = DOT + 4 - d;
          if (need <= 0) continue;
          const ux = (dx / d) * need / 2, uy = (dy / d) * need / 2;
          a.x -= ux; a.y -= uy; b.x += ux; b.y += uy;
          moved = true;
        }
        for (const o of obstacles) {
          const p = places[i], dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) || 0.01, need = DOT / 2 + o.r - d;
          if (need > 0) { p.x += (dx / d) * need; p.y += (dy / d) * need; moved = true; }
        }
      }
      places.forEach(clampIn);
      if (!moved) break;
    }
    return places;
  }

  /* ------------------------------------------------------------------ base map */
  function arcPath(id, r, a1, a2, sweep) {
    const [sx, sy] = pt(r, a1), [ex, ey] = pt(r, a2);
    return `<path id="${id}" d="M${f1(sx)} ${f1(sy)}A${r} ${r} 0 0 ${sweep} ${f1(ex)} ${f1(ey)}" fill="none"/>`;
  }
  function sectorPath(a1, a2, ro, ri, col) {
    const o1 = pt(ro, a1), o2 = pt(ro, a2), i2 = pt(ri, a2), i1 = pt(ri, a1);
    return `<path d="M${f1(o1[0])} ${f1(o1[1])}A${ro} ${ro} 0 0 1 ${f1(o2[0])} ${f1(o2[1])}L${f1(i2[0])} ${f1(i2[1])}A${ri} ${ri} 0 0 0 ${f1(i1[0])} ${f1(i1[1])}Z" fill="${col}"/>`;
  }
  function baseMap() {
    const s = [];
    const radial = (r1, r2, t) => { const [ax, ay] = pt(r1, t), [bx, by] = pt(r2, t); return `<line x1="${f1(ax)}" y1="${f1(ay)}" x2="${f1(bx)}" y2="${f1(by)}"/>`; };
    // Coupling labels read clockwise on the upper half and anticlockwise (upright) on the lower half.
    const labelled = COUPLINGS.filter((c) => !c.unlabelled);
    const lower = (c) => c.at > 90 && c.at < 270;
    s.push(`<defs><radialGradient id="land" cx="500" cy="500" r="${R.land}" gradientUnits="userSpaceOnUse">`
      + '<stop offset="0.42" stop-color="#2A3157"/><stop offset="0.56" stop-color="#2C3866"/><stop offset="0.7" stop-color="#1E5D4D"/>'
      + '<stop offset="0.84" stop-color="#154434"/><stop offset="1" stop-color="#08160F"/></radialGradient>'
      + arcPath('rb', R.core + 14, 300, 420, 1) + arcPath('re', R.ring - 13, 180, 60, 0) + arcPath('rx', R.ring - 13, 300, 180, 0)
      + labelled.map((c) => (lower(c) ? arcPath(`cl-${c.key}`, R.label + 10, c.at + 40, c.at - 40, 0) : arcPath(`cl-${c.key}`, R.label, c.at - 40, c.at + 40, 1))).join('')
      + '</defs>');
    s.push(`<circle cx="500" cy="500" r="${R.land}" fill="url(#land)"/>`);
    s.push('<g stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="0.8" fill="none">');
    [REG.matter.hi, REG.form.hi].forEach((r) => s.push(`<circle cx="500" cy="500" r="${r}"/>`));
    s.push('</g><g stroke="#FFFFFF" stroke-opacity="0.3" stroke-dasharray="3 5" stroke-width="0.9">');
    labelled.forEach((c) => s.push(radial(R.ring, R.land, c.at + 20)));
    s.push('</g>');
    SECTORS.forEach((c) => s.push(sectorPath(c.from, c.to, R.ring, R.core, c.col)));
    s.push(`<circle cx="500" cy="500" r="${R.core}" fill="#000000"/>`);
    const ls = 'font-size="17" letter-spacing="8" font-weight="500" text-anchor="middle"';
    s.push(`<text ${ls} fill="#FFFFFF"><textPath href="#rb" startOffset="50%">BODY</textPath></text>`);
    s.push(`<text ${ls} fill="#000000"><textPath href="#re" startOffset="50%">EXTENDED BODY</textPath></text>`);
    s.push(`<text ${ls} fill="#FFFFFF"><textPath href="#rx" startOffset="50%">EXTERNAL SENSOR</textPath></text>`);
    s.push('<g fill="#FFFFFF" font-size="14" letter-spacing="5" text-anchor="middle">'
      + labelled.map((c) => `<text><textPath href="#cl-${c.key}" startOffset="50%">${esc(c.label.toUpperCase())}</textPath></text>`).join('') + '</g>');
    s.push('<g fill="#FFFFFF" text-anchor="middle"><text x="500" y="478" font-size="30" letter-spacing="13">LANDSCAPE</text>'
      + '<text x="500" y="516" font-size="30" letter-spacing="13">(MODEL)</text><g font-size="12.5">'
      + '<text x="425" y="574">digital twin</text><text x="425" y="591">“perfect” model</text>'
      + '<text x="575" y="574">critical (operative)</text><text x="575" y="591">model</text></g></g>');
    s.push('<g stroke="#FFFFFF" stroke-width="1.2"><line x1="420" y1="550" x2="580" y2="550"/>'
      + '<circle cx="420" cy="550" r="4.5" fill="#000000"/><circle cx="580" cy="550" r="4.5" fill="#000000"/></g>');
    s.push('<g fill="#FFFFFF" font-weight="500" text-anchor="middle">'
      + regLabels().map((l) => `<text x="${f1(l.x)}" y="${f1(l.y)}" dy="${l.dy}" transform="rotate(${l.rot} ${f1(l.x)} ${f1(l.y)})">${REG[l.k].label.toUpperCase()}</text>`).join('') + '</g>');
    return s.join('');
  }

  /* ------------------------------------------------------------------ state */
  const S = {
    tools: [], byId: {}, places: [], byPid: {},
    sel: null, hover: null, mode: 'explore', pick: null,
    lit: [],                           // methods filtering the readings in Literature mode (empty: all)
    match: null,                       // ids of methods matching the search box (null: no search)
    diagram: { id: null, name: '', links: [] },
    z: { s: 1, tx: 0, ty: 0 },
    source: DATA_URL,
  };
  const el = {
    app: $('app'), area: $('mapArea'), square: $('mapSquare'), zoom: $('mapZoom'), base: $('mapBase'),
    lines: $('mapLines'), dots: $('mapDots'), tip: $('tip'), hint: $('hint'), legend: $('legend'), notice: $('notice'),
    panel: $('panel'), body: $('panelBody'), explore: $('modeExplore'), connect: $('modeConnect'), literature: $('modeLiterature'), search: $('search'), drop: $('drop'),
  };

  function setData(tools, issues, sourceLabel) {
    S.tools = tools;
    S.byId = Object.fromEntries(tools.map((t) => [t.id, t]));
    S.places = layout(tools);
    S.byPid = Object.fromEntries(S.places.map((p) => [p.pid, p]));
    S.source = sourceLabel;
    // Everything the search box looks through, in lower case.
    tools.forEach((t) => {
      t.text = [t.num, t.name, t.captured, t.lens, t.limitation, ...t.biblio, ...t.pov.map((p) => `${p.label || ''} ${p.text}`),
        ...t.couplings.map((k) => COUP[k].label), ...t.registers.map((k) => REG[k].label), ...t.sectors.map((k) => SEC[k].label),
        INFERENCE[t.inference].label, ...t.extras.map((e) => e.value)].join(' ').toLowerCase();
    });
    S.match = null;
    if (el.search.value) runSearch();
    if (S.sel && !S.byId[S.sel]) S.sel = null;
    S.lit = S.lit.filter((id) => S.byId[id]);
    S.pick = null;
    window.SENSING_MAP_ISSUES = issues;
    if (issues.length) console.warn('Sensing map data issues:\n' + issues.join('\n'));
    renderDots();
    renderLines();
    renderPanel();
    renderHint();
  }

  /* ------------------------------------------------------------------ render: circles */
  function renderDots() {
    el.dots.innerHTML = S.places.map((p) => {
      const t = p.tool;
      return `<button type="button" class="dot inf-${t.inference}" data-pid="${esc(p.pid)}" style="left:${(p.x / 10).toFixed(3)}%;top:${(p.y / 10).toFixed(3)}%"`
        + ` aria-label="${esc(t.num)}. ${esc(t.name)} — ${COUP[p.coupling].label}, ${regLabel(t)}, ${INFERENCE[t.inference].label}"><span>${esc(t.num)}</span></button>`;
    }).join('');
    paintState();
  }

  // Explore opens one method at a time, Literature filters by any number of methods,
  // and Connect has its own picking state.
  // Search matches look the same as a clicked circle, in every mode.
  const isSel = (id) => (S.mode === 'explore' && id === S.sel) || (S.mode === 'literature' && S.lit.includes(id)) || !!S.match?.has(id);

  function paintState() {
    const active = new Set([S.hover, ...(S.mode === 'literature' ? S.lit : [S.sel]), ...(S.match || [])].filter(Boolean));
    el.dots.querySelectorAll('.dot').forEach((d) => {
      const p = S.byPid[d.dataset.pid];
      d.classList.toggle('sel', isSel(p.tool.id));
      d.classList.toggle('hl', p.tool.id === S.hover && !isSel(p.tool.id));
      d.classList.toggle('pick', p.pid === S.pick);
      d.setAttribute('aria-pressed', String(isSel(p.tool.id)));
    });
    el.lines.querySelectorAll('.sib').forEach((l) => l.classList.toggle('on', active.has(l.dataset.tool)));
    el.app.classList.toggle('has-sel', (S.mode === 'explore' && !!S.sel) || (S.mode === 'literature' && S.lit.length > 0) || !!S.match);
  }

  /* ------------------------------------------------------------------ render: lines */
  function linkGeom(a, b) {
    return { d: `M${f1(a.x)} ${f1(a.y)}L${f1(b.x)} ${f1(b.y)}`, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  function validLinks() { return S.diagram.links.filter((l) => S.byPid[l.a] && S.byPid[l.b]); }
  function renderLines() {
    const out = [];
    // Dotted lines join the circles of one tool on several couplings, in order around the map.
    // The chain starts after the widest gap, so neighbouring couplings are joined directly.
    S.tools.forEach((t) => {
      if (t.couplings.length < 2) return;
      const ps = t.couplings.map((c) => S.byPid[`${t.id}@${c}`])
        .map((p) => ({ p, a: ((Math.atan2(p.x - C, C - p.y) * 180) / Math.PI + 360) % 360 })).sort((x, y) => x.a - y.a);
      let start = 0, widest = -1;
      ps.forEach((q, i) => { const g = (q.a - ps[(i + ps.length - 1) % ps.length].a + 360) % 360; if (g > widest) { widest = g; start = i; } });
      const chain = [...ps.slice(start), ...ps.slice(0, start)].map((q) => q.p);
      for (let i = 1; i < chain.length; i++) out.push(`<line class="sib" data-tool="${esc(t.id)}" x1="${f1(chain[i - 1].x)}" y1="${f1(chain[i - 1].y)}" x2="${f1(chain[i].x)}" y2="${f1(chain[i].y)}"/>`);
    });
    // Connections drawn by the visitor in Connect mode.
    validLinks().forEach((l, i) => {
      const g = linkGeom(S.byPid[l.a], S.byPid[l.b]);
      out.push(`<path class="link" d="${g.d}"/><path class="link-hit" data-link="${i}" d="${g.d}"><title>Connection ${letter(i)}${l.label ? ': ' + esc(l.label) : ''}</title></path>`
        + `<g class="link-mark"><circle cx="${f1(g.mx)}" cy="${f1(g.my)}" r="11"/><text x="${f1(g.mx)}" y="${f1(g.my + 4.5)}">${letter(i)}</text></g>`);
    });
    out.push('<path class="rubber" id="rubber" d="" visibility="hidden"/>');
    el.lines.innerHTML = out.join('');
    paintState();
  }

  /* ------------------------------------------------------------------ render: panel */
  const chip = (cls, text) => `<span class="chip ${cls}">${esc(text)}</span>`;
  const coupChip = (k) => `<span class="chip" style="background:${COUP[k].col};color:${COUP[k].ink}">${esc(COUP[k].label)}</span>`;
  const regLabel = (t) => t.registers.map((k) => REG[k].label).join(' + ');
  const toolChips = (t) => t.sectors.map((s) => chip(s, SEC[s].label)).join('') + t.registers.map((k) => chip(k, REG[k].label)).join('');
  // A reading with a web address becomes a link. "[text](address)" links that text; otherwise the
  // reading itself links to the address, which is hidden along with any brackets around it, as in
  // "Title (https://…)". An address on its own is shown as it is.
  const link = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
  function reading(s) {
    const md = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/.exec(s);
    if (md) return esc(s.slice(0, md.index)) + link(md[2], md[1]) + esc(s.slice(md.index + md[0].length));
    const url = /[(<[]?(https?:\/\/[^\s<>]+[^\s<>.,;:)\]])[)>\]]?/.exec(s);
    if (!url) return esc(s);
    const text = (s.slice(0, url.index) + s.slice(url.index + url[0].length)).replace(/\s+/g, ' ').trim().replace(/[\s,;:|–—-]+$/, '');
    return link(url[1], text || url[1]);
  }
  const biblioList = (refs) => `<ol class="biblio">${refs.map((b) => `<li><span>${reading(b)}</span></li>`).join('')}</ol>`;

  // On wide screens the panel stays open in Explore, showing the index when no method is open.
  // On phones it is a bottom sheet, so it only opens for a method.
  const WIDE = matchMedia('(min-width: 761px)');

  function renderPanel() {
    const open = S.mode !== 'explore' || !!S.sel || WIDE.matches;
    el.app.classList.toggle('panel-open', open);
    el.panel.setAttribute('aria-hidden', String(!open));
    el.panel.inert = !open;
    if (!open) { el.body.innerHTML = ''; return; }
    if (S.mode === 'connect') return renderConnectPanel();
    if (S.mode === 'literature') return renderLiteraturePanel();
    if (!S.sel) return renderIndexPanel();
    const t = S.byId[S.sel];
    el.panel.setAttribute('aria-label', t.name);
    const rows = [];
    if (t.limitation) rows.push(['Limitation', t.limitation]);
    t.extras.forEach((e) => rows.push([e.label, e.value]));
    el.body.innerHTML = `
      <div class="p-head">
        <div class="chips">${toolChips(t)}</div>
        <div class="p-nav">
          <button type="button" class="sq" data-act="prev" aria-label="Previous method">‹</button>
          <button type="button" class="sq" data-act="next" aria-label="Next method">›</button>
          <button type="button" class="sq" data-act="close" aria-label="Close" style="font-size:22px">×</button>
        </div>
      </div>
      <div class="p-title"><h2 tabindex="-1" id="pTitle">${esc(t.name)}</h2></div>
      ${t.image ? `<figure class="p-img"><a href="${esc(t.image)}" target="_blank" rel="noopener"><img src="${esc(imageSrc(t.image))}" alt="${esc(t.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').hidden=true"></a>${t.credit ? `<figcaption>${esc(t.credit)}</figcaption>` : ''}</figure>` : ''}
      ${t.captured ? `<p class="p-desc">${esc(t.captured)}</p>` : ''}
      <div class="cells">
        <div class="cell"><span class="lbl">Register</span><span class="val">${regLabel(t)}</span></div>
        <div class="cell"><span class="lbl">Inference</span><span class="val">${INFERENCE[t.inference].label}</span></div>
        <div class="cell"><span class="lbl">Coupling</span><span class="val">${t.couplings.map((k) => esc(COUP[k].label)).join(', ')}</span></div>
        <div class="cell"><span class="lbl">Lens</span><span class="val">${esc(t.lens || '—')}</span></div>
      </div>
      ${rows.length ? `<div>${rows.map(([k, v]) => `<div class="row"><span class="lbl">${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}</div>` : ''}
      ${t.pov.length ? `<div class="pov"><strong>Points of view</strong>${t.pov.map((p) => `<div class="pov-line"><i style="background:${p.col || '#4A4A4A'}"></i><span>${p.label ? `<strong>${esc(p.label)}:</strong> ` : ''}${esc(p.text)}</span></div>`).join('')}</div>` : ''}
      ${t.biblio.length ? `<div class="p-refs"><span class="lbl">Bibliography</span>${biblioList(t.biblio)}</div>` : ''}
    `;
  }

  // Every method by number; while searching, only the matches.
  function renderIndexPanel() {
    el.panel.setAttribute('aria-label', 'Methods');
    const list = S.match ? S.tools.filter((t) => S.match.has(t.id)) : S.tools;
    el.body.innerHTML = `
      <h2 class="ix-head" tabindex="-1" id="pTitle">Index</h2>
      ${list.length ? `<div class="ix-list">${list.map((t) => `<button type="button" class="ix" data-act="open" data-id="${esc(t.id)}">
        <span class="ix-num inf-${t.inference}">${esc(t.num)}</span><span>${esc(t.name)}</span></button>`).join('')}</div>`
        : '<p class="p-text" style="color:#A6A6A6">No matches.</p>'}
    `;
  }

  // All readings, or only those of the methods picked on the map. A reading listed under several
  // methods appears once.
  function renderLiteraturePanel() {
    el.panel.setAttribute('aria-label', 'Literature');
    const tools = S.lit.length ? S.lit.map((id) => S.byId[id]) : S.tools;
    const seen = new Set();
    const refs = tools.flatMap((t) => t.biblio).filter((b) => {
      const k = b.toLowerCase().replace(/\s+/g, ' ');
      return !seen.has(k) && seen.add(k);
    });
    el.body.innerHTML = `
      <div class="ix-bar">
        <h2 class="ix-head" tabindex="-1" id="pTitle">Literature</h2>
        ${S.lit.length ? '<button type="button" class="ix-link" data-act="lit-all">Show all</button>' : ''}
      </div>
      ${S.lit.length ? `<div>${tools.map((t) => `<div class="lit-f"><span class="ix-num inf-${t.inference}">${esc(t.num)}</span><span>${esc(t.name)}</span>
        <button type="button" class="ix-x" data-act="lit-remove" data-id="${esc(t.id)}" aria-label="Remove ${esc(t.name)} from the filter">×</button></div>`).join('')}</div>`
        : ''}
      ${refs.length ? biblioList(refs)
        : `<p class="p-text" style="color:#A6A6A6">No readings listed${S.lit.length ? ' for these methods' : ''} yet.</p>`}
    `;
  }


  function renderConnectPanel() {
    el.panel.setAttribute('aria-label', 'Diagram');
    const links = validLinks();
    const saved = store.get(LS.saved, []);
    const pick = S.pick && S.byPid[S.pick];
    const num = (p) => `<span class="ix-num">${esc(p.tool.num)}</span>`;
    el.body.innerHTML = `
      <div class="ix-bar">
        <h2 class="ix-head" tabindex="-1" id="pTitle">Connect</h2>
        <button type="button" class="ix-link" data-act="done">Done</button>
      </div>
      <label><span class="sr">Diagram name</span><input class="d-name" id="dName" type="text" value="${esc(S.diagram.name)}" placeholder="Untitled diagram"></label>
      ${pick ? `<p class="linking">Linking from ${esc(pick.tool.num)} ${esc(pick.tool.name)} (${esc(COUP[pick.coupling].label)})</p>` : ''}
      ${links.length ? `<div class="c-list">${links.map((l, i) => {
          const a = S.byPid[l.a], b = S.byPid[l.b];
          return `<div class="c-row" data-row="${i}">
            <span class="c-letter">${letter(i)}</span>
            <span class="c-names">${num(a)} ${esc(a.tool.name)} <span class="c-dash">—</span> ${num(b)} ${esc(b.tool.name)}</span>
            <button type="button" class="ix-x" data-act="remove" data-i="${i}" aria-label="Remove connection ${letter(i)}">×</button>
            <label class="c-lab"><span class="sr">Label for connection ${letter(i)}</span><input class="c-label" type="text" data-i="${i}" value="${esc(l.label)}" placeholder="Add a label"></label>
          </div>`;
        }).join('')}</div>` : '<p class="p-text">No connections yet.</p>'}
      <div class="c-actions">
        <button type="button" class="ix-link" data-act="save">Save diagram</button>
        <button type="button" class="ix-link" data-act="copy">Copy link</button>
        <button type="button" class="ix-link" data-act="clear">Clear all</button>
      </div>
      <span class="status" id="dStatus" role="status"></span>
      ${saved.length ? `<label class="c-saved"><span class="ix-head">Saved diagrams</span>
        <select class="sel-saved" id="dSaved"><option value="">Open a saved diagram…</option>${saved.map((d) => `<option value="${esc(d.id)}"${d.id === S.diagram.id ? ' selected' : ''}>${esc(d.name || 'Untitled diagram')} (${d.links.length})</option>`).join('')}</select></label>` : ''}
    `;
  }

  function renderHint() {
    // Only shown while previewing a dropped file, so it is clear the published data is not on screen.
    el.hint.textContent = S.source !== DATA_URL ? `Previewing ${S.source} (not saved; reload to go back)` : '';
  }

  /* ------------------------------------------------------------------ actions */
  function openTool(id, focus) {
    S.sel = id;
    renderPanel();
    paintState();
    history.replaceState(null, '', `#m=${encodeURIComponent(id)}`);
    if (focus) $('pTitle')?.focus({ preventScroll: true });
  }
  function closeTool() {
    S.sel = null;
    renderPanel();
    paintState();
    history.replaceState(null, '', location.pathname + location.search);
  }
  function setLit(ids) {
    S.lit = ids;
    renderPanel();
    paintState();
    history.replaceState(null, '', ids.length ? `#r=${ids.map(encodeURIComponent).join(',')}` : location.pathname + location.search);
  }
  const toggleLit = (id) => setLit(S.lit.includes(id) ? S.lit.filter((x) => x !== id) : [...S.lit, id]);
  function step(dir) {
    const i = S.tools.findIndex((t) => t.id === S.sel);
    const t = S.tools[(i + dir + S.tools.length) % S.tools.length];
    openTool(t.id);
  }
  function setMode(mode) {
    S.mode = mode;
    S.pick = null;
    el.explore.setAttribute('aria-pressed', String(mode === 'explore'));
    el.connect.setAttribute('aria-pressed', String(mode === 'connect'));
    el.literature.setAttribute('aria-pressed', String(mode === 'literature'));
    hideRubber();
    renderPanel();
    paintState();
    renderHint();
  }
  function persist() { store.set(LS.current, S.diagram); }
  function addLink(a, b) {
    if (a === b) return;
    const dup = S.diagram.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
    if (!dup) S.diagram.links.push({ a, b, label: '' });
    persist();
    renderLines();
  }
  function flashStatus(msg) { const s = $('dStatus'); if (s) s.textContent = msg; }

  function encodeDiagram() {
    const json = JSON.stringify({ n: S.diagram.name, l: validLinks().map((l) => [l.a, l.b, l.label]) });
    const bytes = new TextEncoder().encode(json);
    let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeDiagram(s) {
    try {
      const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
      const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      return { id: null, name: String(o.n || ''), links: (o.l || []).map(([a, b, label]) => ({ a, b, label: label || '' })) };
    } catch { return null; }
  }

  /* ------------------------------------------------------------------ tooltip */
  function showTip(dot) {
    const p = S.byPid[dot.dataset.pid];
    if (!p) return;
    el.tip.innerHTML = `<div class="tip-in"><div class="chips">${coupChip(p.coupling)}</div>
      <span class="tip-title">${esc(p.tool.name)}</span></div>`;
    el.tip.hidden = false;
    const ar = el.area.getBoundingClientRect(), dr = dot.getBoundingClientRect();
    const w = el.tip.offsetWidth, h = el.tip.offsetHeight;
    const cx = dr.left + dr.width / 2 - ar.left;
    const limitR = (el.app.classList.contains('panel-open') ? el.panel.getBoundingClientRect().left - ar.left : ar.width) - 8;
    const left = Math.max(8, Math.min(cx - w / 2, limitR - w));
    let top = dr.top - ar.top - h - 8;
    if (top < 80) top = dr.bottom - ar.top + 8;
    el.tip.style.left = `${left}px`;
    el.tip.style.top = `${top}px`;
  }
  function hideTip() { el.tip.hidden = true; }

  /* ------------------------------------------------------------------ zoom & pan */
  function applyZoom(animate) {
    const { s, tx, ty } = S.z;
    el.zoom.classList.toggle('animate', !!animate);
    el.zoom.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    el.zoom.style.setProperty('--inv', String(1 / s));
  }
  function clampZoom() {
    const w = el.square.clientWidth, h = el.square.clientHeight;
    S.z.s = Math.min(5, Math.max(1, S.z.s));
    S.z.tx = Math.min(0, Math.max(w - w * S.z.s, S.z.tx));
    S.z.ty = Math.min(0, Math.max(h - h * S.z.s, S.z.ty));
  }
  function zoomAt(factor, cx, cy, animate) {
    const s0 = S.z.s, s1 = Math.min(5, Math.max(1, s0 * factor));
    S.z.tx = cx - ((cx - S.z.tx) * s1) / s0;
    S.z.ty = cy - ((cy - S.z.ty) * s1) / s0;
    S.z.s = s1;
    clampZoom();
    applyZoom(animate);
    hideTip();
  }
  const zoomCentre = (factor) => zoomAt(factor, el.square.clientWidth / 2, el.square.clientHeight / 2, true);

  /* ------------------------------------------------------------------ rubber band (Connect mode) */
  function toUnits(e) {
    const r = el.zoom.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 1000, ((e.clientY - r.top) / r.height) * 1000];
  }
  function drawRubber(e) {
    const rb = $('rubber');
    if (!rb || !S.pick) return;
    const a = S.byPid[S.pick];
    const [x, y] = toUnits(e);
    rb.setAttribute('d', `M${f1(a.x)} ${f1(a.y)}L${f1(x)} ${f1(y)}`);
    rb.setAttribute('visibility', 'visible');
  }
  function hideRubber() { $('rubber')?.setAttribute('visibility', 'hidden'); }

  /* ------------------------------------------------------------------ events */
  function onDotClick(dot) {
    const p = S.byPid[dot.dataset.pid];
    if (S.mode === 'literature') toggleLit(p.tool.id);
    else if (S.mode === 'explore') {
      if (S.sel === p.tool.id) closeTool(); else openTool(p.tool.id);
    } else if (!S.pick) {
      S.pick = p.pid; renderPanel(); paintState();
    } else if (S.pick === p.pid) {
      S.pick = null; hideRubber(); renderPanel(); paintState();
    } else {
      addLink(S.pick, p.pid);
      S.pick = null; hideRubber(); renderPanel(); paintState();
    }
    if (!el.tip.hidden) showTip(dot);
  }
  function onBackground() {
    if (S.mode === 'connect') { if (S.pick) { S.pick = null; hideRubber(); renderPanel(); paintState(); } }
    else if (S.mode === 'literature') { if (S.lit.length) setLit([]); }
    else if (S.sel) closeTool();
  }

  // Drag to pan (when zoomed in), two fingers to pinch-zoom.
  let drag = null, suppressClick = false, pinch = null;
  const touches = new Map();
  const squarePos = (x, y) => { const r = el.square.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  el.square.addEventListener('pointerdown', (e) => {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
      drag = null; hideTip();
      return;
    }
    if (e.button !== 0 || e.target.closest('.dot, .link-hit')) return;
    drag = { x: e.clientX, y: e.clientY, tx: S.z.tx, ty: S.z.ty, moved: false, id: e.pointerId };
  });
  window.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const [mx, my] = squarePos((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (pinch.d > 0) zoomAt(d / pinch.d, mx, my, false);
      pinch.d = d; pinch.used = true;
      return;
    }
    if (drag && e.pointerId === drag.id) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 4 && S.z.s > 1) { drag.moved = true; el.app.classList.add('dragging'); hideTip(); }
      if (drag.moved) { S.z.tx = drag.tx + dx; S.z.ty = drag.ty + dy; clampZoom(); applyZoom(false); }
    }
    if (S.mode === 'connect' && S.pick) drawRubber(e);
  });
  const endPointer = (e) => {
    touches.delete(e.pointerId);
    if (drag?.moved || pinch?.used) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); }
    if (touches.size < 2) pinch = null;
    drag = null;
    el.app.classList.remove('dragging');
  };
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  el.square.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = el.square.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top, false);
  }, { passive: false });

  el.area.addEventListener('click', (e) => {
    // A panel button may have been re-rendered (and detached) by its own handler before this runs.
    if (suppressClick || !e.target.isConnected) return;
    const dot = e.target.closest('.dot');
    if (dot) { onDotClick(dot); return; }
    const hit = e.target.closest('.link-hit');
    if (hit) {
      if (S.mode !== 'connect') setMode('connect');
      const i = hit.dataset.link;
      const input = el.body.querySelector(`.c-label[data-i="${i}"]`);
      el.body.querySelectorAll('.c-row').forEach((r) => r.classList.toggle('flash', r.dataset.row === i));
      input?.focus();
      return;
    }
    if (e.target.closest('.panel, .seg, .tools, .notice')) return;
    onBackground();
  });

  el.dots.addEventListener('pointerover', (e) => {
    const dot = e.target.closest('.dot');
    if (!dot || drag?.moved) return;
    S.hover = S.byPid[dot.dataset.pid].tool.id; paintState(); showTip(dot);
  });
  el.dots.addEventListener('pointerout', (e) => {
    const dot = e.target.closest('.dot');
    if (!dot || (e.relatedTarget && dot.contains(e.relatedTarget))) return;
    S.hover = null; paintState(); hideTip();
  });
  el.dots.addEventListener('focusin', (e) => {
    const dot = e.target.closest('.dot');
    if (!dot) return;
    S.hover = S.byPid[dot.dataset.pid].tool.id; paintState(); showTip(dot);
  });
  el.dots.addEventListener('focusout', () => { S.hover = null; paintState(); hideTip(); });

  el.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'close') closeTool();
    else if (act === 'open') openTool(b.dataset.id);
    else if (act === 'lit-all') setLit([]);
    else if (act === 'lit-remove') setLit(S.lit.filter((id) => id !== b.dataset.id));
    else if (act === 'done') setMode('explore');
    else if (act === 'remove') {
      const gone = validLinks()[Number(b.dataset.i)];
      S.diagram.links = S.diagram.links.filter((l) => l !== gone);
      persist(); renderLines(); renderPanel();
    }
    else if (act === 'clear') {
      // Two-step confirm inside the panel (no browser dialogs).
      if (S.diagram.links.length && b.dataset.armed !== '1') {
        b.dataset.armed = '1'; b.textContent = 'Click to confirm';
        setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Clear all'; } }, 4000);
        return;
      }
      S.diagram = { id: null, name: '', links: [] }; persist(); renderLines(); renderPanel();
    } else if (act === 'save') {
      const saved = store.get(LS.saved, []);
      if (!S.diagram.id) S.diagram.id = Date.now().toString(36);
      const entry = { ...S.diagram, links: validLinks(), updated: new Date().toISOString() };
      const i = saved.findIndex((d) => d.id === entry.id);
      if (i >= 0) saved[i] = entry; else saved.unshift(entry);
      store.set(LS.saved, saved); persist(); renderPanel(); flashStatus('Saved in this browser.');
    } else if (act === 'copy') {
      const url = `${location.origin}${location.pathname}${location.search}#d=${encodeDiagram()}`;
      const done = () => flashStatus('Link copied.');
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done, () => { history.replaceState(null, '', url); flashStatus('Link is in the address bar.'); });
      else { history.replaceState(null, '', url); flashStatus('Link is in the address bar.'); }
    }
  });
  // Hovering a row of the index highlights its circles.
  el.body.addEventListener('pointerover', (e) => {
    const row = e.target.closest('.ix');
    if (row && S.hover !== row.dataset.id) { S.hover = row.dataset.id; paintState(); }
  });
  el.body.addEventListener('pointerout', (e) => {
    const row = e.target.closest('.ix');
    if (row && !(e.relatedTarget && row.contains(e.relatedTarget))) { S.hover = null; paintState(); }
  });

  /* ------------------------------------------------------------------ search */
  // Two or more characters match anywhere in a method's text; matches are highlighted like clicked circles.
  function runSearch() {
    const q = el.search.value.trim().toLowerCase();
    S.match = q.length >= 2 ? new Set(S.tools.filter((t) => t.text.includes(q)).map((t) => t.id)) : null;
    paintState();
    if (S.mode === 'explore' && !S.sel) renderPanel();
  }
  el.search.addEventListener('input', runSearch);
  el.search.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    el.search.value = ''; runSearch(); el.search.blur();
  });
  WIDE.addEventListener('change', renderPanel);

  el.body.addEventListener('input', (e) => {
    if (e.target.id === 'dName') { S.diagram.name = e.target.value; persist(); }
    if (e.target.classList.contains('c-label')) {
      const l = validLinks()[Number(e.target.dataset.i)];
      if (l) { l.label = e.target.value; persist(); el.lines.querySelector(`.link-hit[data-link="${e.target.dataset.i}"] title`).textContent = `Connection ${letter(Number(e.target.dataset.i))}${l.label ? ': ' + l.label : ''}`; }
    }
  });
  el.body.addEventListener('change', (e) => {
    if (e.target.id !== 'dSaved' || !e.target.value) return;
    const d = store.get(LS.saved, []).find((x) => x.id === e.target.value);
    if (d) { S.diagram = { id: d.id, name: d.name, links: d.links.map((l) => ({ ...l })) }; persist(); renderLines(); renderPanel(); }
  });

  el.explore.addEventListener('click', () => setMode('explore'));
  el.connect.addEventListener('click', () => setMode('connect'));
  el.literature.addEventListener('click', () => setMode('literature'));
  $('zoomIn').addEventListener('click', () => zoomCentre(1.5));
  $('zoomOut').addEventListener('click', () => zoomCentre(1 / 1.5));
  $('fullscreen').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (S.mode === 'connect' && S.pick) { S.pick = null; hideRubber(); renderPanel(); paintState(); }
    else if (S.mode === 'literature' && S.lit.length) setLit([]);
    else if (S.mode === 'explore' && S.sel) closeTool();
  });
  window.addEventListener('resize', () => { clampZoom(); applyZoom(false); hideTip(); });

  /* ------------------------------------------------------------------ drop a file to preview */
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { dragDepth++; el.drop.hidden = false; } });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) el.drop.hidden = true; });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault(); dragDepth = 0; el.drop.hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      let rows;
      if (/\.xlsx?$/i.test(file.name)) {
        await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
        const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
        rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
      } else rows = parseCSV(await file.text());
      const { tools, issues } = toTools(rows);
      if (!tools.length) throw new Error(issues.join(' ') || 'No tools found.');
      el.notice.hidden = true;
      setData(tools, issues, file.name);
    } catch (err) { showNotice(`Could not read ${esc(file.name)}: ${esc(err.message)}`); }
  });
  function loadScript(src) {
    if (window.XLSX) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Excel reader could not be loaded.')); document.head.appendChild(s); });
  }
  function showNotice(html) { el.notice.innerHTML = html; el.notice.hidden = false; }

  /* ------------------------------------------------------------------ start */
  el.base.innerHTML = baseMap();
  el.legend.innerHTML = Object.entries(INFERENCE).map(([k, v]) => `<div class="lg"><i class="lg-dot inf-${k}"></i><span><b>${v.label}</b> <span class="lg-text">${v.text}</span></span></div>`).join('');
  S.diagram = store.get(LS.current, S.diagram);
  if (!Array.isArray(S.diagram.links)) S.diagram = { id: null, name: '', links: [] };

  fetch(DATA_URL, { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); })
    .then((text) => {
      const { tools, issues } = toTools(parseCSV(text));
      setData(tools, issues, DATA_URL);
      const h = new URLSearchParams(location.hash.slice(1));
      if (h.get('d')) {
        const d = decodeDiagram(h.get('d'));
        if (d) { S.diagram = d; persist(); renderLines(); setMode('connect'); }
      } else if (h.get('m') && S.byId[h.get('m')]) openTool(h.get('m'));
      else if (h.has('r')) { setMode('literature'); setLit(h.get('r').split(',').filter((id) => S.byId[id])); }
    })
    .catch((err) => {
      renderHint();
      showNotice(`The map data (${esc(DATA_URL)}) could not be loaded: ${esc(err.message)}.<br>Open the site through a web server, not straight from the file, or drop a CSV or Excel file here to preview it.`);
    });
})();
