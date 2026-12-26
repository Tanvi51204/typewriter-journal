// Draws the typewriter as a loose pen sketch: wobbly double outlines, colour
// that doesn't quite meet the lines, and a bit of hatching.

const NS = 'http://www.w3.org/2000/svg';
const INK = '#590a1c';
const BUTTER = '#fcea9c';
const SHADE = '#e3c55f';
const PAPER = '#fffdf6';

function pen(parent, seed) {
  let state = seed;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  function add(tag, attributes) {
    const el = document.createElementNS(NS, tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    parent.append(el);
    return el;
  }

  // Points every few pixels along a shape, so there's something to wobble.
  function resample(points, closed) {
    const all = closed ? [...points, points[0]] : points;
    const out = [all[0]];
    for (let i = 1; i < all.length; i++) {
      const [x0, y0] = all[i - 1];
      const [x1, y1] = all[i];
      const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 7));
      for (let s = 1; s <= steps; s++) out.push([x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps]);
    }
    return out;
  }

  function wobble(points, amount) {
    const [a, b, c, d] = [random() * 7, random() * 7, random() * 7, random() * 7];
    return points.map(([x, y], i) => [
      x + amount * (Math.sin(i / 6 + a) + 0.5 * Math.sin(i / 2.3 + b)),
      y + amount * (Math.sin(i / 7 + c) + 0.5 * Math.sin(i / 2.7 + d)),
    ]);
  }

  const path = (points) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`;

  function stroke(points, { closed = false, width = 2, color = INK, amount = 0.9, passes = 2 } = {}) {
    const dense = resample(points, closed);
    for (let i = 0; i < passes; i++) {
      // A closed shape is overrun a little, the way a hand finishes a loop.
      const line = closed ? [...dense, ...dense.slice(1, 3)] : dense;
      add('path', {
        d: path(wobble(line, amount)), fill: 'none', stroke: color,
        'stroke-width': i ? width * 0.6 : width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      });
    }
  }

  function fill(points, color, dx = 3, dy = 2) {
    add('path', { d: `${path(wobble(resample(points, true), 0.8))}Z`, fill: color, transform: `translate(${dx} ${dy})` });
  }

  // Slanted strokes kept inside a shape.
  function hatch(points, { gap = 8, color = INK, width = 1.1, slope = 1 } = {}) {
    const lean = ([x, y]) => x + y * slope;
    const values = points.map(lean);
    for (let v = Math.min(...values) + gap / 2; v < Math.max(...values); v += gap * (0.8 + random() * 0.4)) {
      const hits = [];
      points.forEach((p, i) => {
        const q = points[(i + 1) % points.length];
        const [m, n] = [lean(p) - v, lean(q) - v];
        if (m < 0 !== n < 0) {
          const t = m / (m - n);
          hits.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      });
      hits.sort((a, b) => a[1] - b[1]);
      for (let i = 0; i + 1 < hits.length; i += 2) stroke([hits[i], hits[i + 1]], { width, color, amount: 0.6, passes: 1 });
    }
  }

  function shape(points, color, options = {}) {
    if (color) fill(points, color, options.dx, options.dy);
    stroke(points, { ...options, closed: true });
  }

  return { add, stroke, fill, hatch, shape };
}

function ellipse(cx, cy, rx, ry = rx, from = 0, to = Math.PI * 2) {
  const count = Math.max(10, Math.ceil(((rx + ry) * (to - from)) / 14));
  const whole = to - from > 6.28;
  return Array.from({ length: whole ? count : count + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / count;
    return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
  });
}

// A polygon with rounded corners. Each point may carry its own radius.
function soft(points, radius) {
  const out = [];
  points.forEach(([x, y, own], i) => {
    const before = points[(i + points.length - 1) % points.length];
    const after = points[(i + 1) % points.length];
    const toward = ([px, py]) => {
      const length = Math.hypot(px - x, py - y);
      const t = Math.min(own ?? radius, length / 2) / length;
      return [x + (px - x) * t, y + (py - y) * t];
    };
    const a = toward(before);
    const b = toward(after);
    for (let t = 0; t <= 1; t += 0.2) {
      out.push([
        (1 - t) ** 2 * a[0] + 2 * t * (1 - t) * x + t * t * b[0],
        (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * y + t * t * b[1],
      ]);
    }
  });
  return out;
}

const box = (x, y, w, h, r = 6) => soft([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], r);

function begin(svg, width, height) {
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.replaceChildren();
}

function spool(p, x, y, r) {
  p.shape(ellipse(x, y, r, r * 0.8), PAPER);
  p.stroke(ellipse(x, y, r * 0.68, r * 0.53), { closed: true, width: 1.3, passes: 1 });
  p.shape(ellipse(x, y, r * 0.22, r * 0.18), INK, { dx: 0, dy: 0 });
  for (let i = 0; i < 3; i++) {
    const a = 0.6 + (i * Math.PI * 2) / 3;
    p.stroke([[x + r * 0.28 * Math.cos(a), y + r * 0.22 * Math.sin(a)], [x + r * 0.6 * Math.cos(a), y + r * 0.47 * Math.sin(a)]], { width: 1.3, passes: 1 });
  }
}

// The half-round well where the type bars rest.
function typeBars(p, cx, base, rx, ry) {
  const well = ellipse(cx, base, rx, ry, Math.PI, Math.PI * 2);
  p.shape(well, PAPER, { dx: 1, dy: 1 });
  p.stroke(ellipse(cx, base, rx * 0.32, ry * 0.34, Math.PI, Math.PI * 2), { width: 1.6 });
  const bars = Math.round(rx / 6.5);
  for (let i = 1; i < bars; i++) {
    const a = Math.PI + (Math.PI * i) / bars;
    p.stroke([[cx + rx * 0.34 * Math.cos(a), base + ry * 0.36 * Math.sin(a)], [cx + rx * 0.88 * Math.cos(a), base + ry * 0.86 * Math.sin(a)]], { width: 1.4, passes: 1, amount: 0.5 });
  }
}

function roller(p, x, y, w, h, knob) {
  if (knob) {
    for (const side of [x - knob, x + w]) {
      const k = box(side, y + h * 0.08, knob, h * 0.84, 5);
      p.shape(k, SHADE, { dx: 1, dy: 1 });
      for (let i = 1; i < 5; i++) p.stroke([[side + 3, y + h * (0.08 + i * 0.17)], [side + knob - 3, y + h * (0.08 + i * 0.17)]], { width: 1.1, passes: 1, amount: 0.4 });
    }
  }
  const body = box(x, y, w, h, 7);
  p.shape(body, INK, { dx: 0, dy: 0 });
  p.stroke([[x + 12, y + h * 0.24], [x + w * 0.62, y + h * 0.24]], { color: BUTTER, width: 1.6, passes: 1 });
  p.stroke([[x + w * 0.66, y + h * 0.24], [x + w * 0.72, y + h * 0.24]], { color: BUTTER, width: 1.6, passes: 1 });
}

function lever(p, x, y, size) {
  p.stroke([[x, y], [x - size * 0.5, y - size * 0.25], [x - size * 0.8, y - size * 0.7], [x - size, y - size * 1.25]], { width: 4.5 });
  p.shape(ellipse(x - size * 1.02, y - size * 1.36, size * 0.17, size * 0.22), BUTTER, { dx: 1, dy: 1 });
}

// The roller on the writing page, drawn to the width of the paper.
export function drawPlaten(svg, width, knobs) {
  const pad = 70;
  begin(svg, width + pad * 2, 90);
  svg.setAttribute('width', width + pad * 2);
  svg.setAttribute('height', 90);
  const p = pen(svg, 11);
  if (knobs) lever(p, pad - 14, 58, 32);
  roller(p, pad, 46, width, 40, knobs ? 24 : 0);
}

// The body on the writing page. Its keys are real buttons laid on top.
export function drawBody(svg, width, height, keysTop) {
  begin(svg, width, height);
  const p = pen(svg, 5);
  const edge = Math.min(24, width * 0.03);
  const hood = soft([[edge * 2.6, 16, 34], [width - edge * 2.6, 16, 34], [width - edge, keysTop + 4, 4], [edge, keysTop + 4, 4]], 8);
  const base = soft([[edge * 0.9, keysTop, 12], [width - edge * 0.9, keysTop, 12], [width - 5, height + 30, 4], [5, height + 30, 4]], 8);
  p.shape(base, BUTTER, { width: 2.6 });
  p.hatch([[width - edge * 2.4, keysTop + 14], [width - edge * 1.3, keysTop + 14], [width - 14, height], [width - edge * 2, height]], { color: INK, gap: 11 });
  p.shape(hood, BUTTER, { width: 2.6, dx: 2, dy: -1 });
  p.hatch([[edge * 1.8, keysTop - 13], [width - edge * 1.8, keysTop - 13], [width - edge * 1.4, keysTop], [edge * 1.4, keysTop]], { gap: 9 });
  const r = Math.min(29, width * 0.062);
  spool(p, width * 0.17, 52, r);
  spool(p, width * 0.83, 52, r);
  const reach = Math.min(128, width * 0.2);
  typeBars(p, width / 2, keysTop - 14, reach, keysTop - 30);
}

export function drawKey(svg, seed, wide) {
  const width = wide ? 330 : 50;
  begin(svg, width, 50);
  const p = pen(svg, seed);
  const face = wide ? box(4, 6, 320, 32, 15) : ellipse(24, 22, 19, 18);
  const side = wide ? box(4, 12, 320, 32, 15) : ellipse(24, 28, 19, 18);
  p.shape(side, SHADE, { dx: 0, dy: 0, width: 1.8 });
  p.shape(face, PAPER, { dx: 0, dy: 0, width: 2 });
}

// The whole machine, for the landing page.
export function drawTypewriter(svg, message) {
  begin(svg, 600, 470);
  const p = pen(svg, 23);

  p.fill(ellipse(304, 446, 268, 13), 'rgb(89 10 28 / .16)', 0, 0);
  const paper = p.add('g', { class: 'sheet' });
  const q = pen(paper, 8);
  q.shape(soft([[166, 14], [436, 10], [434, 236], [168, 236]], 3), PAPER, { width: 2.2 });
  if (message === '+') {
    q.stroke([[301, 62], [300, 150]], { width: 7, amount: 1.2 });
    q.stroke([[257, 106], [345, 105]], { width: 7, amount: 1.2 });
  } else {
    [58, 84, 110].forEach((y, i) => q.stroke([[198, y], [i === 2 ? 320 : 402, y]], { width: 2, passes: 1, amount: 1.4 }));
    q.add('text', { x: 301, y: 166, 'text-anchor': 'middle', 'font-size': 32, fill: INK }).textContent = message;
  }

  lever(p, 76, 214, 38);
  roller(p, 88, 196, 424, 42, 26);
  const hood = soft([[108, 226, 26], [492, 226, 26], [520, 316, 6], [80, 316, 6]], 8);
  const base = soft([[78, 312, 14], [522, 312, 14], [568, 440, 24], [32, 440, 24]], 8);
  p.shape(base, BUTTER, { width: 2.8, dx: 4, dy: 3 });
  p.hatch([[498, 326], [517, 326], [554, 424], [524, 424]], { gap: 9 });
  p.shape(hood, BUTTER, { width: 2.8, dx: 3, dy: 0 });
  p.hatch([[96, 304], [504, 304], [508, 314], [92, 314]], { gap: 8 });
  spool(p, 154, 266, 28);
  spool(p, 446, 266, 28);
  typeBars(p, 300, 304, 92, 64);

  [[340, 10, 112], [368, 10, 103], [396, 9, 114]].forEach(([y, count, start]) => {
    const gap = (600 - start * 2) / (count - 1);
    for (let i = 0; i < count; i++) {
      p.shape(ellipse(start + gap * i, y + 4, 13, 9.5), INK, { dx: 0, dy: 0, width: 1.2 });
      p.shape(ellipse(start + gap * i, y, 13, 10), PAPER, { dx: 0, dy: 0, width: 1.7 });
    }
  });
  p.shape(box(192, 416, 216, 15, 7), PAPER, { dx: 0, dy: 0, width: 1.8 });
  p.shape(box(70, 441, 44, 9, 3), INK, { dx: 0, dy: 0 });
  p.shape(box(486, 441, 44, 9, 3), INK, { dx: 0, dy: 0 });
}

function daisy(p, x, y, r, petals) {
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + 0.2;
    p.shape(ellipse(x + Math.cos(a) * r * 0.68, y + Math.sin(a) * r * 0.68, r * 0.34), petals, { dx: 1, dy: 1, width: 1.8, amount: 0.6, passes: 1 });
  }
  p.shape(ellipse(x, y, r * 0.36), SHADE, { dx: 0, dy: 0 });
}

// Each thing on the desk is drawn from its own bottom left corner.
const things = {
  mug(p) {
    p.stroke(ellipse(76, -48, 24, 26), { closed: true, width: 7 });
    p.shape(soft([[0, -92], [72, -92], [66, 0, 14], [6, 0, 14]], 3), PAPER, { width: 2.4 });
    p.shape(ellipse(36, -92, 36, 9), INK, { dx: 0, dy: 0 });
    p.hatch([[50, -76], [66, -76], [60, -8], [46, -8]], { gap: 9 });
    [14, 36, 58].forEach((x, i) => p.stroke(Array.from({ length: 9 }, (_, k) => [x + Math.sin(k * 0.9 + i) * 5, -110 - k * 6]), { passes: 1 }));
  },
  letters(p) {
    [[14, -18], [23, -31], [16, -45]].forEach(([x, y], i) => p.shape(
      [[x, y], [x + 168, y - 3], [x + 184, y + 15], [x - 14, y + 18]], i === 1 ? BUTTER : PAPER, { width: 2.2, dx: 0, dy: 0 }));
    p.stroke([[16, -45], [106, -32], [184, -48]], { width: 1.8, passes: 1 });
  },
  pencil(p) {
    p.shape([[26, -14], [176, -40], [179, -26], [29, 0]], BUTTER, { width: 2.2, dx: 0, dy: 0 });
    p.shape([[26, -14], [29, 0], [0, -3]], PAPER, { dx: 0, dy: 0 });
    p.shape([[176, -40], [194, -42], [197, -28], [179, -26]], INK, { dx: 0, dy: 0 });
  },
  vase(p) {
    p.stroke([[38, -66], [44, -116], [40, -158]], { width: 3.5 });
    p.stroke([[32, -66], [18, -106], [4, -132]], { width: 3.5 });
    p.shape(soft([[8, -74], [60, -74], [68, 0, 18], [0, 0, 18]], 6), '#86bbe8', { width: 2.4 });
    p.hatch([[44, -62], [58, -62], [62, -8], [46, -8]], { gap: 9 });
    daisy(p, 40, -166, 32, PAPER);
    daisy(p, 0, -140, 24, BUTTER);
  },
};

things.books = (p) => {
  let y = 0;
  for (const [x, w, h, cover, band] of [[4, 150, 26, INK, BUTTER], [14, 128, 22, BUTTER, INK], [0, 140, 24, PAPER, INK]]) {
    y -= h;
    p.shape(box(x, y, w, h, 4), cover, { dx: 0, dy: 0, width: 2.4 });
    for (const at of [x + 14, x + w - 16]) p.stroke([[at, y + 2], [at, y + h - 2]], { width: 1.6, passes: 1, color: band });
  }
};

function wood(p, width, height, edge, grain = INK) {
  p.shape([[-30, edge + 4], [width + 30, edge - 4], [width + 30, height + 30], [-30, height + 30]], SHADE, { dx: 0, dy: 0, width: 3 });
  for (let y = edge + 46, i = 0; y < height; y += 50, i++) {
    p.stroke(Array.from({ length: Math.ceil(width / 45) + 2 }, (_, k) => [k * 45 - 10, y + Math.sin(k * 0.5 + i * 2) * 5]), { width: 1.2, passes: 1, color: grain });
  }
}

function stand(p, placed) {
  placed.forEach(({ thing, x, y, scale }, i) => {
    const group = p.add('g', { class: thing, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale.toFixed(3)})` });
    things[thing](pen(group, 40 + i));
  });
}

// My pages: a string for every row of pages, and the desk below them.
export function drawLines(svg, { width, height, edge, strings, placed }) {
  begin(svg, width, height);
  const p = pen(svg, 19);
  // Small print sits on this desk, so its grain is fainter.
  wood(p, width, height, edge, '#cba93f');
  for (const at of strings) {
    p.stroke(Array.from({ length: 41 }, (_, i) => [(i * width) / 40, at((i * width) / 40)]), { width: 2.4 });
  }
  stand(p, placed);
}

// Pegs go on their own sheet, in front of the pages.
export function drawPegs(svg, { width, height, pegs }) {
  begin(svg, width, height);
  pegs.forEach(({ x, y, empty }, i) => {
    const p = pen(svg, 50 + i);
    p.shape(box(x - 7, y - 14, 14, 38, 3), empty ? PAPER : BUTTER, { dx: 0, dy: 0 });
    p.stroke([[x - 7, y + 2], [x + 7, y + 2]], { passes: 1 });
  });
}

// The desk behind the landing page. `edge` is where the desk starts, `placed`
// says where each thing stands.
export function drawDesk(svg, { width, height, edge, placed }) {
  begin(svg, width, height);
  const p = pen(svg, 31);
  wood(p, width, height, edge);
  stand(p, placed);
}
