/* ==========================================================================
   netview.js: DRIFTS's own neural-network viewer (Inside DRIFTS page)
   --------------------------------------------------------------------------
   Loads models/*.tflite from this site, reads them with netview-parse.js and
   draws every layer as a node graph: skip connections get their own lane,
   click a layer for its shapes, weights and a plain-language explanation.

   Unpacking steps (DEQUANTIZE of the float16 weights) are folded into the
   layer that uses them, so the graph shows the 90 / 220 / 133 compute layers.
   Markup it expects: #nv (see index.html, section "explore").
   ========================================================================== */
(function () {
  'use strict';
  const root = document.getElementById('nv');
  if (!root || !window.parseTflite) return;

  const NETS = {
    face_detector: { file: 'models/face_detector.tflite', title: 'Face detector', step: 'Step 1',
      blurb: 'BlazeFace. A small, fast network that scans a 128×128 image and scores 896 candidate boxes. Built from blocks of depthwise + 1×1 convolutions with skip connections; pooling and padding shrink the image while adding channels.' },
    face_landmarks_detector: { file: 'models/face_landmarks_detector.tflite', title: 'Face landmarks', step: 'Step 2',
      blurb: 'The largest network. It takes a 256×256 crop of the face and outputs 1,434 numbers, the x, y, z of 478 points, plus a face-presence score. Same phone-friendly building blocks, with PReLU activations.' },
    face_blendshapes: { file: 'models/face_blendshapes.tflite', title: 'Blendshapes', step: 'Step 3',
      blurb: 'No image at all: it reads 146 of the face points (x, y) and outputs 52 expression scores, including eyeBlinkLeft and eyeBlinkRight (used by v7; v6 leaves this network off). It alternates normalization (mean, variance, square root) with transposes and 1×1 convolutions, so it mixes information across points and then across features.' }
  };

  // ---------- Op names, colours (category) and plain-language explanations ----------
  const CAT = {
    conv: ['CONV_2D', 'TRANSPOSE_CONV', 'FULLY_CONNECTED'],
    dw: ['DEPTHWISE_CONV_2D'],
    act: ['RELU', 'RELU6', 'PRELU', 'LOGISTIC', 'TANH', 'HARD_SWISH', 'LEAKY_RELU', 'GELU'],
    merge: ['ADD', 'CONCATENATION'],
    pool: ['MAX_POOL_2D', 'AVERAGE_POOL_2D', 'RESIZE_BILINEAR'],
    math: ['MUL', 'SUB', 'DIV', 'MEAN', 'SUM', 'SQRT', 'RSQRT', 'SQUARED_DIFFERENCE', 'NEG'],
    shape: ['PAD', 'RESHAPE', 'TRANSPOSE', 'STRIDED_SLICE', 'SQUEEZE', 'EXPAND_DIMS', 'GATHER', 'SLICE']
  };
  const CAT_LABEL = { conv: 'Convolution', dw: 'Depthwise conv', act: 'Activation', merge: 'Add / join', pool: 'Pooling', math: 'Arithmetic', shape: 'Reshape / pad', io: 'Input / output', other: 'Other' };
  const catOf = (t) => { for (const k in CAT) if (CAT[k].includes(t)) return k; return 'other'; };
  const NAME = {
    CONV_2D: 'Conv', DEPTHWISE_CONV_2D: 'Depthwise', RELU: 'ReLU', RELU6: 'ReLU6', PRELU: 'PReLU', LOGISTIC: 'Sigmoid',
    ADD: 'Add', MUL: 'Multiply', SUB: 'Subtract', DIV: 'Divide', MEAN: 'Mean', SUM: 'Sum', SQRT: 'Square root',
    RSQRT: '1 / √x', SQUARED_DIFFERENCE: 'Squared diff', NEG: 'Negate', MAX_POOL_2D: 'Max pool', AVERAGE_POOL_2D: 'Avg pool',
    PAD: 'Pad', RESHAPE: 'Reshape', TRANSPOSE: 'Transpose', STRIDED_SLICE: 'Slice', CONCATENATION: 'Concat',
    FULLY_CONNECTED: 'Dense', TANH: 'Tanh'
  };
  const ABOUT = {
    CONV_2D: 'A convolution. It slides small learned filters across the image; each filter produces one output channel by multiplying and adding the values under it.',
    CONV_1x1: 'A 1×1 convolution. It looks at one position at a time and mixes the channels there: a learned weighted sum of every input channel for each output channel.',
    DEPTHWISE_CONV_2D: 'A depthwise convolution filters each channel on its own, with no mixing between channels. It costs a fraction of a regular convolution, which is why phone-sized networks pair it with a 1×1 convolution.',
    RELU: 'Sets negative values to zero and keeps positive ones. This bend is what lets stacked layers learn more than a straight line.',
    PRELU: 'Like ReLU, but instead of zeroing negative values it scales them by a learned slope, one per channel.',
    LOGISTIC: 'The sigmoid function: squashes any number into 0–1, so it can be read as a probability or a score.',
    ADD: 'Adds two tensors element by element. Here it usually closes a skip connection: a block’s input is added back to its output, which makes deep networks easier to train.',
    CONCATENATION: 'Joins tensors end to end along one axis.',
    MAX_POOL_2D: 'Keeps the largest value in each small window, shrinking the image while keeping the strongest responses.',
    AVERAGE_POOL_2D: 'Averages each small window, shrinking the image.',
    PAD: 'Adds zeros around the edges, or extra channels, so two tensors line up before they are added.',
    RESHAPE: 'The same numbers in a different arrangement, for example a 16×16×… grid flattened into a list.',
    TRANSPOSE: 'Swaps axes, for example points ↔ features, so the next layer mixes along the other direction.',
    STRIDED_SLICE: 'Cuts out part of a tensor.',
    MEAN: 'Averages over an axis. Paired with subtract, squared difference and 1/√x it forms a normalization: values are re-centred and re-scaled.',
    SUB: 'Element-by-element subtraction.', MUL: 'Element-by-element multiplication (often a learned scale).', DIV: 'Element-by-element division.',
    SUM: 'Adds values along an axis.', SQRT: 'Square root of each value.', RSQRT: 'One over the square root of each value, the scaling step of a normalization.',
    SQUARED_DIFFERENCE: '(a − b)² for each value: how far each value is from the mean, used to measure variance.', NEG: 'Flips the sign of each value.'
  };

  // ---------- Helpers ----------
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => n.toLocaleString('en-US');
  const count = (shape) => shape.reduce((a, b) => a * b, 1);
  const dims = (shape) => (shape.length > 1 && shape[0] === 1 ? shape.slice(1) : shape).join('×') || 'scalar';
  const kb = (b) => b > 1e6 ? (b / 1048576).toFixed(2) + ' MB' : Math.round(b / 1024) + ' KB';
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

  // ---------- Build a drawable graph from the parsed model ----------
  function buildGraph(m) {
    const T = m.tensors;
    const isConst = T.map((t) => t.constant);
    const source = {};                                   // folded tensor -> stored tensor (e.g. float16)
    m.ops.forEach((op) => {
      const ins = op.inputs.filter((i) => i >= 0);
      if (ins.length && ins.every((i) => isConst[i])) {
        op.folded = true;
        op.outputs.forEach((o) => { isConst[o] = true; source[o] = source[ins[0]] != null ? source[ins[0]] : ins[0]; });
      }
    });
    const stored = (i) => (source[i] != null ? source[i] : i);

    const nodes = [];
    const producer = {};
    const outSet = new Set(m.outputs);
    m.inputs.forEach((t) => { const n = { id: nodes.length, kind: 'input', type: 'INPUT', cat: 'io', inT: [], wT: [], outT: [t] }; producer[t] = n.id; nodes.push(n); });
    m.ops.forEach((op, idx) => {
      if (op.folded) return;
      const inT = [], wT = [];
      op.inputs.forEach((i) => { if (i < 0) return; (isConst[i] ? wT : inT).push(i); });
      const n = { id: nodes.length, kind: 'op', opIndex: idx, type: op.type, cat: catOf(op.type), options: op.options, inT, wT, outT: op.outputs.slice() };
      op.outputs.forEach((o) => { producer[o] = n.id; });
      nodes.push(n);
      op.outputs.forEach((o) => {
        if (outSet.has(o)) nodes.push({ id: nodes.length, kind: 'output', type: 'OUTPUT', cat: 'io', inT: [o], wT: [], outT: [] });
      });
    });

    // remaining consumers of each data tensor
    const consumers = {};
    nodes.forEach((n) => n.inT.forEach((t) => { consumers[t] = (consumers[t] || 0) + 1; }));

    // Lane layout (like a git history graph): a tensor keeps its lane until its last consumer.
    const lanes = [];
    const tLane = {};
    const firstFree = () => { let i = lanes.indexOf(null); if (i < 0) { i = lanes.length; lanes.push(null); } return i; };
    let maxLane = 0;
    nodes.forEach((n, row) => {
      n.row = row;
      let lane = -1;
      n.inT.forEach((t) => { if (consumers[t] === 1 && tLane[t] != null && (lane < 0 || tLane[t] < lane)) lane = tLane[t]; });
      n.inT.forEach((t) => { consumers[t]--; if (consumers[t] === 0 && tLane[t] != null) lanes[tLane[t]] = null; });
      if (lane < 0) lane = firstFree();
      n.lane = lane;
      let first = true;
      n.outT.forEach((t) => {
        if (!(consumers[t] > 0)) return;   // no consumers: nothing to route
        const l = first && lanes[lane] === null ? lane : firstFree();
        lanes[l] = t; tLane[t] = l; first = false;
      });
      maxLane = Math.max(maxLane, lane, lanes.length - 1);
    });

    // Edges: one per (tensor, consumer)
    const edges = [];
    nodes.forEach((n) => n.inT.forEach((t) => { if (producer[t] != null) edges.push({ t, from: producer[t], to: n.id, lane: tLane[t] != null ? tLane[t] : nodes[producer[t]].lane }); }));

    // Stats
    let weights = 0;
    const storedSeen = new Set();
    T.forEach((t, i) => { if (t.constant && /^float/.test(t.type) && !storedSeen.has(i)) { storedSeen.add(i); weights += count(t.shape); } });
    const mix = {};
    nodes.forEach((n) => { if (n.kind === 'op') mix[n.cat] = (mix[n.cat] || 0) + 1; });
    const layers = nodes.filter((n) => n.kind === 'op').length;
    return { m, T, nodes, edges, lanes: maxLane + 1, stored, weights, mix, layers };
  }

  // Learned weights = float constants. Integer constants (axes, target shapes, paddings) are settings.
  const isLearned = (g, t) => /^float/.test(g.T[g.stored(t)].type);
  const learned = (g, n) => n.kind === 'op' ? n.wT.reduce((a, w) => a + (isLearned(g, w) ? count(g.T[w].shape) : 0), 0) : 0;

  // ---------- Node text ----------
  function kernelOf(g, n) {
    const w = n.wT[0] != null ? g.T[n.wT[0]].shape : null;
    if (!w || w.length !== 4) return null;
    return [w[1], w[2]];
  }
  function nodeLabel(g, n) {
    if (n.kind === 'input') return 'Input';
    if (n.kind === 'output') return 'Output';
    let s = NAME[n.type] || n.type.toLowerCase().replace(/_/g, ' ');
    const k = (n.type === 'CONV_2D' || n.type === 'DEPTHWISE_CONV_2D') ? kernelOf(g, n) : null;
    if (k) s += ' ' + k[0] + '×' + k[1];
    if (n.type === 'MAX_POOL_2D' || n.type === 'AVERAGE_POOL_2D') s += ' ' + n.options.filter.join('×');
    const st = n.options && n.options.stride;
    if (st && (st[0] > 1 || st[1] > 1)) s += ' /' + st[0];
    if (n.options && n.options.activation && n.options.activation !== 'none') s += ' + ' + n.options.activation;
    return s;
  }
  const nodeShape = (g, n) => dims(g.T[n.kind === 'output' ? n.inT[0] : n.outT[0]].shape);
  function aboutOf(g, n) {
    if (n.kind === 'input') return 'What the network receives. ' + (g.T[n.outT[0]].shape.length === 4 ? 'An image: height × width × 3 colour channels (red, green, blue).' : 'A list of numbers.');
    if (n.kind === 'output') return 'What the network hands back to MediaPipe, which turns it into boxes, points or scores.';
    const k = kernelOf(g, n);
    if (n.type === 'CONV_2D' && k && k[0] === 1 && k[1] === 1) return ABOUT.CONV_1x1;
    return ABOUT[n.type] || '';
  }

  // ---------- Viewer UI ----------
  root.innerHTML = '';
  const tabs = el('div', 'nv-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Choose a network');
  Object.keys(NETS).forEach((key) => {
    const b = el('button', 'nv-tab', '<span class="nv-step">' + NETS[key].step + '</span>' + NETS[key].title);
    b.type = 'button'; b.dataset.net = key; b.setAttribute('role', 'tab');
    tabs.appendChild(b);
  });
  const over = el('div', 'nv-over');
  const main = el('div', 'nv-main');
  const graphBox = el('div', 'nv-graph'); graphBox.tabIndex = -1;
  const tools = el('div', 'nv-tools',
    '<button type="button" data-z="-" aria-label="Zoom out">−</button><button type="button" data-z="fit">Fit</button><button type="button" data-z="+" aria-label="Zoom in">+</button>');
  const canvasWrap = el('div', 'nv-canvas');
  graphBox.append(tools, canvasWrap);
  const side = el('aside', 'nv-side'); side.setAttribute('aria-live', 'polite');
  main.append(graphBox, side);
  const legend = el('div', 'nv-legend');
  root.append(tabs, over, legend, main);

  const cache = {};
  let cur = null, zoom = 1, selected = null, nodeEls = [], edgeEls = [];

  async function load(key) {
    tabs.querySelectorAll('.nv-tab').forEach((b) => { const on = b.dataset.net === key; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    if (!cache[key]) {
      over.innerHTML = '<div class="nv-loading">Reading ' + esc(NETS[key].file.split('/').pop()) + '…</div>';
      canvasWrap.innerHTML = ''; side.innerHTML = '';
      try {
        const res = await fetch(NETS[key].file);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const buf = await res.arrayBuffer();
        const g = buildGraph(window.parseTflite(buf));
        g.bytes = buf.byteLength;
        cache[key] = g;
      } catch (e) {
        over.innerHTML = '<div class="nv-loading">Could not read the model file (' + esc(e.message) + ').</div>';
        return;
      }
    }
    cur = { key, g: cache[key] };
    selected = null;
    renderOverview();
    renderGraph();
    showNode(null);
  }

  function renderOverview() {
    const g = cur.g, net = NETS[cur.key];
    const ins = g.m.inputs.map((t) => dims(g.T[t].shape)).join(', ');
    const outs = g.m.outputs.map((t) => dims(g.T[t].shape)).join(' + ');
    const total = g.layers;
    const order = ['conv', 'dw', 'act', 'merge', 'pool', 'math', 'shape', 'other'];
    const bar = order.filter((c) => g.mix[c]).map((c) => '<span class="nv-seg c-' + c + '" style="flex:' + g.mix[c] + '" title="' + CAT_LABEL[c] + ': ' + g.mix[c] + '"></span>').join('');
    const keys = order.filter((c) => g.mix[c]).map((c) => '<span class="nv-key"><i class="c-' + c + '"></i>' + CAT_LABEL[c] + ' <b>' + g.mix[c] + '</b></span>').join('');

    // Resolution ladder for image networks: consecutive layers grouped by output height × width
    let ladder = '';
    const stages = [];
    g.nodes.forEach((n) => {
      if (n.kind !== 'op') return;
      const s = g.T[n.outT[0]].shape;
      if (s.length !== 4) return;
      const key = s[1] + '×' + s[2];
      const st = stages.find((x) => x.key === key);      // one rung per size (output heads revisit sizes)
      if (st) { st.n++; st.ch = Math.max(st.ch, s[3]); }
      else stages.push({ key, h: s[1], ch: s[3], n: 1, first: n.id });
    });
    stages.sort((a, b) => b.h - a.h);
    if (stages.length > 2) {
      const maxH = Math.max(...stages.map((s) => s.h));
      ladder = '<div class="nv-ladder" aria-label="Image size through the network">' + stages.map((s) => {
        const side = Math.max(10, Math.round(46 * Math.sqrt(s.h / maxH)));
        return '<button type="button" class="nv-rung" data-jump="' + s.first + '" title="Jump to the first ' + s.key + ' layer">' +
          '<span class="nv-sq" style="width:' + side + 'px;height:' + side + 'px"></span>' +
          '<b>' + s.key + '</b><span>up to ' + s.ch + ' ch · ' + s.n + ' layer' + (s.n === 1 ? '' : 's') + '</span></button>';
      }).join('<span class="nv-arrow" aria-hidden="true">→</span>') + '</div>';
    }

    over.innerHTML =
      '<p class="nv-blurb">' + esc(net.blurb) + '</p>' +
      '<div class="nv-stats">' +
        '<div><span>Input</span><b>' + esc(ins) + '</b></div>' +
        '<div><span>Output</span><b>' + esc(outs) + '</b></div>' +
        '<div><span>Layers</span><b>' + total + '</b></div>' +
        '<div><span>Learned weights</span><b>' + fmt(g.weights) + '</b></div>' +
        '<div><span>File</span><b>' + kb(g.bytes) + '</b></div>' +
      '</div>' +
      '<div class="nv-mix">' + bar + '</div><div class="nv-keys">' + keys + '</div>' +
      (ladder ? '<div class="nv-sub">Image size through the network <span>(click to jump)</span></div>' + ladder : '');
    over.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => { const id = Number(b.dataset.jump); showNode(id); scrollToNode(id); }));
  }

  // Geometry
  let G = null;
  function geometry() {
    const narrow = root.clientWidth < 640;
    return { boxW: narrow ? 150 : 184, boxH: 38, rowH: 52, laneGap: narrow ? 164 : 204, pad: 18 };
  }
  const nx = (lane) => G.pad + lane * G.laneGap + G.boxW / 2;
  const ny = (row) => G.pad + row * G.rowH + G.boxH / 2;

  function edgePath(e) {
    const a = cur.g.nodes[e.from], b = cur.g.nodes[e.to];
    const x1 = nx(a.lane), y1 = ny(a.row) + G.boxH / 2;
    const x2 = nx(b.lane), y2 = ny(b.row) - G.boxH / 2;
    const xl = nx(e.lane);
    const r = 8;
    const pts = [[x1, y1]];
    const ya = y1 + (G.rowH - G.boxH) / 2;          // just below the producer
    const yb = y2 - (G.rowH - G.boxH) / 2;          // just above the consumer
    if (x1 !== xl) { pts.push([x1, ya], [xl, ya]); }
    if (xl !== x2) { pts.push([xl, yb], [x2, yb]); }
    pts.push([x2, y2]);
    // orthogonal path with rounded corners
    let d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i - 1], [cx, cy] = pts[i], [qx, qy] = pts[i + 1];
      const d1 = Math.min(r, Math.hypot(cx - px, cy - py) / 2), d2 = Math.min(r, Math.hypot(qx - cx, qy - cy) / 2);
      const ux = Math.sign(cx - px), uy = Math.sign(cy - py), vx = Math.sign(qx - cx), vy = Math.sign(qy - cy);
      d += ' L' + (cx - ux * d1) + ' ' + (cy - uy * d1) + ' Q' + cx + ' ' + cy + ' ' + (cx + vx * d2) + ' ' + (cy + vy * d2);
    }
    d += ' L' + pts[pts.length - 1][0] + ' ' + pts[pts.length - 1][1];
    return d;
  }

  function renderGraph() {
    G = geometry();
    const g = cur.g;
    const W = G.pad * 2 + (g.lanes - 1) * G.laneGap + G.boxW;
    const H = G.pad * 2 + (g.nodes.length - 1) * G.rowH + G.boxH;
    const s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': NETS[cur.key].title + ' network graph, ' + g.layers + ' layers' });
    s.dataset.w = W; s.dataset.h = H;
    s.appendChild(svg('defs', {})).innerHTML = '<marker id="nv-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" class="nv-arrowhead"/></marker>';
    const ge = svg('g', { class: 'nv-edges' }), gn = svg('g', { class: 'nv-nodes' });
    s.append(ge, gn);
    edgeEls = g.edges.map((e) => { const p = svg('path', { d: edgePath(e), class: 'nv-edge', 'marker-end': 'url(#nv-arrow)' }); ge.appendChild(p); return p; });
    nodeEls = g.nodes.map((n) => {
      const x = nx(n.lane) - G.boxW / 2, y = ny(n.row) - G.boxH / 2;
      const grp = svg('g', { class: 'nv-node c-' + n.cat + (n.kind !== 'op' ? ' io' : ''), transform: 'translate(' + x + ' ' + y + ')', tabindex: '0', role: 'button' });
      const label = nodeLabel(g, n), shape = nodeShape(g, n);
      grp.setAttribute('aria-label', label + ', output ' + shape);
      grp.appendChild(svg('rect', { class: 'nv-box', width: G.boxW, height: G.boxH, rx: 6 }));
      grp.appendChild(svg('rect', { class: 'nv-stripe', width: 4, height: G.boxH, rx: 2 }));
      const t1 = svg('text', { x: 12, y: 16, class: 'nv-t1' }); t1.textContent = label.length > 24 ? label.slice(0, 23) + '…' : label;
      const nw = learned(g, n);
      const t2 = svg('text', { x: 12, y: 30, class: 'nv-t2' }); t2.textContent = shape + (nw ? '  ·  ' + fmt(nw) + ' w' : '');
      grp.append(t1, t2);
      grp.addEventListener('click', () => showNode(n.id));
      grp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); showNode(n.id); }
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          const next = n.id + (ev.key === 'ArrowDown' ? 1 : -1);
          if (next >= 0 && next < g.nodes.length) { showNode(next); scrollToNode(next); nodeEls[next].focus({ preventScroll: true }); }
        }
      });
      gn.appendChild(grp);
      return grp;
    });
    canvasWrap.innerHTML = '';
    canvasWrap.appendChild(s);
    setZoom('fit');
    graphBox.scrollTop = 0;
    renderLegend();
  }

  function renderLegend() {
    const g = cur.g;
    const cats = ['io', 'conv', 'dw', 'act', 'merge', 'pool', 'math', 'shape', 'other'].filter((c) => c === 'io' || g.mix[c]);
    legend.innerHTML = cats.map((c) => '<span class="nv-key"><i class="c-' + c + '"></i>' + CAT_LABEL[c] + '</span>').join('') +
      '<span class="nv-hint">Click a layer for details · ↑ ↓ to step through · side lanes are skip connections</span>';
  }

  function setZoom(z) {
    const s = canvasWrap.querySelector('svg'); if (!s) return;
    const W = Number(s.dataset.w), H = Number(s.dataset.h);
    // "Fit" fits the width, but never shrinks text below readable size (scroll sideways instead)
    const fit = Math.max(0.8, Math.min(1.1, (graphBox.clientWidth - 24) / W));
    zoom = z === 'fit' ? fit : z === '+' ? Math.min(2, zoom * 1.25) : z === '-' ? Math.max(0.25, zoom / 1.25) : z;
    s.setAttribute('width', Math.round(W * zoom));
    s.setAttribute('height', Math.round(H * zoom));
  }
  tools.addEventListener('click', (e) => { const b = e.target.closest('[data-z]'); if (b) setZoom(b.dataset.z); });

  function scrollToNode(id) {
    const n = cur.g.nodes[id];
    const y = (ny(n.row)) * zoom - graphBox.clientHeight / 2;
    const x = nx(n.lane) * zoom - graphBox.clientWidth / 2;
    graphBox.scrollTo({ top: Math.max(0, y), left: Math.max(0, x), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function tensorRow(t, role) {
    const g = cur.g, T = g.T[t], st = g.T[g.stored(t)];
    const stored = st !== T ? ' <em>stored as ' + st.type + '</em>' : ' <em>' + T.type + '</em>';
    return '<tr><td>' + role + '</td><td class="mono">' + esc(dims(T.shape)) + '</td><td class="mono num">' + (T.constant || st.constant ? fmt(count(T.shape)) : '') + '</td></tr>' +
      '<tr class="nv-tname"><td colspan="3">' + esc(T.name || '(unnamed)') + stored + '</td></tr>';
  }

  function showNode(id) {
    nodeEls.forEach((e) => e.classList.remove('sel'));
    edgeEls.forEach((e) => e.classList.remove('hot'));
    const g = cur && cur.g;
    if (!g) return;
    if (id == null) {
      selected = null;
      side.innerHTML = '<div class="nv-side-head"><span class="nv-tagline">' + esc(NETS[cur.key].step) + '</span><h3>' + esc(NETS[cur.key].title) + '</h3></div>' +
        '<p>Each box is one layer, top to bottom in the order the phone runs them. The second line is the size of what the layer produces' +
        ' and how many learned weights it holds (<b>w</b>).</p><p>When a line leaves the main column and rejoins later, that’s a skip connection: the block’s input is carried around it and added back.</p>' +
        '<p class="nv-muted">Pick any layer to see its inputs, weights and what it does.</p>';
      return;
    }
    selected = id;
    const n = g.nodes[id];
    nodeEls[id].classList.add('sel');
    g.edges.forEach((e, i) => { if (e.from === id || e.to === id) edgeEls[i].classList.add('hot'); });
    const wCount = learned(g, n);
    let rows = '';
    n.inT.forEach((t) => { rows += tensorRow(t, 'in'); });
    n.wT.forEach((t, i) => {
      const role = !isLearned(g, t) ? 'setting' : n.type === 'PRELU' ? 'slope' : (n.type === 'CONV_2D' || n.type === 'DEPTHWISE_CONV_2D' || n.type === 'FULLY_CONNECTED') ? (i === 0 ? 'filters' : 'bias') : 'weight';
      rows += tensorRow(t, role);
    });
    if (n.kind !== 'output') n.outT.forEach((t) => { rows += tensorRow(t, 'out'); });
    let opts = '';
    if (n.options) {
      const o = n.options, parts = [];
      if (o.stride) parts.push('stride ' + o.stride.join('×'));
      if (o.padding) parts.push('padding ' + o.padding);
      if (o.filter) parts.push('window ' + o.filter.join('×'));
      if (o.multiplier && o.multiplier !== 1) parts.push('multiplier ' + o.multiplier);
      if (o.dilation && (o.dilation[0] > 1 || o.dilation[1] > 1)) parts.push('dilation ' + o.dilation.join('×'));
      if (o.activation && o.activation !== 'none') parts.push('then ' + o.activation);
      if (o.axis != null) parts.push('axis ' + o.axis);
      if (parts.length) opts = '<div class="nv-opts">' + parts.map((p) => '<span>' + esc(p) + '</span>').join('') + '</div>';
    }
    // where in the network
    const order = g.nodes.filter((x) => x.kind === 'op').indexOf(n);
    side.innerHTML =
      '<div class="nv-side-head"><span class="nv-tagline c-' + n.cat + '"><i></i>' + esc(CAT_LABEL[n.cat]) + (order >= 0 ? ' · layer ' + (order + 1) + ' of ' + g.layers : '') + '</span>' +
      '<h3>' + esc(nodeLabel(g, n)) + '</h3><div class="nv-muted mono" style="font-size:.78rem">' + esc(n.kind === 'op' ? n.type : n.kind) + '</div></div>' +
      '<p>' + esc(aboutOf(g, n)) + '</p>' + opts +
      (wCount ? '<div class="nv-wcount"><b>' + fmt(wCount) + '</b> learned weights in this layer</div>' : '') +
      '<table class="nv-io"><thead><tr><th></th><th>shape</th><th class="num">values</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="nv-nav"><button type="button" data-step="-1">↑ Previous</button><button type="button" data-step="1">Next ↓</button></div>';
    side.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      const next = id + Number(b.dataset.step);
      if (next >= 0 && next < g.nodes.length) { showNode(next); scrollToNode(next); }
    }));
  }

  tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-net]'); if (b) load(b.dataset.net); });
  let resizeT = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => { if (!cur) return; const was = selected; const narrowNow = root.clientWidth < 640; if ((G.boxW === 150) !== narrowNow) { renderGraph(); showNode(was); } else setZoom('fit'); }, 150);
  });

  // Only read a model once the section is close to the screen
  const first = 'face_detector';
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((ents) => { if (ents.some((x) => x.isIntersecting)) { io.disconnect(); load(first); } }, { rootMargin: '600px 0px' });
    io.observe(root);
  } else load(first);

  window.__netview = { load, buildGraph, get cur() { return cur; } };
})();
