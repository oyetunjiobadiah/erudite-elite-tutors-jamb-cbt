"use client";
/**
 * Diagram.jsx — universal JAMB-style diagram renderer.
 *
 * Usage:  <Diagram data={question.diagram} />
 *   data = { type: "venn2", ...params }
 *
 * - Every diagram is inline SVG (or an HTML table for accounts/tables): black on white,
 *   scales to the card width on phones, never loads external files (except type "image").
 * - Unknown type or bad params -> a small "Diagram: <type>" box. It never crashes the exam.
 * - To add a new type: write a function `(d, ctx) => <JSX>` and add it to REGISTRY at the bottom.
 *
 * Common params accepted by most types:
 *   title   : caption shown under the diagram
 *   width   : max display width in px (default 420)
 *   labels  : for labelled biology/apparatus diagrams:
 *             "names" (default) | "letters" (A, B, C...) | "roman" (I, II, III...) | "none"
 *             | { partKey: "X", ... } custom text per part (others hidden)
 *
 * Text in labels may use simple maths: x^2, H_2O, \theta, \alpha, \pi, \lambda, \Omega, \degree.
 *
 * TYPE CATALOGUE (params in brackets; all optional unless marked *)
 *  SETS      venn2 [a,b,both,neither,labelA,labelB,U,shade[]]   shade codes: "a","b","ab","none"
 *            venn3 [onlyA,onlyB,onlyC,ab,bc,ac,center|abc,neither,labelA..C,shade[]] codes add "c","ac","bc","abc"
 *            venn4 [regions{code:value},labels[4],shade[]]
 *            (venn2/3/4 also accept regions:{ "a":5,"ab":3,... })
 *  GRAPHS    graph / plot / coordinate [xRange,yRange,grid,xLabel,yLabel,curves[],points[],segments[],
 *              polygons[],vlines[],hlines[],label, legacy: draws old diagonal line if nothing given]
 *              curve: {fn:"x^2-2x-3"} or {kind:"linear",m,c} {kind:"quadratic",a,b,c} {points:[[x,y]..]}
 *                     + label, dashed, domain:[a,b]
 *              line:  {a,b,c}  meaning ax+by=c (handles vertical lines), dashed, label
 *            motion [kind:"v-t"|"s-t"|"a-t", points*[[t,v]..], shade, xLabel,yLabel, dropLines]
 *            bar-chart [data*[{label,value}], yLabel, xLabel, horizontal]
 *            histogram [data*[{label,value}] or bins:[[lo,hi,freq]..], xLabel, yLabel]
 *            pie-chart [data*[{label,value}|{label,angle}], showAngles, showPercent]
 *            line-chart / frequency-polygon / ogive [data*[{label|x, value|y}], xLabel,yLabel]
 *            number-line [min,max,step,points[{x,closed,label}],ranges[{from,to,closedFrom,closedTo}]]
 *  GEOMETRY  triangle / right-triangle [vertices{A:[x,y]..}|kind, names[3], sides[3], angles[3],
 *              rightAt, altitude, legacy base/height/hyp/angle]
 *            polygon [sides|points[[x,y]..], names[], sideLabels[], angleLabels[], diagonals[[i,j]]]
 *            quadrilateral [kind:"square"|"rectangle"|"parallelogram"|"rhombus"|"trapezium"|"kite", + polygon params]
 *            circle [radius,centre,points[{name,angle}|{name,at:[x,y]}],segments[["A","B"]],tangentAt,
 *              angleMarks[{at,from,to,text}],shadeSegment,label]
 *            sector [angle*,radius,label,shade,showArc]
 *            parallel-lines [angle,labels{1..8 or a..h}]
 *            bearing [points[{name,bearing,distance}], from]
 *            cube cuboid cylinder cone sphere hemisphere prism pyramid frustum [l,w,h,r,slant labels]
 *            earth / globe [parallels[lat..], meridians[long..], points[{name,lat,long}] (N +, S -, E +, W -),
 *              arcs[["P","Q"]] (bold route), centre (central meridian), showCentre, showEquator, showGreenwich, label]
 *            vector / forces (legacy forces[{angle,label}]) or vectors[{from,to,label}]
 *  PHYSICS   inclined-plane [angle,mass,showForces,labels] pulley [kind,load,effort,wheels]
 *            spring [load,extension,kind] pendulum [length,angle,bob] lever / moments [length,pivot,loads[]]
 *            mirror [kind:"concave"|"convex"|"plane", u,f,h, hideImage]
 *            lens [kind:"converging"|"diverging", u,f,h, hideImage]
 *            optical-prism [dispersion, angleLabel] refraction [kind:"boundary"|"block", i, n, media[]]
 *            circuit [top[],bottom[],right[],left[]]   components: cell battery resistor rheostat bulb
 *              ammeter voltmeter galvanometer switch(open) capacitor inductor diode fuse wire
 *              {type:"parallel",branches:[[...],[...]]}; any component may have label & voltmeter:true
 *            wave (legacy), transverse-wave, longitudinal-wave, standing-wave
 *  CHEMISTRY bohr [symbol,electrons|shells[],protons,neutrons]
 *            periodic-table [periods,elements[{period,group,label}],showSymbols]
 *            dot-cross [molecule:"H2O"|"NH3"|"CH4"|"CO2"|"N2"|"O2"|"Cl2"|"HCl"|"H2"|"NaCl"|"MgO"|"CaCl2"]
 *            molecule-shape [shape:"linear"|"bent"|"trigonal-planar"|"tetrahedral"|"trigonal-pyramidal"|"octahedral", center, atom, angle]
 *            electrolysis titration distillation gas-collection [method] energy-profile [kind,catalyst] rate-graph [curves]
 *  BIOLOGY   animal-cell plant-cell heart digestive-system kidney nephron neuron flower leaf-section dna
 *            food-chain [organisms*[]] food-web [levels*[[..]], links*[[from,to]]] ecological-pyramid [levels*[{label,value}], kind]
 *  ECON/GEO  demand-supply [shift,showEquilibrium] ppc [points[]] compass [points:8|16] contour [kind,heights[]]
 *            climate-graph [rainfall*[12],temperature*[12]] map [features[],scale]
 *  ACCOUNTS  t-account [title,debit[],credit[]] trial-balance [rows[{account,debit,credit}]] table [headers,rows,caption,horizontal,rowHeaders]
 *  OTHER     generic [width,height,shapes[],labels[]] image [src,alt]
 */
import React from "react";

/* ===================================================================== */
/* 1. SHARED HELPERS                                                      */
/* ===================================================================== */

const INK = "#111";
const FONT = "Arial, Helvetica, sans-serif";
const num = (v, d = 0) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(+v) ? +v : d);
const arr = (v) => (Array.isArray(v) ? v : []);
const rad = (deg) => (deg * Math.PI) / 180;
const fmtN = (n) => (Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : String(+n.toFixed(2)));
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"];

const GREEK = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", epsilon: "ε", theta: "θ", lambda: "λ",
  mu: "μ", pi: "π", rho: "ρ", sigma: "σ", Sigma: "Σ", phi: "φ", omega: "ω", Omega: "Ω", degree: "°",
  circ: "°", times: "×", div: "÷", pm: "±", leq: "≤", geq: "≥", neq: "≠", infty: "∞", cup: "∪", cap: "∩",
  rightarrow: "→", to: "→", sqrt: "√", ohm: "Ω", angle: "∠", triangle: "△", approx: "≈",
};

/**
 * Lbl — SVG text that understands x^2, H_2O, x^{2+} and \theta style Greek names.
 * Props: x, y, children(string), size, anchor ("start"|"middle"|"end"), bold, italic, fill
 */
function Lbl({ x, y, children, size = 11, anchor = "middle", bold, italic, fill = INK, baseline = "middle", rotate }) {
  if (children === null || children === undefined || children === "") return null;
  let s = (Array.isArray(children) ? children.join("") : String(children)).replace(/\$/g, "");
  s = s.replace(/\\([A-Za-z]+)/g, (m, w) => GREEK[w] ?? w);
  const parts = [];
  const re = /([_^])(\{[^{}]*\}|[^\s{}])/g;
  let last = 0, m, k = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) parts.push(<tspan key={k++}>{s.slice(last, m.index)}</tspan>);
    const body = m[2].startsWith("{") ? m[2].slice(1, -1) : m[2];
    const up = m[1] === "^";
    parts.push(<tspan key={k++} dy={up ? -size * 0.4 : size * 0.3} fontSize={size * 0.7}>{body}</tspan>);
    parts.push(<tspan key={k++} dy={up ? size * 0.4 : -size * 0.3}>{"​"}</tspan>);
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push(<tspan key={k++}>{s.slice(last)}</tspan>);
  return (
    <text x={x} y={y} fontSize={size} fontFamily={FONT} textAnchor={anchor} dominantBaseline={baseline}
      fontWeight={bold ? "bold" : "normal"} fontStyle={italic ? "italic" : "normal"} fill={fill}
      stroke="#fff" strokeWidth={size * 0.28} strokeLinejoin="round" paintOrder="stroke"
      transform={rotate ? `rotate(${rotate} ${x} ${y})` : undefined}>
      {parts}
    </text>
  );
}

/** Arrowhead marker definitions; use markerEnd={`url(#${ctx.id}-ah)`} */
function Defs({ id }) {
  return (
    <defs>
      <marker id={`${id}-ah`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 z" fill={INK} />
      </marker>
      <marker id={`${id}-ahs`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 z" fill={INK} />
      </marker>
      <pattern id={`${id}-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="#fff" />
        <line x1="0" y1="0" x2="0" y2="6" stroke={INK} strokeWidth="1.4" />
      </pattern>
      <pattern id={`${id}-dots`} width="5" height="5" patternUnits="userSpaceOnUse">
        <circle cx="2.5" cy="2.5" r="0.9" fill={INK} />
      </pattern>
    </defs>
  );
}

/** Svg frame: responsive, white background, optional caption. */
function Svg({ ctx, w = 300, h = 200, children, d }) {
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label={(d && (d.title || d.type)) || "diagram"}
      style={{ display: "block", maxWidth: "100%", height: "auto", background: "#fff" }}
      fontFamily={FONT}>
      <Defs id={ctx.id} />
      {children}
    </svg>
  );
}

const line = (x1, y1, x2, y2, p = {}) => {
  const { key, ...rest } = p;
  return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke={INK} strokeWidth={1.4} {...rest} />;
};
const dash = { strokeDasharray: "4 3" };

/** Arrow from (x1,y1) to (x2,y2) */
function Arrow({ ctx, x1, y1, x2, y2, w = 1.5, small, dashed, both }) {
  return (
    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={INK} strokeWidth={w}
      markerEnd={`url(#${ctx.id}-${small ? "ahs" : "ah"})`}
      markerStart={both ? `url(#${ctx.id}-${small ? "ahs" : "ah"})` : undefined}
      strokeDasharray={dashed ? "4 3" : undefined} />
  );
}

/** Small arc used to mark an angle at (cx,cy) from angle a1 to a2 (degrees, maths convention, y up). */
function AngleArc({ cx, cy, a1, a2, r = 16, text, textR, size = 10, right }) {
  if (right) {
    // right-angle square between directions a1 and a2
    const s = 8;
    const u = [Math.cos(rad(a1)), -Math.sin(rad(a1))], v = [Math.cos(rad(a2)), -Math.sin(rad(a2))];
    const p = (a, b) => `${cx + a[0] * s + b[0] * s},${cy + a[1] * s + b[1] * s}`;
    return <polyline points={`${cx + u[0] * s},${cy + u[1] * s} ${p(u, v)} ${cx + v[0] * s},${cy + v[1] * s}`} fill="none" stroke={INK} strokeWidth="1.1" />;
  }
  let sweep = ((a2 - a1) % 360 + 360) % 360;
  const x1 = cx + r * Math.cos(rad(a1)), y1 = cy - r * Math.sin(rad(a1));
  const x2 = cx + r * Math.cos(rad(a1 + sweep)), y2 = cy - r * Math.sin(rad(a1 + sweep));
  const mid = a1 + sweep / 2, tr = textR ?? r + 9;
  return (
    <g>
      <path d={`M${x1},${y1} A${r},${r} 0 ${sweep > 180 ? 1 : 0} 0 ${x2},${y2}`} fill="none" stroke={INK} strokeWidth="1.1" />
      {text != null && <Lbl x={cx + tr * Math.cos(rad(mid))} y={cy - tr * Math.sin(rad(mid))} size={size}>{text}</Lbl>}
    </g>
  );
}

/** Angle (degrees, maths convention) of the vector from p to q in SVG coords (y down). */
const dirDeg = (p, q) => (Math.atan2(-(q[1] - p[1]), q[0] - p[0]) * 180) / Math.PI;

/** Resolve a part label for labelled diagrams (biology / apparatus). */
function partText(d, key, name, index) {
  const L = d.labels;
  if (L && typeof L === "object" && !Array.isArray(L)) return L[key] ?? "";
  if (L === "none" || L === false) return "";
  if (L === "letters") return String.fromCharCode(65 + index);
  if (L === "roman") return ROMAN[index] || String(index + 1);
  if (L === "numbers") return String(index + 1);
  return name;
}

/** Draws leader lines + labels for a parts list [{key,name,at:[x,y],label:[x,y],anchor}].
 *  The text box is kept inside the frame and the leader line stops at the edge of the text. */
function Parts({ d, parts, size = 9.5, W = 300 }) {
  return (
    <g>
      {parts.map((p, i) => {
        const t = partText(d, p.key, p.name, i);
        if (!t) return null;
        let [lx, ly] = p.label;
        const tw = String(t).length * size * 0.55;
        // text box left edge
        let left = p.anchor === "end" ? lx - tw : p.anchor === "middle" ? lx - tw / 2 : lx;
        left = Math.max(2, Math.min(W - 2 - tw, left));
        const right = left + tw;
        let ex, ey = ly;
        if (p.anchor === "middle") { ex = Math.max(left, Math.min(right, p.at[0])); ey = ly + (p.at[1] < ly ? -7 : 7); }
        else if (p.at[0] <= left) ex = left - 2;
        else if (p.at[0] >= right) ex = right + 2;
        else { ex = p.at[0]; ey = ly + (p.at[1] < ly ? -7 : 7); }
        return (
          <g key={p.key}>
            <line x1={p.at[0]} y1={p.at[1]} x2={ex} y2={ey} stroke={INK} strokeWidth="0.8" />
            <circle cx={p.at[0]} cy={p.at[1]} r="1.2" fill={INK} />
            <Lbl x={left} y={ly} size={size} anchor="start">{t}</Lbl>
          </g>
        );
      })}
    </g>
  );
}

/* ---------------------------------------------------------------------- */
/* Safe maths expression parser for graph curves: "2x^2 - 3x + sin(x)/2"   */
/* (no eval). Supports + - * / ^, implicit multiplication, functions,      */
/* pi, e, abs(), sqrt(), log() base 10, ln(), exp().                        */
/* ---------------------------------------------------------------------- */
const FN = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, ln: Math.log,
  log: Math.log10, exp: Math.exp, sind: (x) => Math.sin(rad(x)), cosd: (x) => Math.cos(rad(x)), tand: (x) => Math.tan(rad(x)),
};
const exprCache = new Map();
function compileExpr(src) {
  if (exprCache.has(src)) return exprCache.get(src);
  const s = String(src).replace(/\s+/g, "").replace(/\*\*/g, "^").replace(/\\/g, "");
  let i = 0;
  const peek = () => s[i];
  function parseExpr() {
    let node = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = s[i++]; const r = parseTerm(); const l = node;
      node = op === "+" ? (x) => l(x) + r(x) : (x) => l(x) - r(x);
    }
    return node;
  }
  function startsFactor(c) { return c && /[0-9.a-zA-Z(πθ]/.test(c); }
  function parseTerm() {
    let node = parseUnary();
    for (;;) {
      const c = peek();
      if (c === "*" || c === "/") {
        i++; const r = parseUnary(); const l = node;
        node = c === "*" ? (x) => l(x) * r(x) : (x) => l(x) / r(x);
      } else if (startsFactor(c)) {
        const r = parsePow(); const l = node; node = (x) => l(x) * r(x); // implicit multiply: 2x, 3(x+1)
      } else break;
    }
    return node;
  }
  function parseUnary() {
    if (peek() === "-") { i++; const f = parseUnary(); return (x) => -f(x); }
    if (peek() === "+") { i++; return parseUnary(); }
    return parsePow();
  }
  function parsePow() {
    const base = parseAtom();
    if (peek() === "^") { i++; const e = parseUnary(); return (x) => Math.pow(base(x), e(x)); }
    return base;
  }
  function parseAtom() {
    const c = peek();
    if (c === "(" || c === "{") {
      i++; const e = parseExpr(); if (peek() === ")" || peek() === "}") i++; return e;
    }
    const n = /^[0-9]*\.?[0-9]+/.exec(s.slice(i));
    if (n) { i += n[0].length; const v = parseFloat(n[0]); return () => v; }
    const w = /^[a-zA-Zπθ]+/.exec(s.slice(i));
    if (w) {
      let word = w[0];
      // longest known prefix: function / constant / variable
      for (const f of Object.keys(FN).sort((a, b) => b.length - a.length)) {
        if (word.startsWith(f) && (s[i + f.length] === "(" || word.length > f.length)) {
          i += f.length; const arg = parseUnary(); const fn = FN[f]; return (x) => fn(arg(x));
        }
      }
      if (word.startsWith("pi")) { i += 2; return () => Math.PI; }
      if (word[0] === "π") { i += 1; return () => Math.PI; }
      if (word[0] === "e") { i += 1; return () => Math.E; }
      if (word[0] === "x" || word[0] === "t" || word[0] === "θ") { i += 1; return (x) => x; }
      throw new Error("Unknown symbol " + word);
    }
    throw new Error("Bad expression");
  }
  const f = parseExpr();
  if (i < s.length) throw new Error("Unexpected " + s.slice(i));
  exprCache.set(src, f);
  return f;
}

/* ===================================================================== */
/* 2. SETS — Venn diagrams (2, 3, 4 sets) with region values + shading    */
/* ===================================================================== */
/* Region codes: letters of the sets a point is inside, e.g. "a", "ab", "abc"; "none" = outside all. */

function insideShape(s, x, y) {
  const c = Math.cos(rad(s.rot || 0)), sn = Math.sin(rad(s.rot || 0));
  const dx = x - s.cx, dy = y - s.cy;
  const u = dx * c + dy * sn, v = -dx * sn + dy * c;
  return (u * u) / (s.rx * s.rx) + (v * v) / (s.ry * s.ry) <= 1;
}

/** Approximate "visual centre" of each region by grid sampling (works for any circles/ellipses). */
function regionCentres(shapes, box) {
  const acc = {};
  for (let x = box.x + 2; x < box.x + box.w; x += 3) {
    for (let y = box.y + 2; y < box.y + box.h; y += 3) {
      let code = "";
      shapes.forEach((s, k) => { if (insideShape(s, x, y)) code += "abcd"[k]; });
      code = code || "none";
      (acc[code] = acc[code] || []).push([x, y]);
    }
  }
  const out = {};
  for (const [code, pts] of Object.entries(acc)) {
    // pick the sample point furthest from region edges (approx: closest to the mean, among interior points)
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    let best = pts[0], bd = Infinity;
    for (const p of pts) { const dd = (p[0] - mx) ** 2 + (p[1] - my) ** 2; if (dd < bd) { bd = dd; best = p; } }
    out[code] = code === "none" ? [box.x + box.w - 16, box.y + box.h - 12] : best;
  }
  return out;
}

const ShapeEl = ({ s, ...p }) => <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} transform={s.rot ? `rotate(${s.rot} ${s.cx} ${s.cy})` : undefined} {...p} />;

function VennEngine({ d, ctx, shapes, names, regions, box, h }) {
  const centres = regionCentres(shapes, box);
  const shade = arr(d.shade).map((c) => String(c).toLowerCase());
  const letters = "abcd";
  return (
    <Svg ctx={ctx} w={300} h={h} d={d}>
      <defs>
        {shapes.map((s, k) => (
          <clipPath id={`${ctx.id}-clip${k}`} key={k}><ShapeEl s={s} /></clipPath>
        ))}
        {shade.map((code) => {
          const inc = code === "none" ? "" : code;
          return (
            <mask id={`${ctx.id}-m-${code}`} key={code}>
              <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="#fff" />
              {shapes.map((s, k) => (!inc.includes(letters[k]) ? <ShapeEl key={k} s={s} fill="#000" /> : null))}
            </mask>
          );
        })}
      </defs>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="#fff" stroke={INK} strokeWidth="1.5" />
      {/* shaded regions: intersection of included sets (nested clips) minus excluded sets (mask) */}
      {shade.map((code) => {
        const inc = code === "none" ? [] : code.split("").map((ch) => letters.indexOf(ch)).filter((k) => k >= 0 && k < shapes.length);
        let el = <rect x={box.x} y={box.y} width={box.w} height={box.h} fill={`url(#${ctx.id}-hatch)`} mask={`url(#${ctx.id}-m-${code})`} />;
        inc.forEach((k) => { el = <g clipPath={`url(#${ctx.id}-clip${k})`}>{el}</g>; });
        return <g key={code}>{el}</g>;
      })}
      {shapes.map((s, k) => <ShapeEl key={k} s={s} fill="none" stroke={INK} strokeWidth="1.6" />)}
      {shapes.map((s, k) => (
        <Lbl key={k} x={s.lx} y={s.ly} size={13} bold italic>{names[k]}</Lbl>
      ))}
      <Lbl x={box.x + 8} y={box.y + 11} size={12} bold italic anchor="start">{d.U ?? d.universal ?? "U"}</Lbl>
      {Object.entries(regions).map(([code, v]) => {
        const c = centres[code];
        if (!c || v === undefined || v === null || v === "") return null;
        return <Lbl key={code} x={c[0]} y={c[1]} size={12} bold>{v}</Lbl>;
      })}
    </Svg>
  );
}

function normRegions(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    const code = k === "none" || k === "neither" || k === "outside" ? "none" : k.toLowerCase().split("").sort().join("");
    out[code] = v;
  }
  return out;
}

function Venn2(d, ctx) {
  const regions = normRegions({ a: d.a, b: d.b, ab: d.both, none: d.neither, ...(d.regions || {}) });
  const shapes = [
    { cx: 115, cy: 95, rx: 62, ry: 62, lx: 75, ly: 22 },
    { cx: 185, cy: 95, rx: 62, ry: 62, lx: 225, ly: 22 },
  ];
  return <VennEngine d={d} ctx={ctx} shapes={shapes} names={[d.labelA || "A", d.labelB || "B"]} regions={regions} box={{ x: 8, y: 6, w: 284, h: 182 }} h={194} />;
}

function Venn3(d, ctx) {
  const regions = normRegions({
    a: d.onlyA, b: d.onlyB, c: d.onlyC, ab: d.ab, bc: d.bc, ac: d.ac,
    abc: d.center ?? d.centre ?? d.abc, none: d.neither, ...(d.regions || {}),
  });
  const shapes = [
    { cx: 120, cy: 82, rx: 56, ry: 56, lx: 62, ly: 28 },
    { cx: 180, cy: 82, rx: 56, ry: 56, lx: 238, ly: 28 },
    { cx: 150, cy: 132, rx: 56, ry: 56, lx: 222, ly: 186 },
  ];
  return <VennEngine d={d} ctx={ctx} shapes={shapes} names={[d.labelA || "A", d.labelB || "B", d.labelC || "C"]} regions={regions} box={{ x: 8, y: 6, w: 284, h: 192 }} h={204} />;
}

function Venn4(d, ctx) {
  const shapes = [
    { cx: 125, cy: 120, rx: 95, ry: 45, rot: 45, lx: 40, ly: 40 },
    { cx: 150, cy: 100, rx: 95, ry: 45, rot: 45, lx: 92, ly: 15 },
    { cx: 150, cy: 100, rx: 95, ry: 45, rot: -45, lx: 208, ly: 15 },
    { cx: 175, cy: 120, rx: 95, ry: 45, rot: -45, lx: 260, ly: 40 },
  ];
  const n = arr(d.labels).length ? d.labels : ["A", "B", "C", "D"];
  return <VennEngine d={d} ctx={ctx} shapes={shapes} names={n} regions={normRegions(d.regions)} box={{ x: 6, y: 6, w: 288, h: 210 }} h={222} />;
}

/* ===================================================================== */
/* 3. COORDINATE PLOT ENGINE (graphs, lines, curves, regions, motion...)  */
/* ===================================================================== */

function niceStep(range, target = 8) {
  const raw = range / target, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

/**
 * Plot — shared engine.
 * opts: xRange [min,max], yRange, grid, ticks (true), xLabel, yLabel, curves[], lines[], points[],
 *       segments[], polygons[], vlines[], hlines[], areaUnder {points}, origin label, noNumbers
 */
function Plot(d, ctx, extra = {}) {
  const o = { ...d, ...extra };
  const W = 300, H = o.height || 210;
  const padL = 34, padR = 22, padT = 16, padB = 30;
  let [x0, x1] = arr(o.xRange).length === 2 ? o.xRange.map(Number) : [-5, 5];
  let [y0, y1] = arr(o.yRange).length === 2 ? o.yRange.map(Number) : [null, null];
  const curves = arr(o.curves).map((c) => {
    if (c.points) return { ...c, pts: c.points.map((p) => [num(p[0]), num(p[1])]) };
    let fn;
    try {
      if (c.fn) fn = compileExpr(c.fn);
      else if (c.kind === "linear") fn = (x) => num(c.m, 1) * x + num(c.c);
      else if (c.kind === "quadratic") fn = (x) => num(c.a, 1) * x * x + num(c.b) * x + num(c.c);
      else if (c.kind === "cubic") fn = (x) => num(c.a, 1) * x ** 3 + num(c.b) * x * x + num(c.c) * x + num(c.d);
      else if (c.kind === "sine") fn = (x) => num(c.amp, 1) * Math.sin(rad(num(c.freq, 1) * x + num(c.phase)));
      else if (c.kind === "cosine") fn = (x) => num(c.amp, 1) * Math.cos(rad(num(c.freq, 1) * x + num(c.phase)));
      else if (c.kind === "exp") fn = (x) => num(c.a, 1) * Math.pow(num(c.base, 2), x);
    } catch { fn = null; }
    if (!fn) return { ...c, pts: [] };
    const [a, b] = arr(c.domain).length === 2 ? c.domain.map(Number) : [x0, x1];
    const pts = [];
    for (let k = 0; k <= 200; k++) { const x = a + ((b - a) * k) / 200; const y = fn(x); pts.push([x, isFinite(y) ? y : NaN]); }
    return { ...c, pts };
  });
  if (y0 === null) {
    const ys = curves.flatMap((c) => c.pts.map((p) => p[1])).concat(arr(o.points).map((p) => num(p[1] ?? p.y))).filter(isFinite);
    if (ys.length) { y0 = Math.min(0, ...ys); y1 = Math.max(0, ...ys); const m = (y1 - y0) * 0.1 || 1; y0 -= y0 < 0 ? m : 0; y1 += m; }
    else { y0 = -5; y1 = 5; }
  }
  const X = (x) => padL + ((x - x0) / (x1 - x0)) * (W - padL - padR);
  const Y = (y) => padT + ((y1 - y) / (y1 - y0)) * (H - padT - padB);
  const ax = Math.min(Math.max(0, x0), x1), ay = Math.min(Math.max(0, y0), y1); // axis positions
  const xs = num(o.xStep) || niceStep(x1 - x0, 7), ys = num(o.yStep) || niceStep(y1 - y0, 6);
  const ticksX = [], ticksY = [];
  for (let v = Math.ceil(x0 / xs) * xs; v <= x1 + 1e-9; v += xs) ticksX.push(+v.toFixed(6));
  for (let v = Math.ceil(y0 / ys) * ys; v <= y1 + 1e-9; v += ys) ticksY.push(+v.toFixed(6));
  const clipId = `${ctx.id}-plotclip`;
  const path = (pts) => {
    let dd = "", pen = false;
    for (const [x, y] of pts) {
      if (!isFinite(y) || y > y1 + (y1 - y0) * 2 || y < y0 - (y1 - y0) * 2) { pen = false; continue; }
      dd += `${pen ? "L" : "M"}${X(x).toFixed(1)},${Y(y).toFixed(1)} `; pen = true;
    }
    return dd;
  };
  // straight lines ax+by=c across the window
  const linePts = (L) => {
    const a = num(L.a), b = num(L.b), c = num(L.c);
    if (Math.abs(b) < 1e-12) { const x = c / a; return [[x, y0 - 1], [x, y1 + 1]]; }
    return [[x0, (c - a * x0) / b], [x1, (c - a * x1) / b]];
  };
  const P = (p) => (Array.isArray(p) ? { x: num(p[0]), y: num(p[1]), label: p[2] } : { ...p, x: num(p.x), y: num(p.y) });
  const showNums = !o.noNumbers;
  const placed = [];
  return (
    <Svg ctx={ctx} w={W} h={H} d={d}>
      <defs><clipPath id={clipId}><rect x={padL - 1} y={padT - 1} width={W - padL - padR + 2} height={H - padT - padB + 2} /></clipPath></defs>
      {o.grid && ticksX.map((v) => <line key={"gx" + v} x1={X(v)} y1={Y(y0)} x2={X(v)} y2={Y(y1)} stroke="#ccc" strokeWidth="0.5" />)}
      {o.grid && ticksY.map((v) => <line key={"gy" + v} x1={X(x0)} y1={Y(v)} x2={X(x1)} y2={Y(v)} stroke="#ccc" strokeWidth="0.5" />)}
      {/* shaded polygons (e.g. feasible region) */}
      <g clipPath={`url(#${clipId})`}>
        {arr(o.polygons).map((pg, k) => (
          <polygon key={k} points={arr(pg.points).map((p) => `${X(num(p[0]))},${Y(num(p[1]))}`).join(" ")}
            fill={pg.shade === false ? "none" : `url(#${ctx.id}-${pg.pattern === "dots" ? "dots" : "hatch"})`} stroke={pg.border ? INK : "none"} opacity={pg.shade === false ? 1 : 0.6} />
        ))}
        {o.areaUnder && (() => {
          const pts = arr(o.areaUnder.points).map((p) => [num(p[0]), num(p[1])]);
          if (!pts.length) return null;
          const s = pts.map((p) => `${X(p[0])},${Y(p[1])}`).join(" ");
          return <polygon points={`${X(pts[0][0])},${Y(0)} ${s} ${X(pts[pts.length - 1][0])},${Y(0)}`} fill={`url(#${ctx.id}-hatch)`} opacity="0.5" />;
        })()}
      </g>
      {/* axes */}
      <Arrow ctx={ctx} x1={X(x0)} y1={Y(ay)} x2={X(x1) + 8} y2={Y(ay)} w={1.3} small />
      <Arrow ctx={ctx} x1={X(ax)} y1={Y(y0)} x2={X(ax)} y2={Y(y1) - 8} w={1.3} small />
      {String(o.xLabel ?? "x").length <= 2
        ? <Lbl x={X(x1) + 11} y={Y(ay)} size={11} italic anchor="start">{o.xLabel ?? "x"}</Lbl>
        : <Lbl x={X(x1) + 6} y={Y(ay) + 21} size={10.5} italic anchor="end">{o.xLabel}</Lbl>}
      <Lbl x={X(ax) + 5} y={padT - 4} size={11} italic anchor="start">{o.yLabel ?? "y"}</Lbl>
      {o.ticks !== false && ticksX.map((v) => (Math.abs(v - ax) < 1e-9 && ax !== x0 ? null : (
        <g key={"tx" + v}>{line(X(v), Y(ay) - 2.5, X(v), Y(ay) + 2.5, { strokeWidth: 1 })}
          {showNums && <Lbl x={X(v)} y={Y(ay) + 10} size={8.5}>{fmtN(v)}</Lbl>}</g>)))}
      {o.ticks !== false && ticksY.map((v) => (Math.abs(v - ay) < 1e-9 && ay !== y0 ? null : (
        <g key={"ty" + v}>{line(X(ax) - 2.5, Y(v), X(ax) + 2.5, Y(v), { strokeWidth: 1 })}
          {showNums && <Lbl x={X(ax) - 5} y={Y(v)} size={8.5} anchor="end">{fmtN(v)}</Lbl>}</g>)))}
      {ax === 0 && ay === 0 && x0 < 0 && y0 < 0 && <Lbl x={X(0) - 6} y={Y(0) + 9} size={9} italic>O</Lbl>}
      <g clipPath={`url(#${clipId})`}>
        {curves.map((c, k) => <path key={k} d={path(c.pts)} fill="none" stroke={INK} strokeWidth={c.width || 1.8} strokeDasharray={c.dashed ? "5 3" : undefined} />)}
        {arr(o.lines).map((L, k) => { const [p, q] = linePts(L); return <line key={k} x1={X(p[0])} y1={Y(p[1])} x2={X(q[0])} y2={Y(q[1])} stroke={INK} strokeWidth="1.6" strokeDasharray={L.dashed ? "5 3" : undefined} />; })}
        {arr(o.segments).map((s, k) => <line key={k} x1={X(num(s.from[0]))} y1={Y(num(s.from[1]))} x2={X(num(s.to[0]))} y2={Y(num(s.to[1]))} stroke={INK} strokeWidth={s.arrow ? 2 : 1.6} strokeDasharray={s.dashed ? "5 3" : undefined} markerEnd={s.arrow ? `url(#${ctx.id}-ah)` : undefined} />)}
        {arr(o.vlines).map((v, k) => { const x = num(v.x ?? v); return <line key={k} x1={X(x)} y1={Y(y0)} x2={X(x)} y2={Y(y1)} stroke={INK} strokeWidth="1" {...dash} />; })}
        {arr(o.hlines).map((v, k) => { const y = num(v.y ?? v); return <line key={k} x1={X(x0)} y1={Y(y)} x2={X(x1)} y2={Y(y)} stroke={INK} strokeWidth="1" {...dash} />; })}
      </g>
      {/* curve / line labels */}
      {curves.map((c, k) => {
        if (!c.label) return null;
        const vis = c.pts.filter((p) => isFinite(p[1]) && p[1] <= y1 && p[1] >= y0 && p[0] >= x0 && p[0] <= x1);
        const at = c.labelAt != null ? vis.reduce((b, p) => (Math.abs(p[0] - c.labelAt) < Math.abs(b[0] - c.labelAt) ? p : b), vis[0]) : vis[vis.length - 1];
        if (!at) return null;
        let ly = Y(at[1]) - 7;
        const lx = Math.min(X(at[0]) + 4, W - 4);
        while (placed.some(([px, py]) => Math.abs(px - lx) < 40 && Math.abs(py - ly) < 11)) ly += 12; // avoid overlapping labels
        placed.push([lx, ly]);
        return <Lbl key={k} x={lx} y={ly} size={10} anchor={X(at[0]) > W - 40 ? "end" : "start"} bold>{c.label}</Lbl>;
      })}
      {arr(o.lines).map((L, k) => {
        if (!L.label) return null;
        const [p, q] = linePts(L);
        const t = 0.85; const lx = p[0] + (q[0] - p[0]) * t, ly = p[1] + (q[1] - p[1]) * t;
        const cy = Math.max(y0, Math.min(y1, ly));
        return <Lbl key={k} x={Math.min(X(lx) + 4, W - 6)} y={Y(cy) - 7} size={10} bold anchor="end">{L.label}</Lbl>;
      })}
      {arr(o.segments).map((s, k) => s.label ? <Lbl key={k} x={(X(num(s.from[0])) + X(num(s.to[0]))) / 2} y={(Y(num(s.from[1])) + Y(num(s.to[1]))) / 2 - 8} size={10} bold>{s.label}</Lbl> : null)}
      {arr(o.points).map((p0, k) => {
        const p = P(p0);
        return (
          <g key={k}>
            {p.drop && <>{line(X(p.x), Y(p.y), X(p.x), Y(ay), dash)}{line(X(p.x), Y(p.y), X(ax), Y(p.y), dash)}</>}
            <circle cx={X(p.x)} cy={Y(p.y)} r="2.6" fill={p.open ? "#fff" : INK} stroke={INK} />
            {p.label != null && <Lbl x={X(p.x) + (p.dx ?? 6)} y={Y(p.y) + (p.dy ?? -8)} size={10} anchor="start" bold>{p.label}</Lbl>}
          </g>
        );
      })}
      {arr(o.texts).map((t, k) => <Lbl key={k} x={X(num(t.x))} y={Y(num(t.y))} size={t.size || 10} bold={t.bold}>{t.text}</Lbl>)}
      {o.label && <Lbl x={W - padR} y={padT + 4} size={11} anchor="end" bold>{o.label}</Lbl>}
    </Svg>
  );
}

/** Legacy "graph": if no curves/lines/points given, draw the original rising line + label. */
function Graph(d, ctx) {
  const hasContent = ["curves", "lines", "points", "segments", "polygons"].some((k) => arr(d[k]).length);
  if (!hasContent) {
    return (
      <Svg ctx={ctx} w={300} h={180} d={d}>
        <Arrow ctx={ctx} x1={30} y1={150} x2={285} y2={150} small />
        <Arrow ctx={ctx} x1={40} y1={170} x2={40} y2={8} small />
        {line(40, 150, 260, 40, { strokeWidth: 2 })}
        <Lbl x={280} y={162} italic>{d.xLabel || "x"}</Lbl>
        <Lbl x={30} y={14} italic>{d.yLabel || "y"}</Lbl>
        <Lbl x={30} y={160} size={10} italic>O</Lbl>
        <Lbl x={150} y={88} bold size={12}>{d.label || ""}</Lbl>
      </Svg>
    );
  }
  return Plot(d, ctx);
}

/** Motion graphs: v-t, s-t (distance-time), a-t. points = [[t, value], ...] */
function Motion(d, ctx) {
  const kind = d.kind || "v-t";
  const pts = arr(d.points).map((p) => [num(p[0]), num(p[1])]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const xmax = Math.max(1, ...xs), ymax = Math.max(1, ...ys), ymin = Math.min(0, ...ys);
  const yLabel = d.yLabel || { "v-t": "v (m/s)", "s-t": "s (m)", "d-t": "d (m)", "a-t": "a (m/s^2)" }[kind] || "y";
  return Plot({
    ...d, xRange: d.xRange || [0, xmax * 1.08], yRange: d.yRange || [ymin * 1.15, ymax * 1.2],
    xLabel: d.xLabel || "t (s)", yLabel,
    curves: [{ points: pts }],
    points: d.dropLines === false ? [] : pts.filter((p) => p[1] !== 0).map((p) => ({ x: p[0], y: p[1], drop: true })),
    areaUnder: d.shade ? { points: pts } : undefined,
    xStep: d.xStep, yStep: d.yStep,
  }, ctx);
}

/* ===================================================================== */
/* 4. STATISTICS CHARTS                                                   */
/* ===================================================================== */

function ChartAxes({ ctx, X0, Y0, X1, Y1, xLabel, yLabel, max, step }) {
  const ticks = [];
  for (let v = 0; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(6));
  return (
    <g>
      <Arrow ctx={ctx} x1={X0} y1={Y0} x2={X1 + 8} y2={Y0} small w={1.2} />
      <Arrow ctx={ctx} x1={X0} y1={Y0} x2={X0} y2={Y1 - 8} small w={1.2} />
      {ticks.map((v) => {
        const y = Y0 - (v / max) * (Y0 - Y1);
        return <g key={v}>{line(X0 - 3, y, X0, y, { strokeWidth: 1 })}<Lbl x={X0 - 5} y={y} size={8.5} anchor="end">{fmtN(v)}</Lbl>
          {v > 0 && line(X0, y, X1, y, { stroke: "#ddd", strokeWidth: 0.5 })}</g>;
      })}
      {xLabel && <Lbl x={(X0 + X1) / 2} y={Y0 + 24} size={10} bold>{xLabel}</Lbl>}
      {yLabel && <Lbl x={10} y={(Y0 + Y1) / 2} size={10} bold rotate={-90}>{yLabel}</Lbl>}
    </g>
  );
}

function BarChart(d, ctx, histogram = false) {
  let data = arr(d.data).map((r) => ({ label: r.label ?? r.x, value: num(r.value ?? r.y ?? r.f) }));
  if (histogram && arr(d.bins).length) data = d.bins.map((b) => ({ label: `${b[0]}-${b[1]}`, value: num(b[2]), lo: b[0], hi: b[1] }));
  if (!data.length) throw new Error("bar-chart needs data");
  const max0 = Math.max(...data.map((r) => r.value)), step = num(d.yStep) || niceStep(max0, 5);
  const max = Math.ceil(max0 / step) * step || 1;
  const X0 = 40, Y0 = 170, X1 = 290, Y1 = 14;
  const n = data.length, slot = (X1 - X0 - 6) / n, bw = histogram ? slot : slot * 0.6;
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <ChartAxes ctx={ctx} X0={X0} Y0={Y0} X1={X1} Y1={Y1} xLabel={d.xLabel} yLabel={d.yLabel} max={max} step={step} />
      {data.map((r, i) => {
        const h = (r.value / max) * (Y0 - Y1), x = X0 + 3 + i * slot + (slot - bw) / 2;
        return (
          <g key={i}>
            <rect x={x} y={Y0 - h} width={bw} height={h} fill={histogram ? "#e8e8e8" : `url(#${ctx.id}-hatch)`} stroke={INK} strokeWidth="1.1" />
            {d.showValues && <Lbl x={x + bw / 2} y={Y0 - h - 6} size={9} bold>{fmtN(r.value)}</Lbl>}
            {histogram && arr(d.bins).length ? (
              <>
                <Lbl x={x} y={Y0 + 9} size={8}>{r.lo}</Lbl>
                {i === n - 1 && <Lbl x={x + bw} y={Y0 + 9} size={8}>{r.hi}</Lbl>}
              </>
            ) : <Lbl x={x + bw / 2} y={Y0 + 9} size={8.5}>{r.label}</Lbl>}
          </g>
        );
      })}
    </Svg>
  );
}

function PieChart(d, ctx) {
  const data = arr(d.data);
  if (!data.length) throw new Error("pie-chart needs data");
  const total = data.reduce((a, r) => a + num(r.value), 0);
  const angles = data.map((r) => (r.angle != null ? num(r.angle) : (num(r.value) / total) * 360));
  const cx = 150, cy = 102, R = 78;
  let a = 90;
  return (
    <Svg ctx={ctx} w={300} h={205} d={d}>
      {data.map((r, i) => {
        const a1 = a, a2 = a - angles[i]; a = a2;
        const p1 = [cx + R * Math.cos(rad(a1)), cy - R * Math.sin(rad(a1))], p2 = [cx + R * Math.cos(rad(a2)), cy - R * Math.sin(rad(a2))];
        const mid = (a1 + a2) / 2, large = angles[i] > 180 ? 1 : 0;
        const inner = angles[i] < 28 ? R + 14 : R * 0.58;
        const pct = total ? (num(r.value) / total) * 100 : (angles[i] / 360) * 100;
        const txt = [r.label, d.showAngles ? `${fmtN(angles[i])}°` : null, d.showPercent ? `${fmtN(pct)}%` : null].filter(Boolean);
        const tx = cx + inner * Math.cos(rad(mid)), ty = cy - inner * Math.sin(rad(mid));
        return (
          <g key={i}>
            <path d={angles[i] >= 359.99 ? `M${cx - R},${cy} a${R},${R} 0 1,0 ${2 * R},0 a${R},${R} 0 1,0 ${-2 * R},0` : `M${cx},${cy} L${p1[0]},${p1[1]} A${R},${R} 0 ${large} 1 ${p2[0]},${p2[1]} Z`}
              fill={r.shade ? `url(#${ctx.id}-hatch)` : "#fff"} stroke={INK} strokeWidth="1.3" />
            {txt.map((t, k) => <Lbl key={k} x={tx} y={ty + (k - (txt.length - 1) / 2) * 11} size={9.5} bold={k === 0}>{t}</Lbl>)}
          </g>
        );
      })}
    </Svg>
  );
}

function LineChart(d, ctx) {
  const data = arr(d.data).map((r, i) => ({ x: r.x != null ? num(r.x) : i + 1, y: num(r.value ?? r.y ?? r.f), label: r.label }));
  if (!data.length) throw new Error("line-chart needs data");
  const labels = data.some((r) => r.label != null);
  const xs = data.map((r) => r.x), ys = data.map((r) => r.y);
  const xmin = Math.min(...xs), xmax = Math.max(...xs);
  const pad = (xmax - xmin) * 0.08 || 1;
  return Plot({
    ...d, xRange: d.xRange || [Math.min(0, xmin - pad), xmax + pad], yRange: d.yRange || [0, Math.max(...ys) * 1.15 || 1],
    curves: [{ points: data.map((r) => [r.x, r.y]) }],
    points: data.map((r) => ({ x: r.x, y: r.y })),
    texts: labels ? data.map((r) => ({ x: r.x, y: -((Math.max(...ys) * 1.15) * 0.06), text: r.label, size: 8.5 })) : [],
    noNumbers: false, ticks: true,
  }, ctx);
}

/* ===================================================================== */
/* 5. NUMBER LINE                                                         */
/* ===================================================================== */
function NumberLine(d, ctx) {
  const min = num(d.min, -5), max = num(d.max, 5), step = num(d.step, 1);
  const X = (v) => 25 + ((v - min) / (max - min)) * 250, Y = 70;
  const ticks = [];
  for (let v = min; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(6));
  return (
    <Svg ctx={ctx} w={300} h={110} d={d}>
      <Arrow ctx={ctx} x1={X(min) - 12} y1={Y} x2={X(max) + 14} y2={Y} both small w={1.3} />
      {ticks.map((v) => <g key={v}>{line(X(v), Y - 4, X(v), Y + 4, { strokeWidth: 1 })}<Lbl x={X(v)} y={Y + 14} size={9.5}>{fmtN(v)}</Lbl></g>)}
      {arr(d.ranges).map((r, k) => {
        const yy = Y - 18 - k * 14;
        const from = r.from == null ? null : num(r.from), to = r.to == null ? null : num(r.to);
        const xa = from == null ? X(min) - 10 : X(from), xb = to == null ? X(max) + 10 : X(to);
        return (
          <g key={k}>
            {line(xa, yy, xb, yy, { strokeWidth: 2.2 })}
            {from == null && <Arrow ctx={ctx} x1={xa + 6} y1={yy} x2={xa - 4} y2={yy} small w={2.2} />}
            {to == null && <Arrow ctx={ctx} x1={xb - 6} y1={yy} x2={xb + 4} y2={yy} small w={2.2} />}
            {from != null && <>{line(xa, yy, xa, Y, { ...dash, strokeWidth: 0.8 })}<circle cx={xa} cy={yy} r="4" fill={r.closedFrom ? INK : "#fff"} stroke={INK} strokeWidth="1.5" /></>}
            {to != null && <>{line(xb, yy, xb, Y, { ...dash, strokeWidth: 0.8 })}<circle cx={xb} cy={yy} r="4" fill={r.closedTo ? INK : "#fff"} stroke={INK} strokeWidth="1.5" /></>}
          </g>
        );
      })}
      {arr(d.points).map((p, k) => (
        <g key={k}>
          <circle cx={X(num(p.x))} cy={Y} r="4" fill={p.closed === false ? "#fff" : INK} stroke={INK} strokeWidth="1.5" />
          {p.label && <Lbl x={X(num(p.x))} y={Y - 12} size={10} bold>{p.label}</Lbl>}
        </g>
      ))}
    </Svg>
  );
}

/* ===================================================================== */
/* 6. GEOMETRY — triangles, polygons, circles, sectors, angles, bearings  */
/* ===================================================================== */

/** Fit arbitrary points (maths coords, y up) into the 300 x H box. Returns mapped points. */
function fitPoints(pts, W = 300, H = 200, pad = 34) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((W - 2 * pad) / (maxX - minX || 1), (H - 2 * pad) / (maxY - minY || 1));
  const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxY - minY) * s) / 2;
  return pts.map((p) => [ox + (p[0] - minX) * s, H - (oy + (p[1] - minY) * s)]);
}

/**
 * PolyFigure — closed figure with vertex names, side labels, interior angle labels,
 * right-angle marks, diagonals, equal-side ticks.
 */
function PolyFigure({ d, ctx, pts, names = [], sides = [], angles = [], rightAt = [], diagonals = [], ticks = [], extra, h = 200, shade }) {
  const n = pts.length;
  const cx = pts.reduce((a, p) => a + p[0], 0) / n, cy = pts.reduce((a, p) => a + p[1], 0) / n;
  return (
    <Svg ctx={ctx} w={300} h={h} d={d}>
      <polygon points={pts.map((p) => p.join(",")).join(" ")} fill={shade ? `url(#${ctx.id}-hatch)` : "#fff"} stroke={INK} strokeWidth="1.7" strokeLinejoin="round" />
      {diagonals.map(([i, j], k) => <line key={k} x1={pts[i][0]} y1={pts[i][1]} x2={pts[j][0]} y2={pts[j][1]} stroke={INK} strokeWidth="1.2" strokeDasharray={k % 2 ? "4 3" : undefined} />)}
      {pts.map((p, i) => {
        const q = pts[(i + 1) % n], pr = pts[(i - 1 + n) % n];
        // vertex name pushed outward from centroid
        const vx = p[0] - cx, vy = p[1] - cy, vl = Math.hypot(vx, vy) || 1;
        const a1 = dirDeg(p, q), a2 = dirDeg(p, pr);
        // side label: midpoint pushed outward (perpendicular)
        const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
        let nx = -(q[1] - p[1]), ny = q[0] - p[0]; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
        if ((mx + nx - cx) ** 2 + (my + ny - cy) ** 2 < (mx - cx) ** 2 + (my - cy) ** 2) { nx = -nx; ny = -ny; }
        const isRight = rightAt.includes(i) || rightAt.includes(names[i]);
        // interior angle: arc between the two edges (choose the interior side)
        let from = a1, to = a2;
        let sweep = ((to - from) % 360 + 360) % 360;
        if (sweep > 180) { from = a2; to = a1; sweep = 360 - sweep; }
        const tk = ticks[i] || 0;
        return (
          <g key={i}>
            {names[i] && <Lbl x={p[0] + (vx / vl) * 13} y={p[1] + (vy / vl) * 13} size={12} bold>{names[i]}</Lbl>}
            {sides[i] && <Lbl x={mx + nx * 12} y={my + ny * 12} size={11}>{sides[i]}</Lbl>}
            {tk > 0 && Array.from({ length: tk }).map((_, t) => {
              const ox = (q[0] - p[0]) / nl, oy = (q[1] - p[1]) / nl, off = (t - (tk - 1) / 2) * 4;
              const bx = mx + ox * off, by = my + oy * off;
              return <line key={t} x1={bx - nx * 5} y1={by - ny * 5} x2={bx + nx * 5} y2={by + ny * 5} stroke={INK} strokeWidth="1.1" />;
            })}
            {isRight ? <AngleArc cx={p[0]} cy={p[1]} a1={from} a2={to} right /> :
              angles[i] ? <AngleArc cx={p[0]} cy={p[1]} a1={from} a2={to} r={sweep < 40 ? 22 : 15} text={angles[i]} textR={sweep < 40 ? 34 : 27} /> : null}
          </g>
        );
      })}
      {extra}
    </Svg>
  );
}

const TRI_PRESETS = {
  right: [[0, 0], [4, 0], [0, 3]],
  isosceles: [[0, 0], [4, 0], [2, 3.2]],
  equilateral: [[0, 0], [4, 0], [2, 3.464]],
  scalene: [[0, 0], [5, 0], [1.6, 3]],
  obtuse: [[0, 0], [3.2, 0], [4.6, 2.2]],
  acute: [[0, 0], [4.4, 0], [2.6, 3.2]],
};

function Triangle(d, ctx) {
  const legacy = d.base || d.height || d.hyp || (d.angle && !d.angles);
  if (legacy && !d.vertices && !d.kind) {
    // old behaviour: right triangle with base / height / hypotenuse / angle labels
    const pts = [[40, 160], [260, 160], [40, 40]];
    return PolyFigure({
      d, ctx, pts, h: 190, rightAt: [0],
      sides: [d.base || "", d.hyp || "", d.height || ""],
      angles: ["", d.angle || "", ""],
    });
  }
  let raw;
  if (d.vertices && typeof d.vertices === "object") {
    const entries = Array.isArray(d.vertices) ? d.vertices.map((p, i) => [arr(d.names)[i] || "ABC"[i], p]) : Object.entries(d.vertices);
    raw = entries.map((e) => e[1].map(Number));
    d = { ...d, names: d.names || entries.map((e) => e[0]) };
  } else raw = TRI_PRESETS[d.kind || (d.type === "right-triangle" ? "right" : "scalene")] || TRI_PRESETS.scalene;
  const pts = fitPoints(raw, 300, 200, 36);
  const names = arr(d.names).length ? d.names : ["A", "B", "C"];
  const rightAt = d.rightAt != null ? [].concat(d.rightAt) : d.kind === "right" || d.type === "right-triangle" ? [0] : [];
  let extra = null;
  if (d.altitude != null) {
    // perpendicular from vertex k to opposite side
    const k = typeof d.altitude === "number" ? d.altitude : names.indexOf(d.altitude);
    const A = pts[k], B = pts[(k + 1) % 3], C = pts[(k + 2) % 3];
    const t = ((A[0] - B[0]) * (C[0] - B[0]) + (A[1] - B[1]) * (C[1] - B[1])) / ((C[0] - B[0]) ** 2 + (C[1] - B[1]) ** 2);
    const F = [B[0] + t * (C[0] - B[0]), B[1] + t * (C[1] - B[1])];
    extra = (
      <g>
        {line(A[0], A[1], F[0], F[1], dash)}
        <AngleArc cx={F[0]} cy={F[1]} a1={dirDeg(F, A)} a2={dirDeg(F, C)} right />
        {d.altitudeLabel && <Lbl x={(A[0] + F[0]) / 2 + 8} y={(A[1] + F[1]) / 2} size={11} anchor="start">{d.altitudeLabel}</Lbl>}
        {d.footName && <Lbl x={F[0]} y={F[1] + 12} size={12} bold>{d.footName}</Lbl>}
      </g>
    );
  }
  return PolyFigure({ d, ctx, pts, names, sides: arr(d.sides), angles: arr(d.angles), rightAt, ticks: arr(d.ticks), extra, shade: d.shade });
}

const QUAD_PRESETS = {
  square: [[0, 0], [3, 0], [3, 3], [0, 3]],
  rectangle: [[0, 0], [5, 0], [5, 3], [0, 3]],
  parallelogram: [[0, 0], [4, 0], [5.2, 2.6], [1.2, 2.6]],
  rhombus: [[0, 0], [3, 0], [4.6, 2.5], [1.6, 2.5]],
  trapezium: [[0, 0], [5, 0], [3.8, 2.6], [1.2, 2.6]],
  kite: [[2, -1.2], [3.6, 1.6], [2, 2.6], [0.4, 1.6]],
  cyclic: [[0.2, 0.6], [3.6, 0], [4, 2.8], [1, 3.4]],
};

function Polygon(d, ctx) {
  let raw;
  if (arr(d.points).length >= 3) raw = d.points.map((p) => p.map(Number));
  else if (d.kind && QUAD_PRESETS[d.kind]) raw = QUAD_PRESETS[d.kind];
  else {
    const n = Math.max(3, Math.min(12, num(d.sides, d.type === "quadrilateral" ? 4 : 5)));
    raw = Array.from({ length: n }, (_, i) => [Math.cos(rad(-90 - 180 / n + (360 * i) / n)), -Math.sin(rad(-90 - 180 / n + (360 * i) / n))]);
  }
  const pts = fitPoints(raw, 300, 200, 36);
  const n = pts.length;
  const names = arr(d.names).length ? d.names : "ABCDEFGHIJKL".slice(0, n).split("");
  const kind = d.kind;
  const rightAt = d.rightAt != null ? [].concat(d.rightAt) : kind === "square" || kind === "rectangle" ? [0, 1, 2, 3] : [];
  const ticks = arr(d.ticks).length ? d.ticks : kind === "square" || kind === "rhombus" ? [1, 1, 1, 1] : kind === "kite" ? [1, 2, 2, 1] : [];
  return PolyFigure({ d, ctx, pts, names, sides: arr(d.sideLabels || d.sideLabelsList), angles: arr(d.angleLabels || d.angles), rightAt, diagonals: arr(d.diagonals), ticks, shade: d.shade });
}

/** Circle geometry: centre, named points on circumference, chords/radii, tangents, angle marks. */
function CircleGeo(d, ctx) {
  const cx = 150, cy = 105, R = 72;
  const pts = { [d.centre || d.center || "O"]: [cx, cy] };
  const centreName = d.centre || d.center || "O";
  const onCircle = {};
  arr(d.points).forEach((p) => {
    if (p.at) pts[p.name] = [cx + num(p.at[0]) * R, cy - num(p.at[1]) * R];
    else { pts[p.name] = [cx + R * Math.cos(rad(num(p.angle))), cy - R * Math.sin(rad(num(p.angle)))]; onCircle[p.name] = num(p.angle); }
  });
  const tangents = [].concat(d.tangentAt || []);
  return (
    <Svg ctx={ctx} w={300} h={210} d={d}>
      <circle cx={cx} cy={cy} r={R} fill="#fff" stroke={INK} strokeWidth="1.7" />
      {d.shadeSegment && pts[d.shadeSegment[0]] && pts[d.shadeSegment[1]] && (() => {
        const [P1, P2] = [pts[d.shadeSegment[0]], pts[d.shadeSegment[1]]];
        return <path d={`M${P1[0]},${P1[1]} A${R},${R} 0 0 0 ${P2[0]},${P2[1]} Z`} fill={`url(#${ctx.id}-hatch)`} stroke="none" />;
      })()}
      {d.showCentre !== false && <circle cx={cx} cy={cy} r="2.2" fill={INK} />}
      {d.showCentre !== false && (() => {
        const m = arr(d.angleMarks).find((q) => q.at === centreName && pts[q.from] && pts[q.to]);
        let dx = 2, dy = 11;
        if (m) {
          const a1 = dirDeg([cx, cy], pts[m.from]), a2 = dirDeg([cx, cy], pts[m.to]);
          let sw = ((a2 - a1) % 360 + 360) % 360; const mid = sw > 180 ? a2 + (360 - sw) / 2 : a1 + sw / 2;
          dx = -11 * Math.cos(rad(mid)); dy = 11 * Math.sin(rad(mid));
        }
        return <Lbl x={cx + dx} y={cy + dy} size={11} bold>{centreName}</Lbl>;
      })()}
      {d.radius && !arr(d.segments).length && <>{line(cx, cy, cx + R, cy)}<Lbl x={cx + R / 2} y={cy - 8} size={11}>{d.radius}</Lbl></>}
      {arr(d.segments).map((s, k) => {
        const [a, b] = [pts[s[0]], pts[s[1]]];
        if (!a || !b) return null;
        return <g key={k}>{line(a[0], a[1], b[0], b[1], s[3] === "dashed" ? dash : {})}
          {s[2] && <Lbl x={(a[0] + b[0]) / 2 + 6} y={(a[1] + b[1]) / 2 - 6} size={10.5}>{s[2]}</Lbl>}</g>;
      })}
      {tangents.map((nm, k) => {
        const ang = onCircle[nm]; if (ang === undefined) return null;
        const P = pts[nm], tx = -Math.sin(rad(ang)), ty = -Math.cos(rad(ang));
        return line(P[0] - tx * 85, P[1] - ty * 85, P[0] + tx * 85, P[1] + ty * 85, { key: "t" + k });
      })}
      {arr(d.angleMarks).map((m, k) => {
        const V = pts[m.at], A = pts[m.from], B = pts[m.to];
        if (!V || !A || !B) return null;
        let a1 = dirDeg(V, A), a2 = dirDeg(V, B);
        let sw = ((a2 - a1) % 360 + 360) % 360; if (sw > 180) { [a1, a2] = [a2, a1]; sw = 360 - sw; }
        return <AngleArc key={k} cx={V[0]} cy={V[1]} a1={a1} a2={a2} r={m.right ? 8 : 15} right={m.right} text={m.text} textR={27} />;
      })}
      {Object.entries(pts).map(([nm, P]) => {
        if (nm === centreName) return null;
        const vx = P[0] - cx, vy = P[1] - cy, vl = Math.hypot(vx, vy) || 1;
        return <g key={nm}><circle cx={P[0]} cy={P[1]} r="2" fill={INK} /><Lbl x={P[0] + (vx / vl) * 12} y={P[1] + (vy / vl) * 12} size={12} bold>{nm}</Lbl></g>;
      })}
      {d.label && <Lbl x={150} y={200} size={10.5}>{d.label}</Lbl>}
    </Svg>
  );
}

function Sector(d, ctx) {
  const ang = Math.max(1, Math.min(359.9, num(d.angle, 60)));
  const cx = 150, cy = 120, R = 85, start = 90 - ang / 2 - 0; // symmetric about vertical
  const a1 = d.start != null ? num(d.start) : 90 - ang / 2, a2 = a1 + ang;
  const P1 = [cx + R * Math.cos(rad(a1)), cy - R * Math.sin(rad(a1))], P2 = [cx + R * Math.cos(rad(a2)), cy - R * Math.sin(rad(a2))];
  void start;
  return (
    <Svg ctx={ctx} w={300} h={210} d={d}>
      {d.showCircle && <circle cx={cx} cy={cy} r={R} fill="none" stroke={INK} strokeWidth="1" strokeDasharray="4 3" />}
      <path d={`M${cx},${cy} L${P1[0]},${P1[1]} A${R},${R} 0 ${ang > 180 ? 1 : 0} 0 ${P2[0]},${P2[1]} Z`} fill={d.shade ? `url(#${ctx.id}-hatch)` : "#fff"} stroke={INK} strokeWidth="1.7" />
      <AngleArc cx={cx} cy={cy} a1={a1} a2={a2} r={18} text={d.angleLabel ?? `${fmtN(ang)}°`} textR={30} />
      {d.radius && <Lbl x={(cx + P1[0]) / 2 + 10} y={(cy + P1[1]) / 2 + 4} size={11} anchor="start">{d.radius}</Lbl>}
      {d.arcLabel && <Lbl x={cx + (R + 12) * Math.cos(rad((a1 + a2) / 2))} y={cy - (R + 12) * Math.sin(rad((a1 + a2) / 2))} size={11}>{d.arcLabel}</Lbl>}
      <circle cx={cx} cy={cy} r="2" fill={INK} />
      <Lbl x={cx} y={cy + 12} size={11} bold>{d.centre || "O"}</Lbl>
      {d.names && <><Lbl x={P1[0] + 10} y={P1[1]} size={12} bold>{d.names[0]}</Lbl><Lbl x={P2[0] - 10} y={P2[1]} size={12} bold>{d.names[1]}</Lbl></>}
      {d.label && <Lbl x={150} y={204} size={10.5}>{d.label}</Lbl>}
    </Svg>
  );
}

/** Two parallel lines cut by a transversal. labels: { "1": "x", "2": "65°", ...} positions 1-8:
 *  1 2 / 3 4 around the top intersection (TL, TR, BL, BR), 5 6 / 7 8 around the bottom one. */
function ParallelLines(d, ctx) {
  const ang = num(d.angle, 60);
  const y1 = 65, y2 = 140, xm1 = 150 + (75 / 2) / Math.tan(rad(ang)), xm2 = 150 - (75 / 2) / Math.tan(rad(ang));
  const dx = Math.cos(rad(ang)), dy = Math.sin(rad(ang));
  const L = d.labels || {};
  const get = (k) => L[k] ?? L["abcdefgh"[k - 1]];
  const spots = (x, y, base) => [
    [x - 14, y - 10, base + 1], [x + 16, y - 10, base + 2], [x - 16, y + 11, base + 3], [x + 14, y + 11, base + 4],
  ];
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <Arrow ctx={ctx} x1={20} y1={y1} x2={285} y2={y1} small />
      <Arrow ctx={ctx} x1={20} y1={y2} x2={285} y2={y2} small />
      {/* parallel arrow marks */}
      <path d={`M230,${y1 - 4} l6,4 l-6,4`} fill="none" stroke={INK} /><path d={`M230,${y2 - 4} l6,4 l-6,4`} fill="none" stroke={INK} />
      {line(xm2 - dx * 50, y2 + dy * 50, xm1 + dx * 50, y1 - dy * 50)}
      {[...spots(xm1, y1, 0), ...spots(xm2, y2, 4)].map(([x, y, k]) => get(k) != null ? <Lbl key={k} x={x} y={y} size={11} bold>{get(k)}</Lbl> : null)}
      {d.lineNames && <><Lbl x={12} y={y1} size={11} bold>{d.lineNames[0]}</Lbl><Lbl x={12} y={y2} size={11} bold>{d.lineNames[1]}</Lbl></>}
    </Svg>
  );
}

/** Bearings: points[{name,bearing,distance}] from a start point; optional "path" chaining. */
function Bearing(d, ctx) {
  const from = d.from || "A";
  const chain = !!d.chain;
  let raw = [[0, 0]]; const names = [from];
  let cur = [0, 0];
  arr(d.points).forEach((p) => {
    const b = num(p.bearing), dist = num(p.dist ?? p.length, 1);
    const base = chain ? cur : [0, 0];
    const q = [base[0] + dist * Math.sin(rad(b)), base[1] + dist * Math.cos(rad(b))];
    raw.push(q); names.push(p.name); cur = q;
  });
  const pts = fitPoints(raw.concat([[raw[0][0], raw[0][1] + 0.6]]), 300, 210, 40).slice(0, raw.length);
  return (
    <Svg ctx={ctx} w={300} h={210} d={d}>
      {pts.map((P, i) => (i === 0 || chain ? <g key={"n" + i}><Arrow ctx={ctx} x1={P[0]} y1={P[1]} x2={P[0]} y2={P[1] - 38} small w={1} /><Lbl x={P[0]} y={P[1] - 44} size={9} bold>N</Lbl></g> : null))}
      {arr(d.points).map((p, i) => {
        const A = chain ? pts[i] : pts[0], B = pts[i + 1];
        const a2 = dirDeg(A, B);
        return (
          <g key={i}>
            {line(A[0], A[1], B[0], B[1], { strokeWidth: 1.6 })}
            {p.showAngle !== false && <AngleArc cx={A[0]} cy={A[1]} a1={a2} a2={90} r={14 + i * 4} text={p.angleLabel ?? `${String(num(p.bearing)).padStart(3, "0")}°`} textR={28 + i * 4} size={9} />}
            {(p.distance || p.distanceLabel) && <Lbl x={(A[0] + B[0]) / 2 + 8} y={(A[1] + B[1]) / 2 + 2} size={10} anchor="start">{p.distanceLabel || p.distance}</Lbl>}
          </g>
        );
      })}
      {arr(d.join).map(([a, b], k) => { const A = pts[names.indexOf(a)], B = pts[names.indexOf(b)]; return A && B ? line(A[0], A[1], B[0], B[1], { ...dash, key: "j" + k }) : null; })}
      {pts.map((P, i) => <g key={i}><circle cx={P[0]} cy={P[1]} r="2.3" fill={INK} /><Lbl x={P[0] + 9} y={P[1] + 9} size={12} bold>{names[i]}</Lbl></g>)}
    </Svg>
  );
}

/* ===================================================================== */
/* 7. 3D SOLIDS (oblique drawings; hidden edges dashed)                   */
/* ===================================================================== */
function Solid(d, ctx) {
  const t = d.type;
  const L = (x, y, s, a = "middle") => <Lbl x={x} y={y} size={11} anchor={a}>{s}</Lbl>;
  const E = (x1, y1, x2, y2, hidden) => line(x1, y1, x2, y2, hidden ? { ...dash, strokeWidth: 1 } : { strokeWidth: 1.6 });
  if (t === "cube" || t === "cuboid") {
    const w = t === "cube" ? 110 : 150, hgt = t === "cube" ? 110 : 85, ox = 45, oy = 45, x = 55, y = 60;
    return (
      <Svg ctx={ctx} w={300} h={210} d={d}>
        <rect x={x} y={y} width={w} height={hgt} fill="none" stroke={INK} strokeWidth="1.6" />
        {E(x, y, x + ox, y - oy)}{E(x + w, y, x + w + ox, y - oy)}{E(x + w, y + hgt, x + w + ox, y + hgt - oy)}
        {E(x + ox, y - oy, x + w + ox, y - oy)}{E(x + w + ox, y - oy, x + w + ox, y + hgt - oy)}
        {E(x, y + hgt, x + ox, y + hgt - oy, true)}{E(x + ox, y + hgt - oy, x + w + ox, y + hgt - oy, true)}{E(x + ox, y - oy, x + ox, y + hgt - oy, true)}
        {d.diagonal && E(x, y + hgt, x + w + ox, y - oy, true)}
        {L(x + w / 2, y + hgt + 14, d.l ?? d.length ?? "")}
        {L(x + w + ox / 2 + 10, y + hgt - oy / 2 + 6, d.w ?? d.width ?? "", "start")}
        {L(x - 8, y + hgt / 2, d.h ?? d.height ?? "", "end")}
        {arr(d.vertexNames).length === 8 && [[x, y + hgt], [x + w, y + hgt], [x + w, y], [x, y], [x + ox, y + hgt - oy], [x + w + ox, y + hgt - oy], [x + w + ox, y - oy], [x + ox, y - oy]]
          .map((p, i) => <Lbl key={i} x={p[0] + (i % 4 === 0 || i % 4 === 3 ? -8 : 8)} y={p[1] + (i % 4 < 2 ? 8 : -6)} size={11} bold>{d.vertexNames[i]}</Lbl>)}
      </Svg>
    );
  }
  if (t === "cylinder" || t === "cone" || t === "frustum") {
    const cx = 150, top = 35, bot = 165, rx = t === "frustum" ? 70 : 60, ry = 16, rTop = t === "frustum" ? 35 : 60;
    return (
      <Svg ctx={ctx} w={300} h={200} d={d}>
        <path d={`M${cx - rx},${bot} A${rx},${ry} 0 0 0 ${cx + rx},${bot}`} fill="none" stroke={INK} strokeWidth="1.6" />
        <path d={`M${cx - rx},${bot} A${rx},${ry} 0 0 1 ${cx + rx},${bot}`} fill="none" stroke={INK} strokeWidth="1" strokeDasharray="4 3" />
        {t === "cone" ? <>{E(cx - rx, bot, cx, top)}{E(cx + rx, bot, cx, top)}{E(cx, top, cx, bot, true)}</> : (
          <>
            <ellipse cx={cx} cy={top} rx={rTop} ry={ry * (rTop / rx)} fill="none" stroke={INK} strokeWidth="1.6" />
            {E(cx - rx, bot, cx - rTop, top)}{E(cx + rx, bot, cx + rTop, top)}
            {d.h && E(cx, top, cx, bot, true)}
          </>
        )}
        {E(cx, bot, cx + rx, bot, true)}
        <circle cx={cx} cy={bot} r="1.8" fill={INK} />
        {L(cx + rx / 2, bot - 7, d.r ?? d.radius ?? "")}
        {d.h && L(t === "cone" ? cx + 5 : cx - 6, (top + bot) / 2 + (t === "cone" ? 14 : 0), d.h, t === "cone" ? "start" : "end")}
        {d.slant && L(cx + (rx + (t === "cone" ? 0 : rTop)) / 2 + 12, (top + bot) / 2 - 4, d.slant, "start")}
        {t === "frustum" && d.rTop && L(cx + rTop / 2, top - 10, d.rTop)}
      </Svg>
    );
  }
  if (t === "sphere" || t === "hemisphere") {
    const cx = 150, cy = t === "sphere" ? 100 : 130, R = 75;
    return (
      <Svg ctx={ctx} w={300} h={200} d={d}>
        {t === "sphere" ? <circle cx={cx} cy={cy} r={R} fill="none" stroke={INK} strokeWidth="1.6" /> :
          <path d={`M${cx - R},${cy} A${R},${R} 0 0 1 ${cx + R},${cy}`} fill="none" stroke={INK} strokeWidth="1.6" />}
        <path d={`M${cx - R},${cy} A${R},18 0 0 0 ${cx + R},${cy}`} fill="none" stroke={INK} strokeWidth={t === "sphere" ? 1 : 1.6} />
        <path d={`M${cx - R},${cy} A${R},18 0 0 1 ${cx + R},${cy}`} fill="none" stroke={INK} strokeWidth="1" strokeDasharray="4 3" />
        {E(cx, cy, cx + R, cy, true)}<circle cx={cx} cy={cy} r="1.8" fill={INK} />
        {L(cx + R / 2, cy - 8, d.r ?? d.radius ?? "")}
      </Svg>
    );
  }
  if (t === "prism") {
    const A = [50, 160], B = [170, 160], C = [95, 75], ox = 85, oy = -45;
    const s = (P) => [P[0] + ox, P[1] + oy];
    const [A2, B2, C2] = [s(A), s(B), s(C)];
    return (
      <Svg ctx={ctx} w={300} h={200} d={d}>
        <polygon points={`${A} ${B} ${C}`} fill="none" stroke={INK} strokeWidth="1.6" />
        {E(B[0], B[1], B2[0], B2[1])}{E(C[0], C[1], C2[0], C2[1])}{E(B2[0], B2[1], C2[0], C2[1])}
        {E(A[0], A[1], A2[0], A2[1], true)}{E(A2[0], A2[1], B2[0], B2[1], true)}{E(A2[0], A2[1], C2[0], C2[1], true)}
        {L((A[0] + B[0]) / 2, A[1] + 13, d.base ?? d.b ?? "")}
        {L((B[0] + B2[0]) / 2 + 10, (B[1] + B2[1]) / 2 + 6, d.l ?? d.length ?? "", "start")}
        {d.h && <>{E(C[0], C[1], C[0], A[1], true)}{L(C[0] + 5, (C[1] + A[1]) / 2 + 10, d.h, "start")}</>}
      </Svg>
    );
  }
  if (t === "pyramid") {
    const A = [60, 160], B = [190, 160], C = [240, 120], D = [110, 120], cxp = (A[0] + C[0]) / 2, cyp = (A[1] + C[1]) / 2, V = [cxp, 25];
    return (
      <Svg ctx={ctx} w={300} h={190} d={d}>
        {E(A[0], A[1], B[0], B[1])}{E(B[0], B[1], C[0], C[1])}{E(C[0], C[1], D[0], D[1], true)}{E(D[0], D[1], A[0], A[1], true)}
        {E(V[0], V[1], A[0], A[1])}{E(V[0], V[1], B[0], B[1])}{E(V[0], V[1], C[0], C[1])}{E(V[0], V[1], D[0], D[1], true)}
        {E(V[0], V[1], cxp, cyp, true)}
        {L((A[0] + B[0]) / 2, A[1] + 13, d.base ?? d.l ?? "")}
        {d.h && L(cxp + 5, (V[1] + cyp) / 2, d.h, "start")}
        {d.slant && L((V[0] + B[0]) / 2 + 8, (V[1] + B[1]) / 2, d.slant, "start")}
        {Lbl({ x: V[0], y: V[1] - 9, children: d.apex || "", size: 12, bold: true })}
      </Svg>
    );
  }
  throw new Error("unknown solid");
}

/* ===================================================================== */
/* 8. VECTORS & FORCES (legacy + coordinate vectors)                      */
/* ===================================================================== */
function Forces(d, ctx) {
  if (arr(d.vectors).length) {
    const vs = d.vectors.map((v) => ({ ...v, from: arr(v.from).length ? v.from.map(Number) : [0, 0], to: arr(v.to).map(Number) }));
    const all = vs.flatMap((v) => [v.from, v.to]).concat([[0, 0]]);
    const m = Math.ceil(Math.max(1, ...all.map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1]))))) + 1;
    return Plot({ ...d, xRange: d.xRange || [-m, m], yRange: d.yRange || [-m, m], grid: d.grid !== false, height: 230 }, ctx, {
      segments: vs.map((v) => ({ from: v.from, to: v.to, arrow: true, dashed: v.dashed, label: v.label })),
      points: arr(d.points),
    });
  }
  const cx = 150, cy = 100, L = 70;
  const box = d.body === "box";
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      {box ? <rect x={cx - 16} y={cy - 16} width="32" height="32" fill="#fff" stroke={INK} strokeWidth="1.5" /> : <circle cx={cx} cy={cy} r="4" fill={INK} />}
      {d.showAxes && <>{line(30, cy, 270, cy, { ...dash, strokeWidth: 0.8 })}{line(cx, 15, cx, 185, { ...dash, strokeWidth: 0.8 })}</>}
      {arr(d.forces).map((f, i) => {
        const a = num(f.angle), len = L * (f.length ? num(f.length) : 1);
        const x2 = cx + Math.cos(rad(a)) * len, y2 = cy - Math.sin(rad(a)) * len;
        const s0 = box ? 18 : 0;
        return (
          <g key={i}>
            <Arrow ctx={ctx} x1={cx + Math.cos(rad(a)) * s0} y1={cy - Math.sin(rad(a)) * s0} x2={x2} y2={y2} w={2} />
            <Lbl x={cx + Math.cos(rad(a)) * (len + 14)} y={cy - Math.sin(rad(a)) * (len + 12)} size={12} bold>{f.label}</Lbl>
            {d.showAngles !== false && f.angle !== undefined && (
              <Lbl x={cx + Math.cos(rad(a + 12)) * 34} y={cy - Math.sin(rad(a + 12)) * 34} size={9.5}>{`${fmtN(a)}°`}</Lbl>
            )}
          </g>
        );
      })}
    </Svg>
  );
}

/* ===================================================================== */
/* 9. PHYSICS — mechanics                                                 */
/* ===================================================================== */

function InclinedPlane(d, ctx) {
  const ang = Math.max(10, Math.min(60, num(d.angle, 30)));
  const x0 = 30, y0 = 175, base = 240, hgt = Math.min(150, base * Math.tan(rad(ang)));
  const run = hgt / Math.tan(rad(ang));
  const top = [x0 + run, y0 - hgt];
  // block centred on the slope
  const t = 0.55, bx = x0 + run * t, by = y0 - hgt * t;
  const ux = Math.cos(rad(ang)), uy = -Math.sin(rad(ang)); // up-slope direction (svg)
  const nx = -Math.sin(rad(ang)), ny = -Math.cos(rad(ang)); // outward normal (svg)
  const bw = 34, bh = 24;
  const corner = (a, b) => [bx + ux * a + nx * b, by + uy * a + ny * b];
  const c = corner(0, bh / 2);
  const f = d.forces || (d.showForces === false ? [] : ["W", "R", "F"]);
  const show = (k) => f.includes(k);
  const L = d.forceLabels || {};
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <polygon points={`${x0},${y0} ${x0 + run},${y0} ${top[0]},${top[1]}`} fill="#fff" stroke={INK} strokeWidth="1.7" />
      {line(x0 - 10, y0, x0 + run + 20, y0)}
      <AngleArc cx={x0} cy={y0} a1={0} a2={ang} r={26} text={d.angleLabel ?? `${fmtN(ang)}°`} textR={40} />
      <polygon points={[corner(-bw / 2, 0), corner(bw / 2, 0), corner(bw / 2, bh), corner(-bw / 2, bh)].map((p) => p.join(",")).join(" ")} fill="#eee" stroke={INK} strokeWidth="1.5" />
      {d.mass && <Lbl x={c[0]} y={c[1]} size={10} bold>{d.mass}</Lbl>}
      {show("W") && <><Arrow ctx={ctx} x1={c[0]} y1={c[1]} x2={c[0]} y2={c[1] + 55} /><Lbl x={c[0] + 6} y={c[1] + 60} size={11} bold anchor="start">{L.W || "W = mg"}</Lbl></>}
      {show("R") && <><Arrow ctx={ctx} x1={corner(0, bh)[0]} y1={corner(0, bh)[1]} x2={corner(0, bh + 40)[0]} y2={corner(0, bh + 40)[1]} /><Lbl x={corner(0, bh + 48)[0]} y={corner(0, bh + 48)[1]} size={11} bold>{L.R || "R"}</Lbl></>}
      {show("F") && <><Arrow ctx={ctx} x1={corner(bw / 2, bh / 2)[0]} y1={corner(bw / 2, bh / 2)[1]} x2={corner(bw / 2 + 40, bh / 2)[0]} y2={corner(bw / 2 + 40, bh / 2)[1]} /><Lbl x={corner(bw / 2 + 48, bh / 2 + 8)[0]} y={corner(bw / 2 + 48, bh / 2 + 8)[1]} size={11} bold>{L.F || "F"}</Lbl></>}
      {show("P") && <><Arrow ctx={ctx} x1={corner(-bw / 2, bh / 2)[0]} y1={corner(-bw / 2, bh / 2)[1]} x2={corner(-bw / 2 - 40, bh / 2)[0]} y2={corner(-bw / 2 - 40, bh / 2)[1]} /><Lbl x={corner(-bw / 2 - 48, bh / 2)[0]} y={corner(-bw / 2 - 48, bh / 2)[1]} size={11} bold>{L.P || "P"}</Lbl></>}
      {d.length && <Lbl x={(x0 + top[0]) / 2 - 10} y={(y0 + top[1]) / 2 - 10} size={11} anchor="end">{d.length}</Lbl>}
      {d.height && <>{line(top[0], top[1], top[0], y0, dash)}<Lbl x={top[0] + 6} y={(top[1] + y0) / 2} size={11} anchor="start">{d.height}</Lbl></>}
    </Svg>
  );
}

function Pulley(d, ctx) {
  const kind = d.kind || "single";
  const ceil = <g>{line(40, 14, 260, 14, { strokeWidth: 2 })}{Array.from({ length: 11 }).map((_, i) => line(45 + i * 20, 14, 55 + i * 20, 4, { strokeWidth: 0.8, key: i }))}</g>;
  if (kind === "single" || kind === "fixed") {
    return (
      <Svg ctx={ctx} w={300} h={210} d={d}>
        {ceil}{line(150, 14, 150, 45)}
        <circle cx={150} cy={60} r={22} fill="#fff" stroke={INK} strokeWidth="1.7" /><circle cx={150} cy={60} r={3} fill={INK} />
        {line(128, 60, 128, 150)}{line(172, 60, 172, 120)}
        <rect x={110} y={150} width={36} height={30} fill="#eee" stroke={INK} strokeWidth="1.5" />
        <Lbl x={128} y={165} size={10} bold>{d.load ?? "L"}</Lbl>
        {d.mass2 ? <><rect x={156} y={120} width={32} height={28} fill="#eee" stroke={INK} strokeWidth="1.5" /><Lbl x={172} y={134} size={10} bold>{d.mass2}</Lbl></> :
          <><Arrow ctx={ctx} x1={172} y1={120} x2={172} y2={175} /><Lbl x={180} y={170} size={11} bold anchor="start">{d.effort ?? "E"}</Lbl></>}
      </Svg>
    );
  }
  // block and tackle / movable: n wheels top & bottom (velocity ratio = number of supporting strings)
  const n = Math.max(2, Math.min(6, num(d.wheels, kind === "movable" ? 2 : 4)));
  const topN = Math.ceil(n / 2), botN = Math.floor(n / 2);
  const rT = 14, gap = 34;
  const xs = (k, tot) => 150 + (k - (tot - 1) / 2) * gap;
  return (
    <Svg ctx={ctx} w={300} h={220} d={d}>
      {ceil}
      {Array.from({ length: topN }).map((_, k) => <g key={"t" + k}>{line(xs(k, topN), 14, xs(k, topN), 40)}<circle cx={xs(k, topN)} cy={50} r={rT} fill="#fff" stroke={INK} strokeWidth="1.5" /></g>)}
      {Array.from({ length: botN }).map((_, k) => <g key={"b" + k}><circle cx={xs(k, botN)} cy={135} r={rT} fill="#fff" stroke={INK} strokeWidth="1.5" />{line(xs(k, botN), 149, xs(k, botN), 165)}</g>)}
      {/* supporting strings */}
      {Array.from({ length: n }).map((_, k) => {
        const x = 150 - ((n - 1) / 2) * 17 + k * 17;
        return line(x, 50, x, 135, { key: "s" + k, strokeWidth: 1 });
      })}
      <rect x={120} y={165} width={60} height={30} fill="#eee" stroke={INK} strokeWidth="1.5" />
      <Lbl x={150} y={180} size={10} bold>{d.load ?? "Load"}</Lbl>
      {line(150 + ((n - 1) / 2) * 17 + 30, 50, 150 + ((n - 1) / 2) * 17 + 30, 150)}
      <Arrow ctx={ctx} x1={150 + ((n - 1) / 2) * 17 + 30} y1={150} x2={150 + ((n - 1) / 2) * 17 + 30} y2={190} />
      <Lbl x={150 + ((n - 1) / 2) * 17 + 38} y={185} size={11} bold anchor="start">{d.effort ?? "Effort"}</Lbl>
    </Svg>
  );
}

function Spring(d, ctx) {
  const coils = 9, x = 150, y0 = 18, len = num(d.springLength, 90);
  let p = `M${x},${y0} L${x},${y0 + 10} `;
  for (let i = 0; i < coils; i++) { const yy = y0 + 10 + ((i + 0.5) * (len - 20)) / coils; p += `L${x + (i % 2 ? -12 : 12)},${yy} `; }
  p += `L${x},${y0 + len - 10} L${x},${y0 + len}`;
  const by = y0 + len;
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      {line(90, 14, 210, 14, { strokeWidth: 2 })}{Array.from({ length: 6 }).map((_, i) => line(95 + i * 20, 14, 105 + i * 20, 4, { strokeWidth: 0.8, key: i }))}
      <path d={p} fill="none" stroke={INK} strokeWidth="1.5" />
      {d.load !== false && <><rect x={x - 20} y={by} width={40} height={30} fill="#eee" stroke={INK} strokeWidth="1.5" /><Lbl x={x} y={by + 15} size={10} bold>{d.load ?? "m"}</Lbl></>}
      {d.extension && <>{line(x + 40, y0 + len - 25, x + 70, y0 + len - 25, dash)}{line(x + 22, by, x + 70, by, dash)}
        <Arrow ctx={ctx} x1={x + 62} y1={y0 + len - 25} x2={x + 62} y2={by} both small w={1} /><Lbl x={x + 70} y={by - 12} size={11} anchor="start">{d.extension}</Lbl></>}
      {d.length && <Lbl x={x - 20} y={y0 + len / 2} size={11} anchor="end">{d.length}</Lbl>}
    </Svg>
  );
}

function Pendulum(d, ctx) {
  const ang = num(d.angle, 20), L = 130, px = 150, py = 18;
  const bx = px + L * Math.sin(rad(ang)), by = py + L * Math.cos(rad(ang));
  const bx2 = px - L * Math.sin(rad(ang));
  return (
    <Svg ctx={ctx} w={300} h={185} d={d}>
      {line(90, py, 210, py, { strokeWidth: 2 })}{Array.from({ length: 6 }).map((_, i) => line(95 + i * 20, py, 105 + i * 20, py - 10, { strokeWidth: 0.8, key: i }))}
      {line(px, py, px, py + L + 12, dash)}
      {line(px, py, bx, by, { strokeWidth: 1.5 })}
      {d.showSwing !== false && <>{line(px, py, bx2, by, { ...dash, strokeWidth: 1 })}<circle cx={bx2} cy={by} r="9" fill="#fff" stroke={INK} strokeDasharray="3 2" />
        <path d={`M${bx2},${by + 12} Q${px},${py + L + 30} ${bx},${by + 12}`} fill="none" stroke={INK} strokeWidth="0.8" strokeDasharray="3 2" /></>}
      <circle cx={bx} cy={by} r="9" fill="#ddd" stroke={INK} strokeWidth="1.5" />
      <AngleArc cx={px} cy={py} a1={-90} a2={-90 + ang} r={30} text={d.angleLabel ?? `${fmtN(ang)}°`} textR={42} size={10} />
      {d.length && <Lbl x={(px + bx) / 2 + 10} y={(py + by) / 2} size={11} anchor="start">{d.length}</Lbl>}
      {d.points && <><Lbl x={bx2 - 14} y={by} size={11} bold>A</Lbl><Lbl x={px} y={py + L + 22} size={11} bold>B</Lbl><Lbl x={bx + 14} y={by} size={11} bold>C</Lbl></>}
    </Svg>
  );
}

/** Lever / moments: beam (metre rule) on a pivot; loads [{at, label, dir:"down"|"up", size}] with positions in cm (0-length). */
function Lever(d, ctx) {
  const Lc = num(d.length, 100), pivot = num(d.pivot, Lc / 2);
  const X = (v) => 25 + (v / Lc) * 250, Y = 95;
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <rect x={X(0)} y={Y - 5} width={250} height={10} fill="#fff" stroke={INK} strokeWidth="1.5" />
      {d.showScale !== false && [0, 0.25, 0.5, 0.75, 1].map((f) => <Lbl key={f} x={X(f * Lc)} y={Y - 13} size={8.5}>{fmtN(f * Lc)}</Lbl>)}
      <polygon points={`${X(pivot)},${Y + 5} ${X(pivot) - 12},${Y + 28} ${X(pivot) + 12},${Y + 28}`} fill="#fff" stroke={INK} strokeWidth="1.5" />
      {line(X(pivot) - 25, Y + 28, X(pivot) + 25, Y + 28, { strokeWidth: 2 })}
      {d.pivotLabel && <Lbl x={X(pivot)} y={Y + 40} size={10}>{d.pivotLabel}</Lbl>}
      {arr(d.loads).map((l, k) => {
        const x = X(num(l.at)), up = l.dir === "up";
        return (
          <g key={k}>
            {up ? <Arrow ctx={ctx} x1={x} y1={Y - 6} x2={x} y2={Y - 52} w={1.8} /> : <Arrow ctx={ctx} x1={x} y1={Y + 6} x2={x} y2={Y + 55} w={1.8} />}
            <Lbl x={x} y={up ? Y - 60 : Y + 64} size={11} bold>{l.label}</Lbl>
          </g>
        );
      })}
      {arr(d.distances).map((s, k) => {
        const a = X(num(s.from)), b = X(num(s.to)), yy = 188;
        return <g key={"d" + k}><Arrow ctx={ctx} x1={a} y1={yy} x2={b} y2={yy} both small w={1} /><Lbl x={(a + b) / 2} y={yy - 7} size={10}>{s.label}</Lbl></g>;
      })}
    </Svg>
  );
}

/* ===================================================================== */
/* 10. PHYSICS — optics (ray diagrams computed from mirror/lens formula)  */
/* ===================================================================== */

/** Object arrow + image arrow + principal rays. Coordinates: axis at y=Y, optical element at x=OX. */
function RayDiagram({ d, ctx, kind, element }) {
  const W = 300, H = 200, Y = 105;
  let f = Math.abs(num(d.f, 10)), u = Math.abs(num(d.u, element === "lens" ? 25 : 25)), h = num(d.h, 1);
  if (kind === "convex" || kind === "diverging") f = -f;
  if (kind === "plane") f = Infinity;
  // real-is-positive: 1/v = 1/f - 1/u
  const v = !isFinite(f) ? -u : Math.abs(u - f) < 1e-9 ? Infinity : (u * f) / (u - f);
  const mag = isFinite(v) ? -v / u : 0;
  const realV = isFinite(v) && v > 0, F2 = isFinite(f) ? 2 * Math.abs(f) : 0;
  let left, right;
  if (element === "lens") {
    left = Math.max(u, F2, !realV && isFinite(v) ? -v : 0);
    right = Math.max(F2, realV ? v : 0);
  } else {
    left = Math.max(u, f > 0 && isFinite(f) ? F2 : 0, realV ? v : 0);
    right = Math.max(!realV && isFinite(v) ? -v : 0, f < 0 ? F2 : 0, left * 0.12);
  }
  const s = 262 / ((left + right) * 1.04 || 1);
  const OX = 18 + left * 1.02 * s;
  const hs = Math.min(55 / Math.max(h, Math.abs(h * mag) || 0.0001), 45 / h);
  const objX = OX - u * s, objTop = Y - h * hs;
  // mirror: real image in front (left, v>0) ; lens: real image on the right (v>0)
  const imgX = !isFinite(v) ? null : element === "lens" ? OX + v * s : OX - v * s;
  const imgTop = Y - h * mag * hs;
  const real = isFinite(v) && v > 0;
  const showImg = !d.hideImage && imgX !== null;
  const rays = [];
  const extend = (A, B, t = 3) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
  if (d.rays !== false && imgX !== null) {
    const M1 = [OX, objTop]; // ray parallel to axis hits element
    const M2 = [OX, Y]; // ray to pole / optical centre
    for (const M of [M1, M2]) {
      rays.push(<line key={"i" + M[1]} x1={objX} y1={objTop} x2={M[0]} y2={M[1]} stroke={INK} strokeWidth="1.1" markerMid="" />);
      if (element === "lens" && M === M2) {
        const E = extend([objX, objTop], M, 3);
        rays.push(<line key="c" x1={M[0]} y1={M[1]} x2={E[0]} y2={E[1]} stroke={INK} strokeWidth="1.1" />);
        if (!real) rays.push(<line key="cv" x1={objX} y1={objTop} x2={imgX} y2={imgTop} stroke={INK} strokeWidth="0.9" strokeDasharray="4 3" />);
        continue;
      }
      if (real) {
        const E = extend(M, [imgX, imgTop], 1.6);
        rays.push(<line key={"r" + M[1]} x1={M[0]} y1={M[1]} x2={E[0]} y2={E[1]} stroke={INK} strokeWidth="1.1" />);
      } else {
        const E = [M[0] + (M[0] - imgX) * 3, M[1] + (M[1] - imgTop) * 3];
        rays.push(<line key={"r" + M[1]} x1={M[0]} y1={M[1]} x2={E[0]} y2={E[1]} stroke={INK} strokeWidth="1.1" />);
        rays.push(<line key={"v" + M[1]} x1={M[0]} y1={M[1]} x2={imgX} y2={imgTop} stroke={INK} strokeWidth="0.9" strokeDasharray="4 3" />);
      }
    }
  }
  const fx = (k) => (element === "lens" ? OX + k * Math.abs(f) * s : OX - k * Math.abs(f) * s);
  const marks = isFinite(f) ? (element === "lens" ? [[-2, "2F"], [-1, "F"], [1, "F"], [2, "2F"]] : f > 0 ? [[1, "F"], [2, "C"]] : [[-1, "F"], [-2, "C"]]) : [];
  return (
    <Svg ctx={ctx} w={W} h={H} d={d}>
      <defs><clipPath id={`${ctx.id}-rc`}><rect x="0" y="0" width={W} height={H} /></clipPath></defs>
      {line(5, Y, W - 5, Y, { strokeWidth: 1 })}
      {/* optical element */}
      {element === "mirror" && (kind === "plane" ? <>{line(OX, Y - 75, OX, Y + 75, { strokeWidth: 2.2 })}{Array.from({ length: 10 }).map((_, i) => line(OX, Y - 70 + i * 15, OX + 8, Y - 76 + i * 15, { key: i, strokeWidth: 0.8 }))}</> :
        <path d={kind === "concave" ? `M${OX - 14},${Y - 78} Q${OX + 14},${Y} ${OX - 14},${Y + 78}` : `M${OX + 14},${Y - 78} Q${OX - 14},${Y} ${OX + 14},${Y + 78}`} fill="none" stroke={INK} strokeWidth="2.2" />)}
      {element === "lens" && (kind === "converging" ? <><Arrow ctx={ctx} x1={OX} y1={Y} x2={OX} y2={Y - 80} small w={2} /><Arrow ctx={ctx} x1={OX} y1={Y} x2={OX} y2={Y + 80} small w={2} /></> :
        <>{line(OX, Y - 78, OX, Y + 78, { strokeWidth: 2 })}<path d={`M${OX - 6},${Y - 84} L${OX},${Y - 76} L${OX + 6},${Y - 84}`} fill="none" stroke={INK} strokeWidth="1.6" /><path d={`M${OX - 6},${Y + 84} L${OX},${Y + 76} L${OX + 6},${Y + 84}`} fill="none" stroke={INK} strokeWidth="1.6" /></>)}
      <g clipPath={`url(#${ctx.id}-rc)`}>{rays}</g>
      {marks.map(([k, t]) => { const x = fx(k); return x > 4 && x < W - 4 ? <g key={t + k}><circle cx={x} cy={Y} r="2" fill={INK} /><Lbl x={x} y={Y + 11} size={9.5} bold>{t}</Lbl></g> : null; })}
      <Lbl x={OX + (element === "lens" ? 8 : 0)} y={Y + 11} size={9.5} bold anchor="start">{element === "lens" ? "O" : "P"}</Lbl>
      <Arrow ctx={ctx} x1={objX} y1={Y} x2={objX} y2={objTop} w={2.2} />
      <Lbl x={objX} y={objTop - 8} size={10} bold>{d.objectLabel ?? "Object"}</Lbl>
      {showImg && imgX > 0 && imgX < W && (
        <>
          <Arrow ctx={ctx} x1={imgX} y1={Y} x2={imgX} y2={imgTop} w={2} dashed={!real} />
          <Lbl x={imgX} y={imgTop + (imgTop > Y ? 10 : -8)} size={10} bold>{d.imageLabel ?? "Image"}</Lbl>
        </>
      )}
      {d.uLabel && <Lbl x={(objX + OX) / 2} y={Y + 26} size={10}>{d.uLabel}</Lbl>}
    </Svg>
  );
}
const Mirror = (d, ctx) => <RayDiagram d={d} ctx={ctx} element="mirror" kind={d.kind || "concave"} />;
const Lens = (d, ctx) => <RayDiagram d={d} ctx={ctx} element="lens" kind={d.kind === "diverging" || d.kind === "concave" ? "diverging" : "converging"} />;

function PrismOptics(d, ctx) {
  const A = [150, 25], B = [70, 170], C = [230, 170];
  const P1 = [108, 100], P2 = [194, 105];
  return (
    <Svg ctx={ctx} w={300} h={190} d={d}>
      <polygon points={`${A} ${B} ${C}`} fill="#f4f4f4" stroke={INK} strokeWidth="1.7" />
      <Arrow ctx={ctx} x1={15} y1={125} x2={P1[0]} y2={P1[1]} w={1.4} />
      {line(P1[0], P1[1], P2[0], P2[1], { strokeWidth: 1.4 })}
      {d.dispersion ? (
        ["Red", "Orange", "Yellow", "Green", "Blue", "Indigo", "Violet"].map((c, i) => (
          <g key={c}>{line(P2[0], P2[1], 285, 118 + i * 9, { strokeWidth: 0.9 })}<Lbl x={287} y={118 + i * 9} size={7.5} anchor="start">{d.showColours === false ? "" : c[0]}</Lbl></g>
        ))
      ) : <Arrow ctx={ctx} x1={P2[0]} y1={P2[1]} x2={280} y2={165} w={1.4} />}
      {d.showNormals !== false && <>{line(P1[0] - 30, P1[1] - 15, P1[0] + 30, P1[1] + 15, { ...dash, strokeWidth: 0.8 })}{line(P2[0] - 30, P2[1] + 15, P2[0] + 30, P2[1] - 15, { ...dash, strokeWidth: 0.8 })}</>}
      <Lbl x={A[0]} y={A[1] + 22} size={10}>{d.angleLabel ?? "A"}</Lbl>
      {d.deviationLabel && <Lbl x={240} y={118} size={10}>{d.deviationLabel}</Lbl>}
      {d.dispersion && <Lbl x={260} y={185} size={9}>{d.screenLabel ?? "R O Y G B I V"}</Lbl>}
    </Svg>
  );
}

/** Refraction at a boundary (Snell's law) or through a rectangular glass block. */
function Refraction(d, ctx) {
  const i = Math.max(1, Math.min(85, num(d.i, 40))), n = num(d.n, 1.5);
  const media = arr(d.media).length ? d.media : ["Air", "Glass"];
  const sinr = Math.sin(rad(i)) / n;
  if (d.kind === "block") {
    const r = Math.asin(Math.min(1, sinr)) * 180 / Math.PI;
    const top = 60, bot = 150, x1 = 110;
    const x2 = x1 + (bot - top) * Math.tan(rad(r));
    const L = 55;
    return (
      <Svg ctx={ctx} w={300} h={210} d={d}>
        <rect x={40} y={top} width={220} height={bot - top} fill="#f2f2f2" stroke={INK} strokeWidth="1.6" />
        {line(x1, top - 45, x1, top + 35, { ...dash, strokeWidth: 0.8 })}{line(x2, bot - 35, x2, bot + 45, { ...dash, strokeWidth: 0.8 })}
        <Arrow ctx={ctx} x1={x1 - L * Math.sin(rad(i))} y1={top - L * Math.cos(rad(i))} x2={x1} y2={top} w={1.5} />
        {line(x1, top, x2, bot, { strokeWidth: 1.5 })}
        <Arrow ctx={ctx} x1={x2} y1={bot} x2={x2 + L * Math.sin(rad(i))} y2={bot + L * Math.cos(rad(i))} w={1.5} />
        {line(x1, top, x1 + (bot - top + 50) * Math.tan(rad(i)), bot + 50, { ...dash, strokeWidth: 0.8 })}
        <AngleArc cx={x1} cy={top} a1={90} a2={90 + i} r={22} text={d.iLabel ?? "i"} textR={32} />
        <AngleArc cx={x1} cy={top} a1={-90} a2={-90 + r} r={22} text={d.rLabel ?? "r"} textR={32} />
        {d.displacementLabel && <Lbl x={x2 + 40} y={bot + 30} size={10} anchor="start">{d.displacementLabel}</Lbl>}
        <Lbl x={250} y={top + 14} size={10} anchor="end">{media[1]}</Lbl><Lbl x={250} y={top - 12} size={10} anchor="end">{media[0]}</Lbl>
      </Svg>
    );
  }
  const tir = sinr > 1 || d.tir;
  const r = tir ? null : Math.asin(sinr) * 180 / Math.PI;
  const cx = 150, cy = 100, L = 80;
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <rect x={10} y={cy} width={280} height={95} fill="#f2f2f2" />
      {line(10, cy, 290, cy, { strokeWidth: 1.6 })}
      {line(cx, 12, cx, 188, { ...dash, strokeWidth: 0.9 })}
      <Arrow ctx={ctx} x1={cx - L * Math.sin(rad(i))} y1={cy - L * Math.cos(rad(i))} x2={cx} y2={cy} w={1.6} />
      {r !== null && <Arrow ctx={ctx} x1={cx} y1={cy} x2={cx + L * Math.sin(rad(r))} y2={cy + L * Math.cos(rad(r))} w={1.6} />}
      {(tir || d.showReflected) && <Arrow ctx={ctx} x1={cx} y1={cy} x2={cx + L * Math.sin(rad(i))} y2={cy - L * Math.cos(rad(i))} w={1.2} dashed={!tir} />}
      <AngleArc cx={cx} cy={cy} a1={90} a2={90 + i} r={26} text={d.iLabel ?? "i"} textR={36} />
      {r !== null && <AngleArc cx={cx} cy={cy} a1={-90} a2={-90 + r} r={26} text={d.rLabel ?? "r"} textR={36} />}
      <Lbl x={20} y={cy - 12} size={10.5} anchor="start" bold>{media[0]}</Lbl>
      <Lbl x={20} y={cy + 14} size={10.5} anchor="start" bold>{media[1]}</Lbl>
      <Lbl x={cx + 6} y={18} size={9} anchor="start">Normal</Lbl>
    </Svg>
  );
}

/* ===================================================================== */
/* 11. PHYSICS — electric circuits                                        */
/* ===================================================================== */
/*
 * circuit: { top:[...], bottom:[...], left:[...], right:[...] }
 * Components are laid out along each side of a rectangular loop.
 * Component: "resistor" or { type:"resistor", label:"4\\Omega", voltmeter:true }
 * Parallel block: { type:"parallel", branches:[ [comp, comp], [comp] ] }  (top or bottom side only)
 * If bottom is empty, a battery is placed there automatically.
 */
const COMP_W = { parallel: 0, wire: 20 };
const cw = (c) => (c.type === "parallel" ? Math.max(...c.branches.map((b) => b.reduce((a, x) => a + cw(norm(x)), 0))) + 30 : COMP_W[c.type] ?? 44);
const norm = (c) => (typeof c === "string" ? { type: c } : c || { type: "wire" });

/** Draw one component centred at (x,y), horizontal (rot=0) or vertical (rot=90). Leads span ±w/2. */
function Component({ c, x, y, rot = 0, ctx }) {
  const w = cw(c), hw = w / 2;
  const t = c.type;
  let body = null;
  const circleMeter = (letter) => <g>{line(-hw, 0, -11, 0)}{line(11, 0, hw, 0)}<circle cx={0} cy={0} r={11} fill="#fff" stroke={INK} strokeWidth="1.5" /><text x={0} y={4} fontSize={12} textAnchor="middle" fontWeight="bold" fill={INK} transform={rot ? `rotate(${-rot})` : undefined}>{letter}</text></g>;
  switch (t) {
    case "resistor": body = <g>{line(-hw, 0, -14, 0)}{line(14, 0, hw, 0)}<rect x={-14} y={-6} width={28} height={12} fill="#fff" stroke={INK} strokeWidth="1.5" /></g>; break;
    case "rheostat": case "variable-resistor": body = <g>{line(-hw, 0, -14, 0)}{line(14, 0, hw, 0)}<rect x={-14} y={-6} width={28} height={12} fill="#fff" stroke={INK} strokeWidth="1.5" /><Arrow ctx={ctx} x1={-16} y1={12} x2={16} y2={-12} small w={1.2} /></g>; break;
    case "cell": body = <g>{line(-hw, 0, -3, 0)}{line(3, 0, hw, 0)}{line(-3, -13, -3, 13, { strokeWidth: 1.6 })}{line(3, -7, 3, 7, { strokeWidth: 3 })}</g>; break;
    case "battery": body = <g>{line(-hw, 0, -10, 0)}{line(10, 0, hw, 0)}{line(-10, -13, -10, 13, { strokeWidth: 1.6 })}{line(-4, -7, -4, 7, { strokeWidth: 3 })}{line(4, -13, 4, 13, { strokeWidth: 1.6 })}{line(10, -7, 10, 7, { strokeWidth: 3 })}</g>; break;
    case "bulb": case "lamp": body = <g>{line(-hw, 0, -10, 0)}{line(10, 0, hw, 0)}<circle r={10} fill="#fff" stroke={INK} strokeWidth="1.5" />{line(-7, -7, 7, 7)}{line(-7, 7, 7, -7)}</g>; break;
    case "ammeter": body = circleMeter("A"); break;
    case "voltmeter": body = circleMeter("V"); break;
    case "galvanometer": body = circleMeter("G"); break;
    case "switch": body = <g>{line(-hw, 0, -12, 0)}{line(12, 0, hw, 0)}<circle cx={-12} cy={0} r={2} fill={INK} /><circle cx={12} cy={0} r={2} fill={INK} />{c.closed ? line(-12, 0, 12, 0) : line(-12, 0, 10, -12)}</g>; break;
    case "capacitor": body = <g>{line(-hw, 0, -4, 0)}{line(4, 0, hw, 0)}{line(-4, -11, -4, 11, { strokeWidth: 2 })}{line(4, -11, 4, 11, { strokeWidth: 2 })}</g>; break;
    case "inductor": case "coil": body = <g>{line(-hw, 0, -16, 0)}{line(16, 0, hw, 0)}<path d="M-16,0 a4,5 0 0 1 8,0 a4,5 0 0 1 8,0 a4,5 0 0 1 8,0 a4,5 0 0 1 8,0" fill="none" stroke={INK} strokeWidth="1.5" /></g>; break;
    case "diode": body = <g>{line(-hw, 0, -8, 0)}{line(8, 0, hw, 0)}<polygon points="-8,-8 -8,8 8,0" fill="#fff" stroke={INK} strokeWidth="1.5" />{line(8, -8, 8, 8, { strokeWidth: 1.8 })}</g>; break;
    case "fuse": body = <g>{line(-hw, 0, hw, 0)}<rect x={-12} y={-5} width={24} height={10} fill="none" stroke={INK} strokeWidth="1.5" /></g>; break;
    default: body = line(-hw, 0, hw, 0);
  }
  const lx = rot ? 20 : 0, ly = rot ? 0 : -16;
  return (
    <g transform={`translate(${x},${y}) rotate(${rot})`}>
      {body}
      {c.label && <g transform={`rotate(${-rot})`}><Lbl x={lx} y={rot ? ly : t === "cell" || t === "battery" ? -20 : ly} size={10} anchor={rot ? "start" : "middle"}>{c.label}</Lbl></g>}
    </g>
  );
}

/** Lay a list of components along a straight horizontal or vertical run from a to b. */
function Run({ list, a, b, ctx, vertical }) {
  const items = list.map(norm);
  const total = items.reduce((s, c) => s + cw(c), 0);
  const len = vertical ? b[1] - a[1] : b[0] - a[0];
  const gap = (len - total) / (items.length + 1);
  let pos = (vertical ? a[1] : a[0]) + gap;
  const out = [];
  let prev = vertical ? a[1] : a[0];
  items.forEach((c, k) => {
    const w = cw(c), mid = pos + w / 2;
    const P = vertical ? [a[0], mid] : [mid, a[1]];
    out.push(vertical ? line(a[0], prev, a[0], pos, { key: "w" + k }) : line(prev, a[1], pos, a[1], { key: "w" + k }));
    if (c.type === "parallel") {
      const nb = c.branches.length, sp = 34;
      const ys = c.branches.map((_, i) => (i - (nb - 1) / 2) * sp);
      out.push(
        <g key={"p" + k}>
          {line(pos, a[1] + ys[0], pos, a[1] + ys[nb - 1])}{line(pos + w, a[1] + ys[0], pos + w, a[1] + ys[nb - 1])}
          {c.branches.map((br, i) => <Run key={i} list={br} a={[pos, a[1] + ys[i]]} b={[pos + w, a[1] + ys[i]]} ctx={ctx} />)}
          <circle cx={pos} cy={a[1]} r="2" fill={INK} /><circle cx={pos + w} cy={a[1]} r="2" fill={INK} />
        </g>
      );
    } else {
      out.push(<Component key={"c" + k} c={c} x={P[0]} y={P[1]} rot={vertical ? 90 : 0} ctx={ctx} />);
      if (c.voltmeter && !vertical) {
        // voltmeter connected across this component (drawn above or below)
        const up = a[1] < 100 ? -1 : 1, yy = a[1] + up * 36;
        out.push(
          <g key={"v" + k}>
            {line(pos + 2, a[1], pos + 2, yy)}{line(pos + w - 2, a[1], pos + w - 2, yy)}
            <Component c={{ type: "voltmeter" }} x={mid} y={yy} ctx={ctx} />
            {line(pos + 2, yy, mid - 11, yy)}{line(mid + 11, yy, pos + w - 2, yy)}
            <circle cx={pos + 2} cy={a[1]} r="1.8" fill={INK} /><circle cx={pos + w - 2} cy={a[1]} r="1.8" fill={INK} />
          </g>
        );
      }
    }
    prev = pos + w; pos += w + gap;
  });
  out.push(vertical ? line(a[0], prev, a[0], b[1], { key: "end" }) : line(prev, a[1], b[0], a[1], { key: "end" }));
  return <g>{out}</g>;
}

function Circuit(d, ctx) {
  const top = arr(d.top).length ? d.top : arr(d.components).length ? d.components : ["resistor"];
  const bottom = arr(d.bottom).length ? d.bottom : [{ type: "battery", label: d.emf || d.voltage || "" }];
  const maxPar = (list) => Math.max(1, ...list.map(norm).filter((c) => c.type === "parallel").map((c) => c.branches.length));
  const topPar = maxPar(top), botPar = maxPar(bottom);
  const hasV = (list) => list.map(norm).some((c) => c.voltmeter);
  const yT = 30 + (topPar - 1) * 17 + (hasV(top) ? 36 : 0), height = 95 + (topPar - 1) * 17 + (botPar - 1) * 17;
  const yB = yT + height;
  const H = yB + 30 + (botPar - 1) * 17 + (hasV(bottom) ? 36 : 0);
  const xL = 25, xR = 275;
  return (
    <Svg ctx={ctx} w={300} h={H} d={d}>
      <Run list={top} a={[xL, yT]} b={[xR, yT]} ctx={ctx} />
      <Run list={bottom} a={[xL, yB]} b={[xR, yB]} ctx={ctx} />
      <Run list={arr(d.left)} a={[xL, yT]} b={[xL, yB]} ctx={ctx} vertical />
      <Run list={arr(d.right)} a={[xR, yT]} b={[xR, yB]} ctx={ctx} vertical />
      {d.currentArrow && <Arrow ctx={ctx} x1={xL + 30} y1={yT - 8} x2={xL + 60} y2={yT - 8} small />}
    </Svg>
  );
}

/* ===================================================================== */
/* 12. PHYSICS — waves                                                    */
/* ===================================================================== */

/** Legacy "wave" + "transverse-wave": amplitude/wavelength markers, crest/trough labels. */
function Wave(d, ctx) {
  const cycles = num(d.cycles, 2.5), Y = 95, A = 45, x0 = 25, x1 = 285;
  const lam = (x1 - x0) / cycles;
  let p = "";
  for (let x = x0; x <= x1; x += 2) p += `${x === x0 ? "M" : "L"}${x},${(Y - Math.sin(((x - x0) / lam) * 2 * Math.PI) * A).toFixed(1)} `;
  const legacy = d.type === "wave" && !d.markers;
  const showA = d.showAmplitude ?? !legacy, showL = d.showWavelength ?? !legacy;
  return (
    <Svg ctx={ctx} w={300} h={185} d={d}>
      <Arrow ctx={ctx} x1={x0 - 10} y1={Y} x2={x1 + 10} y2={Y} small w={1} />
      {line(x0, 15, x0, 175, { strokeWidth: 1, stroke: "#888" })}
      <path d={p} fill="none" stroke={INK} strokeWidth="2" />
      {showA && <><Arrow ctx={ctx} x1={x0 + lam / 4} y1={Y} x2={x0 + lam / 4} y2={Y - A} both small w={1} /><Lbl x={x0 + lam / 4 + 5} y={Y - A / 2} size={10} anchor="start">{d.amplitudeLabel ?? (d.amplitude ? `A = ${d.amplitude}` : "A")}</Lbl></>}
      {showL && <>{line(x0 + lam / 4, Y - A - 2, x0 + lam / 4, Y - A - 22, { strokeWidth: 0.7 })}{line(x0 + lam * 1.25, Y - A - 2, x0 + lam * 1.25, Y - A - 22, { strokeWidth: 0.7 })}
        <Arrow ctx={ctx} x1={x0 + lam / 4} y1={Y - A - 14} x2={x0 + lam * 1.25} y2={Y - A - 14} both small w={1} />
        <Lbl x={x0 + lam * 0.75} y={Y - A - 22} size={10}>{d.wavelengthLabel ?? (d.wavelength ? `λ = ${d.wavelength}` : "λ")}</Lbl></>}
      {d.showCrest && <><Lbl x={x0 + lam * 1.25} y={Y - A - 8} size={9.5}>crest</Lbl><Lbl x={x0 + lam * 0.75} y={Y + A + 10} size={9.5}>trough</Lbl></>}
      {arr(d.points).map((q, k) => {
        const x = x0 + num(q.at) * lam, y = Y - Math.sin(num(q.at) * 2 * Math.PI) * A;
        return <g key={k}><circle cx={x} cy={y} r="2.5" fill={INK} /><Lbl x={x + 6} y={y - 8} size={10.5} bold anchor="start">{q.label}</Lbl></g>;
      })}
      {legacy && <Lbl x={290} y={16} size={11} anchor="end" bold>Amplitude = {d.amplitude || "?"}</Lbl>}
      {d.xLabel && <Lbl x={x1} y={Y + 14} size={10} anchor="end" italic>{d.xLabel}</Lbl>}
      {d.yLabel && <Lbl x={x0 + 4} y={12} size={10} anchor="start" italic>{d.yLabel}</Lbl>}
    </Svg>
  );
}

function LongitudinalWave(d, ctx) {
  const lines = [];
  const n = num(d.compressions, 3), x0 = 15, x1 = 285, lam = (x1 - x0) / n;
  for (let k = 0; k <= 80; k++) {
    const u = k / 80;
    // positions bunch near compressions using displacement field
    const base = x0 + u * (x1 - x0);
    const x = base - Math.sin(((base - x0 - lam / 2) / lam) * 2 * Math.PI) * lam * 0.11;
    lines.push(line(x, 55, x, 125, { key: k, strokeWidth: 1.1 }));
  }
  return (
    <Svg ctx={ctx} w={300} h={175} d={d}>
      {lines}
      {Array.from({ length: n }).map((_, k) => <g key={k}><Lbl x={x0 + k * lam + 0.5 * lam} y={45} size={8.5}>{d.labels === false ? "" : "C"}</Lbl><Lbl x={x0 + k * lam + (k === 0 ? 0.08 : 0) * lam} y={137} size={8.5}>{d.labels === false || k === 0 ? "" : "R"}</Lbl></g>)}
      <Arrow ctx={ctx} x1={x0 + lam * 0.5} y1={155} x2={x0 + lam * 1.5} y2={155} both small w={1} />
      <Lbl x={x0 + lam} y={147} size={10}>{d.wavelengthLabel ?? "λ"}</Lbl>
      <Lbl x={205} y={160} size={8.5} anchor="start">C = compression, R = rarefaction</Lbl>
      {d.direction !== false && <><Arrow ctx={ctx} x1={110} y1={20} x2={190} y2={20} small /><Lbl x={150} y={10} size={9}>direction of wave</Lbl></>}
    </Svg>
  );
}

function StandingWave(d, ctx) {
  const loops = Math.max(1, Math.min(6, num(d.loops ?? d.harmonic, 3))), x0 = 25, x1 = 275, Y = 95, A = 40;
  const lw = (x1 - x0) / loops;
  let p1 = "", p2 = "";
  for (let x = x0; x <= x1 + 0.1; x += 2) {
    const y = Math.sin(((x - x0) / lw) * Math.PI) * A;
    p1 += `${x === x0 ? "M" : "L"}${x},${Y - y} `; p2 += `${x === x0 ? "M" : "L"}${x},${Y + y} `;
  }
  return (
    <Svg ctx={ctx} w={300} h={185} d={d}>
      {d.ends !== "open" && <>{line(x0, 40, x0, 150, { strokeWidth: 3 })}{line(x1, 40, x1, 150, { strokeWidth: 3 })}</>}
      {line(x0, Y, x1, Y, { strokeWidth: 0.7, stroke: "#888" })}
      <path d={p1} fill="none" stroke={INK} strokeWidth="1.8" />
      <path d={p2} fill="none" stroke={INK} strokeWidth="1.8" strokeDasharray="5 3" />
      {d.labels !== false && Array.from({ length: loops + 1 }).map((_, k) => <Lbl key={"n" + k} x={x0 + k * lw} y={Y + 52} size={10} bold>N</Lbl>)}
      {d.labels !== false && Array.from({ length: loops }).map((_, k) => <Lbl key={"a" + k} x={x0 + (k + 0.5) * lw} y={Y - A - 10} size={10} bold>A</Lbl>)}
      {d.lengthLabel && <><Arrow ctx={ctx} x1={x0} y1={172} x2={x1} y2={172} both small w={1} /><Lbl x={150} y={164} size={10}>{d.lengthLabel}</Lbl></>}
    </Svg>
  );
}

/* ===================================================================== */
/* 13. CHEMISTRY                                                          */
/* ===================================================================== */

/** Bohr model: shells of electrons around a nucleus. shells:[2,8,1] or electrons:11 */
function Bohr(d, ctx) {
  let shells = arr(d.shells).map(Number);
  if (!shells.length) {
    let e = num(d.electrons, num(d.protons, 6));
    const caps = [2, 8, 8, 2];
    for (const c of caps) { if (e <= 0) break; shells.push(Math.min(c, e)); e -= c; }
  }
  const cx = 150, cy = 105, r0 = 22, step = 20;
  return (
    <Svg ctx={ctx} w={300} h={215} d={d}>
      <circle cx={cx} cy={cy} r={r0} fill="#eee" stroke={INK} strokeWidth="1.5" />
      <Lbl x={cx} y={cy - (d.protons || d.neutrons ? 6 : 0)} size={11} bold>{d.symbol ?? ""}</Lbl>
      {(d.protons || d.neutrons) && <Lbl x={cx} y={cy + 7} size={7.5}>{[d.protons && `${d.protons}p`, d.neutrons && `${d.neutrons}n`].filter(Boolean).join(" ")}</Lbl>}
      {shells.map((n, k) => {
        const R = r0 + step * (k + 1);
        return (
          <g key={k}>
            <circle cx={cx} cy={cy} r={R} fill="none" stroke={INK} strokeWidth="1.1" />
            {Array.from({ length: n }).map((_, j) => {
              // pair electrons like textbooks: positions spread evenly, offset in pairs for 8-shells
              const a = 90 + (360 * j) / n + (n > 2 ? 0 : 0);
              return <circle key={j} cx={cx + R * Math.cos(rad(a))} cy={cy - R * Math.sin(rad(a))} r="3.4" fill={d.cross ? "#fff" : INK} stroke={INK} />;
            })}
          </g>
        );
      })}
      {d.label && <Lbl x={150} y={208} size={10.5}>{d.label}</Lbl>}
    </Svg>
  );
}

/** Mini periodic table (main groups only). elements:[{period,group,label}] group 1-8 (8 = group 0/18). */
const SYMBOLS = [
  ["H", null, null, null, null, null, null, "He"],
  ["Li", "Be", "B", "C", "N", "O", "F", "Ne"],
  ["Na", "Mg", "Al", "Si", "P", "S", "Cl", "Ar"],
  ["K", "Ca", "Ga", "Ge", "As", "Se", "Br", "Kr"],
];
function PeriodicTable(d, ctx) {
  const periods = Math.max(2, Math.min(4, num(d.periods, 4)));
  const cw2 = 32, ch = 28, x0 = 32, y0 = 26;
  const els = arr(d.elements);
  const groupNames = d.groupNames || ["I", "II", "III", "IV", "V", "VI", "VII", "0"];
  return (
    <Svg ctx={ctx} w={300} h={y0 + periods * ch + 14} d={d}>
      {groupNames.map((g, i) => <Lbl key={i} x={x0 + i * cw2 + cw2 / 2} y={y0 - 9} size={9} bold>{g}</Lbl>)}
      {Array.from({ length: periods }).map((_, p) => (
        <g key={p}>
          <Lbl x={x0 - 12} y={y0 + p * ch + ch / 2} size={9} bold>{p + 1}</Lbl>
          {Array.from({ length: 8 }).map((_, g) => {
            const sym = SYMBOLS[p] && SYMBOLS[p][g];
            if (p === 0 && !sym && !els.some((e) => num(e.period) === 1 && num(e.group) === g + 1)) return null;
            const e = els.find((e) => num(e.period) === p + 1 && num(e.group) === g + 1);
            return (
              <g key={g}>
                <rect x={x0 + g * cw2} y={y0 + p * ch} width={cw2} height={ch} fill={e && e.shade ? "#ddd" : "#fff"} stroke={INK} strokeWidth="1" />
                <Lbl x={x0 + g * cw2 + cw2 / 2} y={y0 + p * ch + ch / 2} size={e ? 12 : 9} bold={!!e} fill={e ? INK : "#666"}>{e ? e.label : d.showSymbols ? sym : ""}</Lbl>
              </g>
            );
          })}
        </g>
      ))}
    </Svg>
  );
}

/** Dot-and-cross diagrams for common covalent / ionic compounds. */
const MOLECULES = {
  H2: { center: "H", lig: [{ s: "H", b: 1 }], lp: 0 },
  Cl2: { center: "Cl", lig: [{ s: "Cl", b: 1, lp: 3 }], lp: 3 },
  F2: { center: "F", lig: [{ s: "F", b: 1, lp: 3 }], lp: 3 },
  O2: { center: "O", lig: [{ s: "O", b: 2, lp: 2 }], lp: 2 },
  N2: { center: "N", lig: [{ s: "N", b: 3, lp: 1 }], lp: 1 },
  HCl: { center: "Cl", lig: [{ s: "H", b: 1 }], lp: 3 },
  H2O: { center: "O", lig: [{ s: "H", b: 1 }, { s: "H", b: 1 }], lp: 2 },
  NH3: { center: "N", lig: [{ s: "H", b: 1 }, { s: "H", b: 1 }, { s: "H", b: 1 }], lp: 1 },
  CH4: { center: "C", lig: [{ s: "H", b: 1 }, { s: "H", b: 1 }, { s: "H", b: 1 }, { s: "H", b: 1 }], lp: 0 },
  CO2: { center: "C", lig: [{ s: "O", b: 2, lp: 2 }, { s: "O", b: 2, lp: 2 }], lp: 0 },
  C2H4: null,
};
const IONIC = {
  NaCl: [["Na", "+", 0], ["Cl", "-", 8]],
  MgO: [["Mg", "2+", 0], ["O", "2-", 8]],
  KCl: [["K", "+", 0], ["Cl", "-", 8]],
  CaCl2: [["Cl", "-", 8], ["Ca", "2+", 0], ["Cl", "-", 8]],
  MgCl2: [["Cl", "-", 8], ["Mg", "2+", 0], ["Cl", "-", 8]],
  NaF: [["Na", "+", 0], ["F", "-", 8]],
};
function DotCross(d, ctx) {
  const name = String(d.molecule || d.formula || "H2O").replace(/[_{}]/g, "");
  const pretty = name.replace(/(\d+)/g, "_$1");
  if (IONIC[name]) {
    const ions = IONIC[name], n = ions.length, gap = 300 / n;
    return (
      <Svg ctx={ctx} w={300} h={170} d={d}>
        {ions.map(([s, ch, e], i) => {
          const cx = gap * (i + 0.5), cy = 85, R = Math.min(34, gap / 2 - 22);
          return (
            <g key={i}>
              <path d={`M${cx - R - 6},${cy - R - 4} l-5,0 l0,${2 * R + 8} l5,0 M${cx + R + 6},${cy - R - 4} l5,0 l0,${2 * R + 8} l-5,0`} fill="none" stroke={INK} strokeWidth="1.3" />
              <Lbl x={cx + R + 13} y={cy - R - 8} size={10} bold>{ch.replace("-", "\u2212")}</Lbl>
              <Lbl x={cx} y={cy} size={13} bold>{s}</Lbl>
              {e > 0 && <circle cx={cx} cy={cy} r={R - 6} fill="none" stroke={INK} strokeWidth="0.9" />}
              {Array.from({ length: e }).map((_, j) => {
                const a = 45 * j + 22.5, x = cx + (R - 6) * Math.cos(rad(a)), y = cy - (R - 6) * Math.sin(rad(a));
                return j === e - 1 ? <text key={j} x={x} y={y + 3.5} fontSize={11} textAnchor="middle" fontWeight="bold" fill={INK}>×</text> : <circle key={j} cx={x} cy={y} r="2.6" fill={INK} />;
              })}
            </g>
          );
        })}
        <Lbl x={150} y={160} size={10.5} bold>{d.label ?? pretty}</Lbl>
      </Svg>
    );
  }
  const m = MOLECULES[name];
  if (!m) throw new Error("dot-cross: unknown molecule " + name);
  const cx = 150, cy = 92, rC = 34;
  const nL = m.lig.length;
  const angles = nL === 1 ? [0] : nL === 2 ? (m.lp ? [-30, 210] : [0, 180]) : nL === 3 ? [-30, 210, 90] : [0, 90, 180, 270];
  const occupied = angles.map((a) => ((a % 360) + 360) % 360);
  const freeDirs = [90, 270, 0, 180, 45, 135, 225, 315].filter((a) => occupied.every((o) => Math.abs(((a - o + 540) % 360) - 180) > 50));
  const pairDots = (x, y, a, kind, key) => {
    const px = -Math.sin(rad(a)) * 4, py = -Math.cos(rad(a)) * 4;
    const cross = (xx, yy) => <text x={xx} y={yy + 3.5} fontSize={11} textAnchor="middle" fontWeight="bold" fill={INK}>×</text>;
    if (kind === "xx") return <g key={key}>{cross(x + px, y + py)}{cross(x - px, y - py)}</g>;
    return kind === "dd" ? <g key={key}><circle cx={x + px} cy={y + py} r="2.4" fill={INK} /><circle cx={x - px} cy={y - py} r="2.4" fill={INK} /></g>
      : <g key={key}><circle cx={x + px} cy={y + py} r="2.4" fill={INK} /><text x={x - px} y={y - py + 3.5} fontSize={11} textAnchor="middle" fontWeight="bold" fill={INK}>×</text></g>;
  };
  return (
    <Svg ctx={ctx} w={300} h={185} d={d}>
      {d.circles !== false && <circle cx={cx} cy={cy} r={34} fill="none" stroke={INK} strokeWidth="0.9" />}
      <Lbl x={cx} y={cy} size={14} bold>{m.center}</Lbl>
      {m.lig.map((L, i) => {
        const rL = L.s === "H" ? 24 : 34, dist = rC + rL - 16;
        const a = angles[i], lx = cx + dist * Math.cos(rad(a)), ly = cy - dist * Math.sin(rad(a));
        const mid = (dist - rL + rC) / 2;
        const bx = cx + mid * Math.cos(rad(a)), by = cy - mid * Math.sin(rad(a));
        const ux = Math.cos(rad(a)), uy = -Math.sin(rad(a));
        const out = [];
        for (let b = 0; b < L.b; b++) {
          const off = (b - (L.b - 1) / 2) * 9;
          // shared pairs spread along the perpendicular
          out.push(pairDots(bx + uy * off * -1 + ux * 0, by + ux * off, a + 90, "dx", "b" + b));
        }
        const ligLP = L.lp || 0;
        const ligFree = [a, a + 90, a - 90];
        return (
          <g key={i}>
            {d.circles !== false && <circle cx={lx} cy={ly} r={rL} fill="none" stroke={INK} strokeWidth="0.9" />}
            <Lbl x={lx} y={ly} size={13} bold>{L.s}</Lbl>
            {out}
            {Array.from({ length: ligLP }).map((_, j) => {
              const aa = ligFree[j % 3];
              return pairDots(lx + 24 * Math.cos(rad(aa)), ly - 24 * Math.sin(rad(aa)), aa, "xx", "lp" + j);
            })}
          </g>
        );
      })}
      {Array.from({ length: m.lp }).map((_, j) => {
        const a = freeDirs[j % freeDirs.length];
        return pairDots(cx + 22 * Math.cos(rad(a)), cy - 22 * Math.sin(rad(a)), a, "dd", "c" + j);
      })}
      <Lbl x={150} y={178} size={10.5} bold>{d.label ?? pretty}</Lbl>
    </Svg>
  );
}

/** Molecular shapes with bond angle. */
function MoleculeShape(d, ctx) {
  const shape = d.shape || "tetrahedral", C = d.center || d.centre || "A", X = d.atom || "X";
  const cx = 150, cy = 95, L = 62;
  const S = {
    linear: { a: [180, 0], ang: "180°" }, bent: { a: [215, 325], ang: "104.5°", lp: [60, 120] },
    "trigonal-planar": { a: [90, 210, 330], ang: "120°" }, tetrahedral: { a: [90, 200, 340, 250], wedge: [3], dashB: [2], ang: "109.5°" },
    "trigonal-pyramidal": { a: [200, 340, 260], wedge: [2], ang: "107°", lp: [90] }, octahedral: { a: [90, 270, 0, 180, 225, 45], wedge: [4], dashB: [5], ang: "90°" },
    "trigonal-bipyramidal": { a: [90, 270, 180, 330, 30], wedge: [3], dashB: [4], ang: "120°, 90°" },
  }[shape];
  if (!S) throw new Error("molecule-shape: unknown shape");
  const pts = S.a.map((a) => [cx + L * Math.cos(rad(a)), cy - L * Math.sin(rad(a))]);
  return (
    <Svg ctx={ctx} w={300} h={190} d={d}>
      {pts.map((p, i) => {
        if (arr(S.wedge).includes(i)) {
          const a = S.a[i], nx = Math.sin(rad(a)) * 6, ny = Math.cos(rad(a)) * 6;
          return <polygon key={i} points={`${cx},${cy} ${p[0] + nx},${p[1] + ny} ${p[0] - nx},${p[1] - ny}`} fill={INK} />;
        }
        return line(cx, cy, p[0], p[1], { key: i, strokeWidth: 2, strokeDasharray: arr(S.dashB).includes(i) ? "3 3" : undefined });
      })}
      {pts.map((p, i) => <g key={"a" + i}><circle cx={p[0]} cy={p[1]} r="12" fill="#fff" stroke={INK} strokeWidth="1.3" /><Lbl x={p[0]} y={p[1]} size={11} bold>{X}</Lbl></g>)}
      <circle cx={cx} cy={cy} r="14" fill="#eee" stroke={INK} strokeWidth="1.5" />
      <Lbl x={cx} y={cy} size={12} bold>{C}</Lbl>
      {arr(S.lp).map((a, k) => <g key={"lp" + k}><ellipse cx={cx + 30 * Math.cos(rad(a))} cy={cy - 30 * Math.sin(rad(a))} rx="10" ry="6" transform={`rotate(${-a} ${cx + 30 * Math.cos(rad(a))} ${cy - 30 * Math.sin(rad(a))})`} fill="none" stroke={INK} /><circle cx={cx + 30 * Math.cos(rad(a)) - 3} cy={cy - 30 * Math.sin(rad(a))} r="1.6" fill={INK} /><circle cx={cx + 30 * Math.cos(rad(a)) + 3} cy={cy - 30 * Math.sin(rad(a))} r="1.6" fill={INK} /></g>)}
      {d.showAngle !== false && <Lbl x={150} y={180} size={10.5}>{`${d.name || shape.replace("-", " ")} — bond angle ${d.angle ?? S.ang}`}</Lbl>}
    </Svg>
  );
}

/** Apparatus: electrolysis cell */
function Electrolysis(d, ctx) {
  const parts = [
    { key: "anode", name: d.anodeLabel || "Anode (+)", at: [100, 110], label: [40, 70] },
    { key: "cathode", name: d.cathodeLabel || "Cathode (−)", at: [200, 110], label: [262, 70] },
    { key: "electrolyte", name: d.electrolyte || "Electrolyte", at: [150, 150], label: [262, 165] },
    { key: "battery", name: "Battery", at: [150, 22], label: [215, 18] },
  ];
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <path d="M60,80 L60,185 L240,185 L240,80" fill="none" stroke={INK} strokeWidth="1.8" />
      <rect x={61} y={100} width={178} height={84} fill="#eef" />
      {line(61, 100, 239, 100, { strokeWidth: 0.8 })}
      <rect x={93} y={70} width={14} height={90} fill="#fff" stroke={INK} strokeWidth="1.5" />
      <rect x={193} y={70} width={14} height={90} fill="#fff" stroke={INK} strokeWidth="1.5" />
      {line(100, 70, 100, 22)}{line(100, 22, 144, 22)}{line(156, 22, 200, 22)}{line(200, 22, 200, 70)}
      {line(144, 12, 144, 32, { strokeWidth: 1.6 })}{line(156, 16, 156, 28, { strokeWidth: 3 })}
      <Lbl x={144} y={40} size={8}>+</Lbl><Lbl x={156} y={40} size={8}>−</Lbl>
      {d.bubbles !== false && [0, 1, 2].map((k) => <g key={k}><circle cx={88 - k * 2} cy={140 - k * 14} r="2.5" fill="none" stroke={INK} strokeWidth="0.8" /><circle cx={212 + k * 2} cy={140 - k * 14} r="2.5" fill="none" stroke={INK} strokeWidth="0.8" /></g>)}
      <Parts d={d} parts={parts} />
    </Svg>
  );
}

function Titration(d, ctx) {
  const parts = [
    { key: "burette", name: "Burette", at: [150, 50], label: [210, 40] },
    { key: "tap", name: "Tap", at: [158, 128], label: [215, 125] },
    { key: "clamp", name: "Retort stand & clamp", at: [80, 60], label: [20, 25], anchor: "start" },
    { key: "flask", name: "Conical flask", at: [175, 170], label: [235, 168] },
    { key: "tile", name: "White tile", at: [110, 196], label: [40, 180], anchor: "end" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={210} d={d}>
      <rect x={40} y={196} width={180} height={6} fill="#fff" stroke={INK} />
      {line(70, 196, 70, 15, { strokeWidth: 3 })}{line(70, 60, 140, 60, { strokeWidth: 2 })}
      <rect x={142} y={15} width={16} height={110} fill="#fff" stroke={INK} strokeWidth="1.5" />
      <rect x={143} y={45} width={14} height={79} fill="#eef" />
      {[30, 50, 70, 90, 110].map((y) => line(142, y, 150, y, { key: y, strokeWidth: 0.7 }))}
      <path d="M146,125 L148,140 L152,140 L154,125" fill="#fff" stroke={INK} />
      <rect x={140} y={126} width={20} height={5} fill={INK} />
      <path d="M140,150 L140,165 L118,192 L182,192 L160,165 L160,150" fill="#fff" stroke={INK} strokeWidth="1.5" />
      <path d="M124,185 L176,185 L182,192 L118,192 Z" fill="#eef" />
      <Parts d={d} parts={parts} size={9} />
    </Svg>
  );
}

function Distillation(d, ctx) {
  const parts = [
    { key: "thermometer", name: "Thermometer", at: [70, 30], label: [20, 14], anchor: "start" },
    { key: "flask", name: "Distillation flask", at: [70, 140], label: [10, 190], anchor: "start" },
    { key: "condenser", name: "Liebig condenser", at: [175, 92], label: [190, 55], anchor: "start" },
    { key: "waterIn", name: "Water in", at: [237, 132], label: [262, 150], anchor: "start" },
    { key: "waterOut", name: "Water out", at: [128, 62], label: [130, 30], anchor: "start" },
    { key: "receiver", name: "Distillate", at: [268, 180], label: [262, 196], anchor: "end" },
    { key: "heat", name: "Heat", at: [70, 186], label: [110, 196], anchor: "start" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={205} d={d}>
      <circle cx={70} cy={140} r={32} fill="#fff" stroke={INK} strokeWidth="1.6" />
      <path d="M40,150 A32,32 0 0 0 100,150 Z" fill="#eef" />
      <rect x={62} y={70} width={16} height={42} fill="#fff" stroke={INK} strokeWidth="1.5" />
      {line(70, 20, 70, 100, { strokeWidth: 1.4 })}<circle cx={70} cy={100} r="3" fill={INK} />
      {line(78, 82, 110, 82, { strokeWidth: 1.5 })}
      <polygon points="110,72 250,128 244,142 104,86" fill="#fff" stroke={INK} strokeWidth="1.5" />
      {line(110, 82, 252, 138, { strokeWidth: 1 })}
      {line(128, 79, 128, 62, { strokeWidth: 1.4 })}{line(237, 133, 237, 150, { strokeWidth: 1.4 })}
      {line(252, 138, 262, 160, { strokeWidth: 1.5 })}
      <path d="M250,160 L250,195 L285,195 L285,160" fill="none" stroke={INK} strokeWidth="1.5" />
      <rect x={251} y={182} width={33} height={12} fill="#eef" />
      <path d="M62,186 q4,-10 8,0 q4,-10 8,0" fill="none" stroke={INK} />
      <Parts d={d} parts={parts} size={8.5} />
    </Svg>
  );
}

/** Gas collection: method "over-water" | "upward-delivery" (downward displacement of air, dense gases) | "downward-delivery" (upward displacement, light gases) | "syringe" */
function GasCollection(d, ctx) {
  const method = d.method || "over-water";
  const gen = (
    <g>
      <path d="M30,80 L30,180 L90,180 L90,80" fill="#fff" stroke={INK} strokeWidth="1.6" />
      <rect x={31} y={140} width={58} height={39} fill="#eef" />
      <rect x={26} y={72} width={68} height={10} fill="#fff" stroke={INK} />
      {line(45, 40, 45, 120)}{line(45, 40, 45, 30)}<path d="M37,30 L53,30 L47,40 L43,40 Z" fill="#fff" stroke={INK} />
      {line(75, 72, 75, 50)}
    </g>
  );
  let rest;
  if (method === "over-water") {
    rest = (
      <g>
        {line(75, 50, 190, 50)}{line(190, 50, 190, 160)}
        <path d="M140,110 L140,190 L270,190 L270,110" fill="none" stroke={INK} strokeWidth="1.6" />
        <rect x={141} y={125} width={128} height={64} fill="#eef" />
        <rect x={175} y={70} width={40} height={95} fill="#fff" stroke={INK} strokeWidth="1.5" />
        <rect x={176} y={125} width={38} height={39} fill="#eef" />
        {line(190, 50, 190, 160)}
        <rect x={165} y={165} width={60} height={8} fill="#fff" stroke={INK} />
      </g>
    );
  } else if (method === "syringe") {
    rest = <g>{line(75, 50, 150, 50)}<rect x={150} y={38} width={110} height={24} fill="#fff" stroke={INK} strokeWidth="1.5" />{line(200, 40, 200, 60, { strokeWidth: 2 })}{line(200, 50, 285, 50, { strokeWidth: 2 })}</g>;
  } else {
    const up = method === "downward-delivery"; // jar inverted, tube goes up into it (light gases e.g. H2, NH3)
    rest = up ? (
      <g>{line(75, 50, 130, 50)}{line(130, 50, 130, 185)}{line(130, 185, 200, 185)}{line(200, 185, 200, 75)}
        <path d="M175,155 L175,60 L225,60 L225,155" fill="none" stroke={INK} strokeWidth="1.5" /></g>
    ) : (
      <g>{line(75, 50, 200, 50)}{line(200, 50, 200, 170)}
        <path d="M175,80 L175,180 L225,180 L225,80" fill="none" stroke={INK} strokeWidth="1.5" /></g>
    );
  }
  const nameOf = { "over-water": "Collection over water", "upward-delivery": "Upward delivery (downward displacement of air)", "downward-delivery": "Downward delivery (upward displacement of air)", syringe: "Gas syringe" };
  return (
    <Svg ctx={ctx} w={300} h={210} d={d}>
      {gen}{rest}
      <Lbl x={150} y={204} size={9.5}>{d.label ?? (d.showMethod ? nameOf[method] : "")}</Lbl>
      {d.gasLabel && <Lbl x={240} y={60} size={10} bold anchor="start">{d.gasLabel}</Lbl>}
    </Svg>
  );
}

/** Energy profile diagram: kind "exothermic" | "endothermic"; catalyst: true adds dashed lower hump. */
function EnergyProfile(d, ctx) {
  const exo = (d.kind || "exothermic") === "exothermic";
  const yR = exo ? 110 : 150, yP = exo ? 150 : 110, yT = 40;
  const x0 = 45, x1 = 280;
  const pathFor = (peak) => `M${x0},${yR} L95,${yR} C135,${yR} 135,${peak} 165,${peak} C195,${peak} 195,${yP} 235,${yP} L${x1},${yP}`;
  const L = d.labelsText || {};
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <Arrow ctx={ctx} x1={x0 - 10} y1={185} x2={x0 - 10} y2={12} small />
      <Arrow ctx={ctx} x1={x0 - 10} y1={185} x2={290} y2={185} small />
      <Lbl x={20} y={100} size={10} rotate={-90}>{d.yLabel ?? "Energy"}</Lbl>
      <Lbl x={170} y={196} size={10}>{d.xLabel ?? "Reaction path"}</Lbl>
      <path d={pathFor(yT)} fill="none" stroke={INK} strokeWidth="1.8" />
      {d.catalyst && <path d={pathFor(yT + 40)} fill="none" stroke={INK} strokeWidth="1.4" strokeDasharray="5 3" />}
      <Lbl x={70} y={yR - 9} size={9.5}>{L.reactants ?? "Reactants"}</Lbl>
      <Lbl x={258} y={yP - 9} size={9.5}>{L.products ?? "Products"}</Lbl>
      {d.showEa !== false && <><Arrow ctx={ctx} x1={110} y1={yR} x2={110} y2={yT + 2} both small w={1} />{line(110, yT, 165, yT, { ...dash, strokeWidth: 0.7 })}<Lbl x={104} y={(yR + yT) / 2} size={10} anchor="end">{L.Ea ?? "E_a"}</Lbl></>}
      {d.showDH !== false && <>{line(225, yR, 270, yR, { ...dash, strokeWidth: 0.7 })}<Arrow ctx={ctx} x1={262} y1={yR} x2={262} y2={yP} small w={1} /><Lbl x={266} y={(yR + yP) / 2} size={10} anchor="start">{L.dH ?? "ΔH"}</Lbl></>}
      {d.catalyst && <Lbl x={165} y={yT + 50} size={8.5}>catalysed</Lbl>}
    </Svg>
  );
}

/** Rate graph: volume of gas / mass loss vs time. curves:[{label, final, k}] */
function RateGraph(d, ctx) {
  const curves = arr(d.curves).length ? d.curves : [{ label: d.label || "", final: 60, k: 0.15 }];
  const tmax = num(d.tmax, 30);
  const maxV = Math.max(...curves.map((c) => num(c.final, 60)));
  return Plot({
    ...d, xRange: [0, tmax], yRange: [0, maxV * 1.25], xLabel: d.xLabel || "Time (s)", yLabel: d.yLabel || "Volume of gas (cm^3)",
    curves: curves.map((c) => ({ fn: `${num(c.final, 60)}*(1-exp(-${num(c.k, 0.15)}*x))`, label: c.label, dashed: c.dashed, domain: [0, tmax], labelAt: c.labelAt })),
    noNumbers: d.noNumbers ?? true,
  }, ctx);
}

/* ===================================================================== */
/* 14. BIOLOGY (schematic, labelled — use labels:"letters" for "part X")   */
/* ===================================================================== */

function AnimalCell(d, ctx) {
  const parts = [
    { key: "membrane", name: "Cell membrane", at: [258, 100], label: [272, 140], anchor: "end" },
    { key: "cytoplasm", name: "Cytoplasm", at: [200, 140], label: [240, 188], anchor: "start" },
    { key: "nucleus", name: "Nucleus", at: [150, 85], label: [60, 18], anchor: "start" },
    { key: "nucleolus", name: "Nucleolus", at: [148, 98], label: [20, 70], anchor: "start" },
    { key: "mitochondrion", name: "Mitochondrion", at: [95, 130], label: [14, 165], anchor: "start" },
    { key: "vacuole", name: "Small vacuole", at: [200, 70], label: [230, 22], anchor: "start" },
    { key: "ribosome", name: "Ribosomes", at: [180, 120], label: [270, 100], anchor: "end" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <path d="M60,100 C55,45 120,30 160,35 C215,38 262,60 258,105 C255,150 215,172 155,170 C95,168 63,150 60,100 Z" fill="#fff" stroke={INK} strokeWidth="1.8" />
      <circle cx={150} cy={92} r={26} fill="#f2f2f2" stroke={INK} strokeWidth="1.5" />
      <circle cx={148} cy={98} r={7} fill="#bbb" stroke={INK} />
      <ellipse cx={95} cy={130} rx={18} ry={8} fill="#fff" stroke={INK} transform="rotate(-20 95 130)" />
      <path d="M82,132 q4,-6 8,0 q4,6 8,0 q4,-6 8,0" fill="none" stroke={INK} strokeWidth="0.8" />
      <circle cx={200} cy={70} r={8} fill="#fff" stroke={INK} />
      {[[180, 120], [190, 128], [172, 132], [120, 60], [210, 110], [110, 150]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.6" fill={INK} />)}
      <Parts d={d} parts={parts} size={8.5} />
    </Svg>
  );
}

function PlantCell(d, ctx) {
  const parts = [
    { key: "wall", name: "Cell wall", at: [55, 60], label: [14, 30], anchor: "start" },
    { key: "membrane", name: "Cell membrane", at: [63, 120], label: [14, 190], anchor: "start" },
    { key: "vacuole", name: "Vacuole (cell sap)", at: [160, 110], label: [200, 196], anchor: "start" },
    { key: "nucleus", name: "Nucleus", at: [92, 70], label: [120, 14], anchor: "start" },
    { key: "chloroplast", name: "Chloroplast", at: [228, 72], label: [270, 30], anchor: "end" },
    { key: "cytoplasm", name: "Cytoplasm", at: [235, 160], label: [290, 120], anchor: "end" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <rect x={55} y={30} width={200} height={150} rx={6} fill="#fff" stroke={INK} strokeWidth="3" />
      <rect x={63} y={38} width={184} height={134} rx={4} fill="#fff" stroke={INK} strokeWidth="1" />
      <rect x={110} y={65} width={110} height={90} rx={30} fill="#f4f4f4" stroke={INK} strokeWidth="1.2" />
      <circle cx={92} cy={70} r={15} fill="#e8e8e8" stroke={INK} strokeWidth="1.4" />
      {[[228, 72], [232, 120], [80, 150], [150, 50], [200, 165]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx={9} ry={5} fill="#ccc" stroke={INK} />)}
      <Parts d={d} parts={parts} size={8.5} />
    </Svg>
  );
}

function Heart(d, ctx) {
  const parts = [
    { key: "aorta", name: "Aorta", at: [160, 22], label: [200, 10], anchor: "start" },
    { key: "venaCava", name: "Vena cava", at: [92, 40], label: [10, 20], anchor: "start" },
    { key: "pulmonaryArtery", name: "Pulmonary artery", at: [135, 30], label: [10, 45], anchor: "start" },
    { key: "pulmonaryVein", name: "Pulmonary vein", at: [222, 70], label: [290, 50], anchor: "end" },
    { key: "rightAtrium", name: "Right atrium", at: [105, 82], label: [10, 82], anchor: "start" },
    { key: "leftAtrium", name: "Left atrium", at: [195, 82], label: [290, 88], anchor: "end" },
    { key: "rightVentricle", name: "Right ventricle", at: [115, 140], label: [10, 140], anchor: "start" },
    { key: "leftVentricle", name: "Left ventricle", at: [188, 140], label: [290, 140], anchor: "end" },
    { key: "septum", name: "Septum", at: [150, 150], label: [150, 196], anchor: "middle" },
    { key: "tricuspid", name: "Tricuspid valve", at: [110, 108], label: [10, 112], anchor: "start" },
    { key: "bicuspid", name: "Bicuspid valve", at: [190, 108], label: [290, 114], anchor: "end" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={205} d={d}>
      <path d="M78,60 C78,40 140,45 150,55 C160,45 222,40 222,60 L225,120 C225,160 180,185 150,188 C120,185 75,160 75,120 Z" fill="#fff" stroke={INK} strokeWidth="2" />
      {line(150, 55, 150, 186, { strokeWidth: 3 })}
      {line(78, 105, 147, 105, { strokeWidth: 1.2 })}{line(153, 105, 223, 105, { strokeWidth: 1.2 })}
      <path d="M95,105 l8,10 M125,105 l-8,10 M175,105 l8,10 M205,105 l-8,10" stroke={INK} strokeWidth="1.5" />
      {/* vessels */}
      <path d="M145,55 L145,25 Q160,8 180,22 L180,35" fill="none" stroke={INK} strokeWidth="1.6" />
      <path d="M155,55 L155,32 Q162,22 172,30" fill="none" stroke={INK} strokeWidth="1.2" />
      <path d="M125,55 L125,30 L140,30" fill="none" stroke={INK} strokeWidth="1.4" />
      <path d="M90,62 L90,25 M100,58 L100,25" fill="none" stroke={INK} strokeWidth="1.4" />
      <path d="M222,65 L245,62 M222,78 L245,80" fill="none" stroke={INK} strokeWidth="1.4" />
      <Parts d={d} parts={parts} size={8} />
    </Svg>
  );
}

function DigestiveSystem(d, ctx) {
  const parts = [
    { key: "mouth", name: "Mouth", at: [150, 14], label: [210, 10], anchor: "start" },
    { key: "oesophagus", name: "Oesophagus", at: [150, 45], label: [210, 40], anchor: "start" },
    { key: "liver", name: "Liver", at: [110, 85], label: [20, 70], anchor: "start" },
    { key: "gallBladder", name: "Gall bladder", at: [120, 103], label: [20, 100], anchor: "start" },
    { key: "stomach", name: "Stomach", at: [180, 88], label: [250, 78], anchor: "start" },
    { key: "pancreas", name: "Pancreas", at: [175, 112], label: [250, 108], anchor: "start" },
    { key: "smallIntestine", name: "Small intestine (ileum)", at: [155, 150], label: [190, 205], anchor: "start" },
    { key: "largeIntestine", name: "Large intestine (colon)", at: [215, 150], label: [250, 150], anchor: "start" },
    { key: "appendix", name: "Appendix", at: [98, 182], label: [20, 175], anchor: "start" },
    { key: "rectum", name: "Rectum", at: [150, 195], label: [20, 205], anchor: "start" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={215} d={d}>
      <path d="M140,10 Q150,4 160,10 L156,18 L144,18 Z" fill="#fff" stroke={INK} />
      {line(147, 18, 147, 70)}{line(153, 18, 153, 66)}
      <path d="M150,66 C175,55 205,70 200,95 C196,115 165,118 150,105" fill="#fff" stroke={INK} strokeWidth="1.6" />
      <path d="M80,70 C110,55 150,65 152,72 C140,95 110,100 82,92 Z" fill="#f2f2f2" stroke={INK} strokeWidth="1.5" />
      <ellipse cx={120} cy={103} rx={7} ry={5} fill="#fff" stroke={INK} />
      <path d="M150,110 C160,118 190,118 200,108" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" opacity="0.35" />
      <path d="M105,125 L105,175 L215,175 L215,125 Z" fill="none" stroke={INK} strokeWidth="9" strokeLinejoin="round" opacity="0.25" />
      <path d="M105,125 L215,125 L215,175 M105,125 L105,175" fill="none" stroke={INK} strokeWidth="1.4" />
      <path d="M150,108 C130,120 125,135 140,138 C165,142 185,135 175,148 C160,160 130,150 125,162 C120,170 160,172 170,160" fill="none" stroke={INK} strokeWidth="1.5" />
      <path d="M105,175 L100,185" stroke={INK} strokeWidth="1.5" />
      <path d="M215,175 L160,180 L150,200" fill="none" stroke={INK} strokeWidth="1.5" />
      <Parts d={d} parts={parts} size={8} />
    </Svg>
  );
}

function Kidney(d, ctx) {
  const parts = [
    { key: "cortex", name: "Cortex", at: [95, 50], label: [20, 20], anchor: "start" },
    { key: "medulla", name: "Medulla", at: [120, 100], label: [20, 100], anchor: "start" },
    { key: "pelvis", name: "Pelvis", at: [178, 100], label: [255, 70], anchor: "start" },
    { key: "renalArtery", name: "Renal artery", at: [205, 85], label: [255, 92], anchor: "start" },
    { key: "renalVein", name: "Renal vein", at: [205, 112], label: [255, 114], anchor: "start" },
    { key: "ureter", name: "Ureter", at: [190, 160], label: [255, 165], anchor: "start" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <path d="M120,20 C60,20 50,90 65,130 C80,175 140,185 165,150 C150,125 150,80 165,55 C155,30 140,20 120,20 Z" fill="#fff" stroke={INK} strokeWidth="2" />
      <path d="M118,34 C75,36 68,95 78,128 C90,160 135,168 152,148 C140,125 140,80 152,60 C145,42 132,34 118,34 Z" fill="#f4f4f4" stroke={INK} strokeWidth="0.8" />
      {[[100, 70], [95, 105], [108, 135]].map(([x, y], i) => <path key={i} d={`M${x - 15},${y - 12} L${x + 25},${y} L${x - 15},${y + 12} Z`} fill="#ddd" stroke={INK} strokeWidth="0.8" />)}
      <path d="M152,70 C175,80 180,115 155,135" fill="#fff" stroke={INK} strokeWidth="1.3" />
      {line(160, 85, 230, 85, { strokeWidth: 2.5 })}{line(160, 112, 230, 112, { strokeWidth: 2.5, strokeDasharray: "6 2" })}
      <path d="M170,125 C185,140 188,160 190,195" fill="none" stroke={INK} strokeWidth="2.5" />
      <Parts d={d} parts={parts} size={8.5} />
    </Svg>
  );
}

function Nephron(d, ctx) {
  const parts = [
    { key: "glomerulus", name: "Glomerulus", at: [55, 50], label: [14, 18], anchor: "start" },
    { key: "bowman", name: "Bowman's capsule", at: [70, 66], label: [14, 98], anchor: "start" },
    { key: "pct", name: "Proximal convoluted tubule", at: [120, 45], label: [130, 14], anchor: "start" },
    { key: "loop", name: "Loop of Henle", at: [150, 175], label: [20, 185], anchor: "start" },
    { key: "dct", name: "Distal convoluted tubule", at: [205, 60], label: [215, 35], anchor: "start" },
    { key: "collecting", name: "Collecting duct", at: [255, 140], label: [290, 195], anchor: "end" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <circle cx={60} cy={55} r={20} fill="#fff" stroke={INK} strokeWidth="1.8" />
      <path d="M50,48 q5,-8 10,0 q5,8 10,0 M50,58 q5,-8 10,0 q5,8 10,0" fill="none" stroke={INK} />
      <path d="M78,48 C95,30 105,65 120,45 C135,25 145,60 140,80 L140,170 Q150,185 160,170 L160,90 C165,70 185,85 195,65 C205,45 225,70 240,55 L255,55 L255,195" fill="none" stroke={INK} strokeWidth="2" />
      <Parts d={d} parts={parts} size={8} />
    </Svg>
  );
}

function Neuron(d, ctx) {
  const parts = [
    { key: "dendrites", name: "Dendrites", at: [30, 60], label: [14, 20], anchor: "start" },
    { key: "cellBody", name: "Cell body", at: [60, 100], label: [40, 160], anchor: "start" },
    { key: "nucleus", name: "Nucleus", at: [60, 100], label: [95, 55], anchor: "start" },
    { key: "axon", name: "Axon", at: [150, 100], label: [150, 60], anchor: "middle" },
    { key: "myelin", name: "Myelin sheath", at: [190, 106], label: [190, 150], anchor: "middle" },
    { key: "node", name: "Node of Ranvier", at: [210, 100], label: [215, 60], anchor: "start" },
    { key: "terminal", name: "Axon terminals", at: [278, 100], label: [290, 160], anchor: "end" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={175} d={d}>
      <path d="M40,80 L60,78 L85,95 L85,105 L60,122 L40,118 L30,100 Z" fill="#f4f4f4" stroke={INK} strokeWidth="1.6" />
      <circle cx={60} cy={100} r={8} fill="#bbb" stroke={INK} />
      {[[40, 80, 20, 55], [30, 100, 8, 92], [40, 118, 22, 145], [60, 78, 55, 50], [60, 122, 62, 150]].map(([a, b, c, e], i) => <path key={i} d={`M${a},${b} L${c},${e} M${(a + c) / 2},${(b + e) / 2} l-8,-4`} stroke={INK} fill="none" />)}
      {line(85, 100, 270, 100, { strokeWidth: 1.6 })}
      {[105, 145, 185, 225].map((x) => <rect key={x} x={x} y={93} width={34} height={14} rx={7} fill="#fff" stroke={INK} />)}
      {[[270, 100, 285, 85], [270, 100, 288, 100], [270, 100, 285, 115]].map(([a, b, c, e], i) => <g key={i}>{line(a, b, c, e)}<circle cx={c} cy={e} r="2.5" fill={INK} /></g>)}
      <Parts d={d} parts={parts} size={8.5} />
    </Svg>
  );
}

function Flower(d, ctx) {
  const parts = [
    { key: "stigma", name: "Stigma", at: [150, 40], label: [60, 20], anchor: "start" },
    { key: "style", name: "Style", at: [150, 70], label: [60, 45], anchor: "start" },
    { key: "ovary", name: "Ovary", at: [150, 125], label: [60, 120], anchor: "end" },
    { key: "ovule", name: "Ovule", at: [146, 128], label: [60, 140], anchor: "end" },
    { key: "anther", name: "Anther", at: [195, 50], label: [250, 28], anchor: "start" },
    { key: "filament", name: "Filament", at: [188, 85], label: [250, 70], anchor: "start" },
    { key: "petal", name: "Petal", at: [225, 95], label: [255, 105], anchor: "start" },
    { key: "sepal", name: "Sepal", at: [200, 150], label: [250, 150], anchor: "start" },
    { key: "receptacle", name: "Receptacle", at: [150, 152], label: [60, 165], anchor: "end" },
    { key: "stalk", name: "Pedicel (flower stalk)", at: [150, 185], label: [180, 195], anchor: "start" },
  ];
  return (
    <Svg ctx={ctx} w={300} h={205} d={d}>
      {line(150, 150, 150, 200, { strokeWidth: 3 })}
      <path d="M115,145 Q150,165 185,145 L180,150 Q150,160 120,150 Z" fill="#ddd" stroke={INK} />
      <path d="M120,145 C80,140 70,90 90,60 C105,90 115,115 132,138" fill="#fff" stroke={INK} strokeWidth="1.5" />
      <path d="M180,145 C220,140 230,90 210,60 C195,90 185,115 168,138" fill="#fff" stroke={INK} strokeWidth="1.5" />
      <path d="M128,148 Q105,150 95,165 M172,148 Q195,150 205,165" fill="none" stroke={INK} strokeWidth="1.5" />
      <ellipse cx={150} cy={127} rx={16} ry={20} fill="#f4f4f4" stroke={INK} strokeWidth="1.5" />
      {[[146, 120], [154, 128], [146, 136]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="3" ry="4" fill="#fff" stroke={INK} />)}
      {line(150, 107, 150, 45, { strokeWidth: 2 })}
      <ellipse cx={150} cy={40} rx={9} ry={5} fill="#ccc" stroke={INK} />
      {[[112, 50, 128, 132], [188, 50, 172, 132]].map(([ax, ay, bx, by], i) => <g key={i}>{line(ax, ay + 8, bx, by)}<ellipse cx={ax} cy={ay} rx={5} ry={9} fill="#ddd" stroke={INK} /></g>)}
      {line(195, 58, 175, 130)}<ellipse cx={196} cy={50} rx={5} ry={9} fill="#ddd" stroke={INK} />
      <Parts d={d} parts={parts} size={8.5} />
    </Svg>
  );
}

function LeafSection(d, ctx) {
  const parts = [
    { key: "cuticle", name: "Waxy cuticle", at: [60, 22], label: [14, 10], anchor: "start" },
    { key: "upperEpidermis", name: "Upper epidermis", at: [250, 32], label: [290, 14], anchor: "end" },
    { key: "palisade", name: "Palisade mesophyll", at: [250, 60], label: [292, 56], anchor: "end" },
    { key: "spongy", name: "Spongy mesophyll", at: [250, 120], label: [292, 108], anchor: "end" },
    { key: "vein", name: "Vascular bundle (xylem & phloem)", at: [150, 112], label: [110, 196], anchor: "end" },
    { key: "airSpace", name: "Air space", at: [80, 128], label: [14, 112], anchor: "start" },
    { key: "lowerEpidermis", name: "Lower epidermis", at: [250, 158], label: [292, 160], anchor: "end" },
    { key: "stoma", name: "Stoma", at: [200, 160], label: [215, 196], anchor: "start" },
    { key: "guardCell", name: "Guard cell", at: [190, 160], label: [150, 196], anchor: "start" },
  ];
  const cells = [];
  for (let x = 20; x < 280; x += 20) cells.push(<rect key={"u" + x} x={x} y={25} width={20} height={14} fill="#fff" stroke={INK} strokeWidth="0.8" />);
  for (let x = 20; x < 280; x += 13) cells.push(<rect key={"p" + x} x={x + 1} y={40} width={11} height={40} rx={4} fill="#eee" stroke={INK} strokeWidth="0.8" />);
  const sp = [[40, 95], [70, 110], [100, 100], [190, 100], [220, 115], [250, 100], [45, 135], [115, 138], [240, 138], [270, 125], [210, 140]];
  sp.forEach(([x, y], i) => cells.push(<ellipse key={"s" + i} cx={x} cy={y} rx={14} ry={10} fill="#f6f6f6" stroke={INK} strokeWidth="0.8" />));
  for (let x = 20; x < 280; x += 20) if (x !== 180) cells.push(<rect key={"l" + x} x={x} y={150} width={20} height={14} fill="#fff" stroke={INK} strokeWidth="0.8" />);
  return (
    <Svg ctx={ctx} w={300} h={205} d={d}>
      <rect x={20} y={20} width={260} height={5} fill="#ccc" stroke={INK} strokeWidth="0.6" />
      {cells}
      <circle cx={150} cy={112} r={18} fill="#ddd" stroke={INK} strokeWidth="1.2" />
      <circle cx={150} cy={106} r={6} fill="#fff" stroke={INK} /><circle cx={150} cy={120} r={5} fill="#bbb" stroke={INK} />
      <ellipse cx={186} cy={158} rx={5} ry={8} fill="#ccc" stroke={INK} /><ellipse cx={196} cy={158} rx={5} ry={8} fill="#ccc" stroke={INK} />
      <Parts d={d} parts={parts} size={8} />
    </Svg>
  );
}

function DNA(d, ctx) {
  const rungs = [];
  let p1 = "", p2 = "";
  const pairs = arr(d.pairs).length ? d.pairs : ["A-T", "C-G", "G-C", "T-A", "A-T", "G-C", "C-G", "T-A"];
  for (let x = 20; x <= 280; x += 3) {
    const y1 = 95 + Math.sin((x - 20) / 30) * 45, y2 = 95 - Math.sin((x - 20) / 30) * 45;
    p1 += `${x === 20 ? "M" : "L"}${x},${y1} `; p2 += `${x === 20 ? "M" : "L"}${x},${y2} `;
  }
  pairs.forEach((pr, i) => {
    const x = 32 + i * (240 / (pairs.length - 1 || 1)), y1 = 95 + Math.sin((x - 20) / 30) * 45, y2 = 95 - Math.sin((x - 20) / 30) * 45;
    const [a, b] = String(pr).split("-");
    rungs.push(<g key={i}>{line(x, y1, x, y2, { strokeWidth: 1.2 })}
      {Math.abs(y1 - y2) > 30 && d.showBases !== false && <><Lbl x={x + 6} y={y1 + (y1 > y2 ? -8 : 8)} size={8.5} bold>{a}</Lbl><Lbl x={x + 6} y={y2 + (y2 > y1 ? -8 : 8)} size={8.5} bold>{b}</Lbl></>}</g>);
  });
  return (
    <Svg ctx={ctx} w={300} h={190} d={d}>
      {rungs}
      <path d={p1} fill="none" stroke={INK} strokeWidth="2.4" /><path d={p2} fill="none" stroke={INK} strokeWidth="2.4" />
      {d.labels !== "none" && <><Lbl x={150} y={176} size={9}>{d.caption ?? "Sugar-phosphate backbone with paired bases (A–T, C–G)"}</Lbl></>}
    </Svg>
  );
}

function FoodChain(d, ctx) {
  const org = arr(d.organisms);
  if (!org.length) throw new Error("food-chain needs organisms");
  const n = org.length, gap = 300 / n;
  return (
    <Svg ctx={ctx} w={300} h={90} d={d}>
      {org.map((o, i) => (
        <g key={i}>
          <rect x={gap * i + 4} y={30} width={gap - 22} height={30} rx={5} fill="#fff" stroke={INK} strokeWidth="1.3" />
          <Lbl x={gap * i + 4 + (gap - 22) / 2} y={45} size={Math.min(9, (gap - 28) / (String(o).length * 0.6))} bold>{o}</Lbl>
          {i < n - 1 && <Arrow ctx={ctx} x1={gap * (i + 1) - 17} y1={45} x2={gap * (i + 1) + 3} y2={45} small />}
          {d.showLevels && <Lbl x={gap * i + 4 + (gap - 22) / 2} y={72} size={7.5}>{["Producer", "Primary consumer", "Secondary consumer", "Tertiary consumer", "Quaternary"][i] || ""}</Lbl>}
        </g>
      ))}
    </Svg>
  );
}

function FoodWeb(d, ctx) {
  const levels = arr(d.levels); // bottom (producers) first
  if (!levels.length) throw new Error("food-web needs levels");
  const H = 50 + levels.length * 45, pos = {};
  levels.forEach((lv, li) => lv.forEach((nm, k) => { pos[nm] = [(300 / (lv.length + 1)) * (k + 1), H - 25 - li * 45]; }));
  return (
    <Svg ctx={ctx} w={300} h={H} d={d}>
      {arr(d.links).map(([a, b], k) => {
        const A = pos[a], B = pos[b]; if (!A || !B) return null;
        const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
        return <Arrow key={k} ctx={ctx} x1={A[0] + (dx / L) * 12} y1={A[1] + (dy / L) * 12} x2={B[0] - (dx / L) * 12} y2={B[1] - (dy / L) * 12} small w={1.1} />;
      })}
      {Object.entries(pos).map(([nm, [x, y]]) => <g key={nm}><rect x={x - 34} y={y - 9} width={68} height={18} rx={4} fill="#fff" stroke={INK} /><Lbl x={x} y={y} size={8.5} bold>{nm}</Lbl></g>)}
    </Svg>
  );
}

function EcoPyramid(d, ctx) {
  const lv = arr(d.levels);
  if (!lv.length) throw new Error("ecological-pyramid needs levels");
  const n = lv.length, H = 30 + n * 34, maxV = Math.max(...lv.map((l) => num(l.value, 1)));
  const proportional = d.proportional ?? lv.every((l) => l.value != null);
  return (
    <Svg ctx={ctx} w={300} h={H + 10} d={d}>
      {lv.map((l, i) => {
        const w = proportional ? Math.max(30, (num(l.value, 1) / maxV) * 250) : 250 - i * (200 / n);
        const y = H - (i + 1) * 34;
        return <g key={i}><rect x={150 - w / 2} y={y} width={w} height={30} fill={i % 2 ? "#eee" : "#fff"} stroke={INK} strokeWidth="1.2" />
          <Lbl x={150} y={y + 15} size={9.5} bold>{[l.label, l.value != null && d.showValues !== false ? `(${l.value})` : null].filter(Boolean).join(" ")}</Lbl></g>;
      })}
      {d.kind && <Lbl x={150} y={H + 4} size={9.5}>{`Pyramid of ${d.kind}`}</Lbl>}
    </Svg>
  );
}

/* ===================================================================== */
/* 15. ECONOMICS                                                          */
/* ===================================================================== */

/** Demand & supply. shift: "demand-right"|"demand-left"|"supply-right"|"supply-left"; showEquilibrium (default true) */
function DemandSupply(d, ctx) {
  const lines = [];
  const showS = d.showSupply !== false, showD = d.showDemand !== false;
  if (showD) lines.push({ a: 1, b: 1, c: 10, label: d.demandLabel || "D" });
  if (showS) lines.push({ a: -1, b: 1, c: 0, label: d.supplyLabel || "S" });
  const sh = d.shift;
  if (sh === "demand-right") lines.push({ a: 1, b: 1, c: 12.5, label: "D_1", dashed: true });
  if (sh === "demand-left") lines.push({ a: 1, b: 1, c: 7.5, label: "D_1", dashed: true });
  if (sh === "supply-right") lines.push({ a: -1, b: 1, c: -2.5, label: "S_1", dashed: true });
  if (sh === "supply-left") lines.push({ a: -1, b: 1, c: 2.5, label: "S_1", dashed: true });
  const pts = [];
  if (showS && showD && d.showEquilibrium !== false) pts.push({ x: 5, y: 5, label: d.eqLabel || "E", drop: true });
  if (sh && showS && showD && d.showEquilibrium !== false) {
    const L2 = lines[2], dem = sh.startsWith("demand");
    // intersect shifted curve with the unshifted other curve
    const x = dem ? L2.c / 2 : (10 - L2.c) / 2, y = dem ? L2.c / 2 : (10 + L2.c) / 2;
    pts.push({ x, y, label: "E_1", drop: true });
  }
  return Plot({
    ...d, xRange: [0, 11], yRange: [0, 11], xLabel: d.xLabel || "Quantity", yLabel: d.yLabel || "Price",
    lines, points: pts, noNumbers: true, ticks: false,
    texts: d.showEquilibrium === false ? [] : [{ x: -0.45, y: 5, text: d.priceLabel || "P_e", size: 9.5 }, { x: 5, y: -0.55, text: d.qtyLabel || "Q_e", size: 9.5 }],
  }, ctx);
}

/** Production possibility curve: points [{x,y,label}] in 0-10 units, axis labels for two goods. */
function PPC(d, ctx) {
  return Plot({
    ...d, xRange: [0, 11], yRange: [0, 11], xLabel: d.xLabel || "Good X", yLabel: d.yLabel || "Good Y",
    curves: [{ fn: "sqrt(100-x^2)", domain: [0, 10], label: d.curveLabel || "PPC", labelAt: 7 },
      ...(d.shiftOut ? [{ fn: "sqrt(121-x^2)*0.9", domain: [0, 11], dashed: true, label: "PPC_1", labelAt: 9 }] : [])],
    points: arr(d.points).length ? d.points : [],
    noNumbers: true, ticks: false,
  }, ctx);
}

/** Cost / revenue curves: preset U-shaped MC & AC with optional AR=MR line */
function CostCurves(d, ctx) {
  return Plot({
    ...d, xRange: [0, 10], yRange: [0, 10], xLabel: d.xLabel || "Output", yLabel: d.yLabel || "Cost / Revenue",
    curves: [
      { fn: "0.35*(x-4)^2+2", domain: [0.8, 8.8], label: "MC" },
      { fn: "0.18*(x-5.2)^2+3.3", domain: [0.5, 9.8], label: "AC" },
      ...(d.showAVC ? [{ fn: "0.16*(x-4.6)^2+2.5", domain: [0.5, 9.8], label: "AVC", dashed: true }] : []),
    ],
    lines: d.price ? [{ a: 0, b: 1, c: num(d.price, 5), label: d.priceLabel || "AR = MR" }] : [],
    noNumbers: true, ticks: false,
  }, ctx);
}

/* ===================================================================== */
/* 16. GEOGRAPHY                                                          */
/* ===================================================================== */

function Compass(d, ctx) {
  const cx = 150, cy = 100, R = 72, n = num(d.points, 8);
  const names16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const names = n === 16 ? names16 : n === 4 ? ["N", "E", "S", "W"] : names16.filter((_, i) => i % 2 === 0);
  const hide = arr(d.hide);
  return (
    <Svg ctx={ctx} w={300} h={205} d={d}>
      <circle cx={cx} cy={cy} r={R} fill="none" stroke={INK} strokeWidth="1" />
      {names.map((nm, i) => {
        const a = 90 - (360 / names.length) * i, main = i % (names.length / 4) === 0;
        const r = main ? R : R * 0.7;
        return <g key={nm}>
          <Arrow ctx={ctx} x1={cx} y1={cy} x2={cx + r * Math.cos(rad(a))} y2={cy - r * Math.sin(rad(a))} small w={main ? 1.6 : 1} />
          <Lbl x={cx + (R + 14) * Math.cos(rad(a))} y={cy - (R + 12) * Math.sin(rad(a))} size={main ? 11 : 8.5} bold={main}>{hide.includes(nm) ? (d.hideAs || "?") : nm}</Lbl>
        </g>;
      })}
      {arr(d.arrows).map((a, k) => <g key={"x" + k}><Arrow ctx={ctx} x1={cx} y1={cy} x2={cx + R * 0.9 * Math.sin(rad(num(a.bearing)))} y2={cy - R * 0.9 * Math.cos(rad(num(a.bearing)))} w={2.2} />
        {a.label && <Lbl x={cx + R * 0.55 * Math.sin(rad(num(a.bearing))) + 8} y={cy - R * 0.55 * Math.cos(rad(num(a.bearing)))} size={10} bold anchor="start">{a.label}</Lbl>}</g>)}
    </Svg>
  );
}

/** Contours: kind "hill"|"valley"|"ridge"|"spur"|"plateau"|"col"|"steep-gentle"; heights[] labels; crossSection:true */
function Contour(d, ctx) {
  const kind = d.kind || "hill";
  const hs = arr(d.heights).length ? d.heights : [100, 200, 300, 400];
  const n = hs.length, cx = 150, cy = 95;
  const blob = (k, sx = 1, sy = 1, ox = 0) => {
    const r = 18 + (n - 1 - k) * 18;
    let p = "";
    for (let t = 0; t <= 360; t += 10) {
      const w = 1 + 0.08 * Math.sin(rad(t * 3 + k * 40));
      const x = cx + ox + r * sx * w * Math.cos(rad(t)), y = cy - r * sy * w * Math.sin(rad(t));
      p += `${t ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)} `;
    }
    return p + "Z";
  };
  const shapes = [];
  if (kind === "hill" || kind === "plateau" || kind === "steep-gentle") {
    hs.forEach((h, k) => {
      const ox = kind === "steep-gentle" ? -(n - 1 - k) * 8 : 0;
      const sx = kind === "plateau" && k === n - 1 ? 2.2 : 1.3;
      shapes.push(<path key={k} d={blob(k, sx, 0.95, ox)} fill="none" stroke={INK} strokeWidth="1.2" />);
      const rr = 18 + (n - 1 - k) * 18;
      shapes.push(<Lbl key={"l" + k} x={cx + ox + rr * sx * Math.cos(rad(40))} y={cy - rr * 0.95 * Math.sin(rad(40))} size={8}>{h}</Lbl>);
    });
  } else if (kind === "valley" || kind === "spur") {
    // V-shapes: valley Vs point upstream (to higher ground); spur Vs point downhill
    hs.forEach((h, k) => {
      const y = kind === "valley" ? 40 + k * 32 : 170 - k * 32;
      const tip = kind === "valley" ? y - 30 : y + 30;
      shapes.push(<path key={k} d={`M20,${y} Q90,${y} 150,${tip} Q210,${y} 280,${y}`} fill="none" stroke={INK} strokeWidth="1.2" />);
      shapes.push(<Lbl key={"l" + k} x={24} y={y - 6} size={8} anchor="start">{kind === "valley" ? hs[n - 1 - k] : hs[k]}</Lbl>);
    });
    if (kind === "valley") shapes.push(<path key="river" d="M150,186 L150,20" stroke={INK} strokeWidth="1.5" strokeDasharray="6 3" />);
  } else if (kind === "ridge" || kind === "col") {
    hs.forEach((h, k) => {
      const r = 20 + (n - 1 - k) * 16;
      if (kind === "col" && k === n - 1) {
        shapes.push(<ellipse key={k + "a"} cx={85} cy={cy} rx={40} ry={30} fill="none" stroke={INK} strokeWidth="1.2" />);
        shapes.push(<ellipse key={k + "b"} cx={215} cy={cy} rx={40} ry={30} fill="none" stroke={INK} strokeWidth="1.2" />);
      } else shapes.push(<ellipse key={k} cx={cx} cy={cy} rx={r * 2.3} ry={r} fill="none" stroke={INK} strokeWidth="1.2" />);
      shapes.push(<Lbl key={"l" + k} x={cx} y={cy - (kind === "col" && k === n - 1 ? 30 : r) - 1} size={8}>{h}</Lbl>);
    });
  }
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <rect x={6} y={6} width={288} height={188} fill="#fff" stroke={INK} />
      {shapes}
      {d.crossSection && <><circle cx={30} cy={cy} r="2" fill={INK} /><circle cx={270} cy={cy} r="2" fill={INK} />{line(30, cy, 270, cy, dash)}<Lbl x={24} y={cy - 8} size={10} bold>X</Lbl><Lbl x={276} y={cy - 8} size={10} bold>Y</Lbl></>}
      <Arrow ctx={ctx} x1={275} y1={45} x2={275} y2={15} small /><Lbl x={275} y={52} size={9} bold>N</Lbl>
      {d.interval && <Lbl x={12} y={186} size={8} anchor="start">{`Contour interval: ${d.interval}`}</Lbl>}
    </Svg>
  );
}

/** Climate graph: 12 monthly rainfall bars (mm) + temperature line (°C). */
function ClimateGraph(d, ctx) {
  const rain = arr(d.rainfall).map(Number), temp = arr(d.temperature).map(Number);
  const months = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  const rMax = Math.max(100, Math.ceil(Math.max(0, ...rain) / 100) * 100), tMax = Math.max(40, Math.ceil(Math.max(0, ...temp) / 10) * 10);
  const X0 = 38, X1 = 262, Y0 = 170, Y1 = 18, slot = (X1 - X0) / 12;
  const yR = (v) => Y0 - (v / rMax) * (Y0 - Y1), yT = (v) => Y0 - (v / tMax) * (Y0 - Y1);
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      {line(X0, Y0, X1, Y0)}{line(X0, Y0, X0, Y1)}{line(X1, Y0, X1, Y1)}
      {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}>
        <Lbl x={X0 - 4} y={yR(f * rMax)} size={8} anchor="end">{fmtN(f * rMax)}</Lbl>
        <Lbl x={X1 + 4} y={yT(f * tMax)} size={8} anchor="start">{fmtN(f * tMax)}</Lbl></g>)}
      {rain.map((v, i) => <rect key={i} x={X0 + i * slot + 2} y={yR(v)} width={slot - 4} height={Y0 - yR(v)} fill={`url(#${ctx.id}-hatch)`} stroke={INK} strokeWidth="0.8" />)}
      {temp.length > 1 && <polyline points={temp.map((v, i) => `${X0 + (i + 0.5) * slot},${yT(v)}`).join(" ")} fill="none" stroke={INK} strokeWidth="2" />}
      {temp.map((v, i) => <circle key={i} cx={X0 + (i + 0.5) * slot} cy={yT(v)} r="2.2" fill={INK} />)}
      {months.map((m, i) => <Lbl key={i} x={X0 + (i + 0.5) * slot} y={Y0 + 9} size={8.5}>{m}</Lbl>)}
      <Lbl x={10} y={95} size={9} rotate={-90}>Rainfall (mm)</Lbl>
      <Lbl x={292} y={95} size={9} rotate={90}>Temperature (°C)</Lbl>
      {d.station && <Lbl x={150} y={194} size={9.5} bold>{d.station}</Lbl>}
    </Svg>
  );
}

/** Simple sketch map. features:[{kind:"river"|"road"|"railway"|"boundary", points:[[x,y]..], label}, {kind:"town"|"point", at:[x,y], label}]  coords 0-100 */
function MapSketch(d, ctx) {
  const X = (v) => 10 + num(v) * 2.8, Y = (v) => 190 - num(v) * 1.8;
  const pl = (pts) => arr(pts).map((p) => `${X(p[0])},${Y(p[1])}`).join(" ");
  return (
    <Svg ctx={ctx} w={300} h={205} d={d}>
      <rect x={6} y={6} width={288} height={190} fill="#fff" stroke={INK} strokeWidth="1.4" />
      {arr(d.features).map((f, k) => {
        if (f.kind === "town" || f.kind === "point") return <g key={k}><rect x={X(f.at[0]) - 3} y={Y(f.at[1]) - 3} width={6} height={6} fill={INK} /><Lbl x={X(f.at[0]) + 6} y={Y(f.at[1]) - 6} size={9} anchor="start" bold>{f.label}</Lbl></g>;
        const sty = { river: { strokeWidth: 2 }, road: { strokeWidth: 3 }, railway: { strokeWidth: 2, strokeDasharray: "8 3" }, boundary: { strokeWidth: 1, strokeDasharray: "2 3" } }[f.kind] || {};
        const last = arr(f.points).slice(-1)[0];
        return <g key={k}><polyline points={pl(f.points)} fill="none" stroke={INK} {...sty} />{f.label && last && <Lbl x={X(last[0]) + (X(last[0]) > 200 ? -2 : 2)} y={Y(last[1]) - 8} size={8.5} italic anchor={X(last[0]) > 200 ? "end" : "start"}>{f.label}</Lbl>}</g>;
      })}
      <Arrow ctx={ctx} x1={272} y1={48} x2={272} y2={16} small /><Lbl x={272} y={56} size={9} bold>N</Lbl>
      {d.scale && <>{line(16, 184, 76, 184, { strokeWidth: 2 })}<Lbl x={46} y={176} size={8}>{d.scale}</Lbl></>}
    </Svg>
  );
}

/* ===================================================================== */
/* 17. ACCOUNTS & TABLES (HTML, not SVG)                                  */
/* ===================================================================== */
const tdS = { border: "1px solid #111", padding: "3px 6px", fontSize: 13, verticalAlign: "top" };
const thS = { ...tdS, fontWeight: "bold", background: "#f3f3f3" };
const money = (v) => (v === undefined || v === null || v === "" ? "" : typeof v === "number" ? v.toLocaleString("en-NG") : String(v));

function TAccount(d) {
  const dr = arr(d.debit), cr = arr(d.credit), rows = Math.max(dr.length, cr.length);
  const sum = (l) => l.reduce((a, r) => a + num(r.amount), 0);
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", background: "#fff", color: INK, fontFamily: FONT }}>
        <caption style={{ fontWeight: "bold", padding: 4 }}>{d.title || "Account"}</caption>
        <thead><tr>
          <th style={thS}>Dr</th><th style={thS}>Details</th><th style={{ ...thS, textAlign: "right" }}>{d.currency || "₦"}</th>
          <th style={thS}>Cr</th><th style={thS}>Details</th><th style={{ ...thS, textAlign: "right" }}>{d.currency || "₦"}</th>
        </tr></thead>
        <tbody>
          {Array.from({ length: rows }).map((_, i) => (
            <tr key={i}>
              <td style={tdS}>{dr[i]?.date ?? ""}</td><td style={tdS}>{dr[i]?.details ?? ""}</td><td style={{ ...tdS, textAlign: "right" }}>{money(dr[i]?.amount)}</td>
              <td style={tdS}>{cr[i]?.date ?? ""}</td><td style={tdS}>{cr[i]?.details ?? ""}</td><td style={{ ...tdS, textAlign: "right" }}>{money(cr[i]?.amount)}</td>
            </tr>
          ))}
          {d.totals && <tr><td style={tdS} /><td style={{ ...tdS, fontWeight: "bold" }}>Total</td><td style={{ ...tdS, textAlign: "right", fontWeight: "bold" }}>{money(sum(dr))}</td>
            <td style={tdS} /><td style={{ ...tdS, fontWeight: "bold" }}>Total</td><td style={{ ...tdS, textAlign: "right", fontWeight: "bold" }}>{money(sum(cr))}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function TrialBalance(d) {
  const rows = arr(d.rows);
  const tot = (k) => rows.reduce((a, r) => a + num(r[k]), 0);
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", background: "#fff", color: INK, fontFamily: FONT }}>
        <caption style={{ fontWeight: "bold", padding: 4 }}>{d.title || "Trial Balance"}</caption>
        <thead><tr><th style={thS}>Account</th><th style={{ ...thS, textAlign: "right" }}>Dr ({d.currency || "₦"})</th><th style={{ ...thS, textAlign: "right" }}>Cr ({d.currency || "₦"})</th></tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={i}><td style={tdS}>{r.account}</td><td style={{ ...tdS, textAlign: "right" }}>{money(r.debit)}</td><td style={{ ...tdS, textAlign: "right" }}>{money(r.credit)}</td></tr>)}
          {d.totals !== false && <tr><td style={{ ...tdS, fontWeight: "bold" }}>Total</td><td style={{ ...tdS, textAlign: "right", fontWeight: "bold" }}>{money(d.debitTotal ?? tot("debit"))}</td><td style={{ ...tdS, textAlign: "right", fontWeight: "bold" }}>{money(d.creditTotal ?? tot("credit"))}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Generic table: {headers:[...], rows:[[...],...], caption}. Great for frequency tables. */
function Table(d) {
  const headers = arr(d.headers), rows = arr(d.rows);
  const horizontal = d.horizontal; // headers down the left (e.g. x | f rows)
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", margin: "0 auto", background: "#fff", color: INK, fontFamily: FONT }}>
        {d.caption && <caption style={{ fontWeight: "bold", padding: 4, whiteSpace: "nowrap" }}>{d.caption}</caption>}
        {horizontal ? (
          <tbody>{headers.map((h, i) => <tr key={i}><th style={thS}>{h}</th>{arr(rows[i]).map((c, j) => <td key={j} style={{ ...tdS, textAlign: "center" }}>{money(c)}</td>)}</tr>)}</tbody>
        ) : (
          <>
            {headers.length > 0 && <thead><tr>{headers.map((h, i) => <th key={i} style={thS}>{h}</th>)}</tr></thead>}
            <tbody>{rows.map((r, i) => <tr key={i}>{arr(r).map((c, j) => (j === 0 && d.rowHeaders
              ? <th key={j} style={{ ...thS, textAlign: "center" }}>{money(c)}</th>
              : <td key={j} style={{ ...tdS, textAlign: "center" }}>{money(c)}</td>))}</tr>)}</tbody>
          </>
        )}
      </table>
    </div>
  );
}

/* ===================================================================== */
/* 18. GENERIC + IMAGE                                                    */
/* ===================================================================== */
/**
 * generic: { width:300, height:200, title, shapes:[...], labels:[{x,y,text,size,anchor,bold}] }
 * shape kinds: line {x1,y1,x2,y2}, arrow {x1,y1,x2,y2,both}, rect {x,y,w,h,rx}, circle {cx,cy,r},
 *   ellipse {cx,cy,rx,ry}, polygon {points:[[x,y]..]}, polyline {points}, path {d}, arc {cx,cy,r,from,to,text}, text {x,y,text}
 * common: dashed, fill ("none" | "hatch" | "dots" | colour), width (stroke width)
 */
function Generic(d, ctx) {
  const W = num(d.width, 300), H = num(d.height, 200);
  const fillOf = (f) => (f === "hatch" ? `url(#${ctx.id}-hatch)` : f === "dots" ? `url(#${ctx.id}-dots)` : f || "none");
  return (
    <Svg ctx={ctx} w={W} h={H} d={d}>
      {arr(d.shapes).map((s, k) => {
        const p = { stroke: INK, strokeWidth: num(s.width, 1.5), fill: fillOf(s.fill), strokeDasharray: s.dashed ? "4 3" : undefined };
        switch (s.kind) {
          case "line": return <line key={k} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} {...p} />;
          case "arrow": return <Arrow key={k} ctx={ctx} x1={num(s.x1)} y1={num(s.y1)} x2={num(s.x2)} y2={num(s.y2)} both={s.both} dashed={s.dashed} />;
          case "rect": return <rect key={k} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.rx || 0} {...p} />;
          case "circle": return <circle key={k} cx={s.cx} cy={s.cy} r={s.r} {...p} />;
          case "ellipse": return <ellipse key={k} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} {...p} />;
          case "polygon": return <polygon key={k} points={arr(s.points).map((q) => q.join(",")).join(" ")} {...p} />;
          case "polyline": return <polyline key={k} points={arr(s.points).map((q) => q.join(",")).join(" ")} {...p} fill="none" />;
          case "path": return <path key={k} d={s.d} {...p} />;
          case "arc": return <AngleArc key={k} cx={num(s.cx)} cy={num(s.cy)} a1={num(s.from)} a2={num(s.to)} r={num(s.r, 16)} text={s.text} />;
          case "text": return <Lbl key={k} x={num(s.x)} y={num(s.y)} size={num(s.size, 11)} anchor={s.anchor || "middle"} bold={s.bold}>{s.text}</Lbl>;
          default: return null;
        }
      })}
      {arr(d.labels).map((l, k) => <Lbl key={"l" + k} x={num(l.x)} y={num(l.y)} size={num(l.size, 11)} anchor={l.anchor || "middle"} bold={l.bold}>{l.text}</Lbl>)}
    </Svg>
  );
}

function ImageDiagram(d) {
  const src = String(d.src || "");
  // only local paths (/images/...) or https URLs; never javascript: or data: html
  if (!/^(\/[^/]|https:\/\/)/.test(src)) throw new Error("bad image src");
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={d.alt || d.title || "diagram"} loading="lazy" style={{ display: "block", maxWidth: "100%", height: "auto", margin: "0 auto" }} />;
}

/* EARTH — globe with equator, parallels of latitude, meridians and points   */
function Earth(d, ctx) {
  const cx = 150, cy = 100, R = 80, rad = Math.PI / 180;
  const view = Number(d.centre ?? d.center ?? 0);
  const proj = (lat, lon) => [cx + R * Math.cos(lat * rad) * Math.sin((lon - view) * rad), cy - R * Math.sin(lat * rad) + Math.max(2, R * Math.cos(lat * rad) * 0.16) * Math.cos((lon - view) * rad)];
  const pars = (d.parallels || []).map(Number);
  const mers = (d.meridians || []).map(Number);
  const pts = d.points || [];
  const ellipse = (lat, dashed, key, w = 1) => {
    const y = cy - R * Math.sin(lat * rad), rx = R * Math.cos(lat * rad), ry = Math.max(2, rx * 0.16);
    return (
      <g key={key}>
        <path d={`M${cx - rx},${y} A${rx},${ry} 0 0 0 ${cx + rx},${y}`} fill="none" stroke={INK} strokeWidth={w} />
        <path d={`M${cx - rx},${y} A${rx},${ry} 0 0 1 ${cx + rx},${y}`} fill="none" stroke={INK} strokeWidth="0.8" strokeDasharray="4 3" />
      </g>
    );
  };
  const meridian = (lon, key, w = 1) => {
    const front = Math.cos((lon - view) * rad) >= 0;
    const pts2 = [];
    for (let k = -90; k <= 90; k += 5) pts2.push(proj(k, lon).map((v) => v.toFixed(1)).join(","));
    return <polyline key={key} points={pts2.join(" ")} fill="none" stroke={INK} strokeWidth={front ? w : 0.8} strokeDasharray={front ? undefined : "4 3"} />;
  };
  const latLbl = (v) => `${Math.abs(v)}°${v > 0 ? "N" : v < 0 ? "S" : ""}`;
  return (
    <Svg ctx={ctx} w={300} h={200} d={d}>
      <circle cx={cx} cy={cy} r={R} fill="none" stroke={INK} strokeWidth="1.6" />
      {d.showEquator !== false && ellipse(0, false, "eq", 1.3)}
      {d.showEquator !== false && <Lbl x={cx - R - 4} y={cy} anchor="end" size={9}>Equator</Lbl>}
      {pars.filter((v) => v !== 0).map((v, i) => ellipse(v, false, "p" + i))}
      {pars.filter((v) => v !== 0).map((v, i) => <Lbl key={"pl" + i} x={cx + R * Math.cos(v * rad) + 4} y={cy - R * Math.sin(v * rad)} anchor="start" size={9}>{latLbl(v)}</Lbl>)}
      {d.showGreenwich !== false && meridian(0, "gm", 1.3)}
      {mers.filter((v) => v !== 0).map((v, i) => meridian(v, "m" + i))}
      <circle cx={cx} cy={cy - R} r="2" fill={INK} /><Lbl x={cx} y={cy - R - 7} size={10} bold>N</Lbl>
      <circle cx={cx} cy={cy + R} r="2" fill={INK} /><Lbl x={cx} y={cy + R + 8} size={10} bold>S</Lbl>
      {d.showCentre && <><circle cx={cx} cy={cy} r="2" fill={INK} /><Lbl x={cx - 7} y={cy + 8} size={10}>O</Lbl></>}
      {pts.map((p, i) => {
        const [x, y] = proj(Number(p.lat || 0), Number(p.long ?? p.lon ?? 0));
        return (
          <g key={"pt" + i}>
            <circle cx={x} cy={y} r="2.6" fill={INK} />
            <Lbl x={x + (p.dx ?? 0)} y={y - 9 + (p.dy ?? 0)} size={10} bold>{p.name}</Lbl>
          </g>
        );
      })}
      {(d.arcs || []).map((a, i) => {
        const P = pts.find((q) => q.name === a[0]), Q = pts.find((q) => q.name === a[1]);
        if (!P || !Q) return null;
        const seg = [];
        for (let k = 0; k <= 24; k++) {
          const f = k / 24;
          seg.push(proj(Number(P.lat) + (Number(Q.lat) - Number(P.lat)) * f, Number(P.long ?? P.lon) + (Number(Q.long ?? Q.lon) - Number(P.long ?? P.lon)) * f));
        }
        return <polyline key={"a" + i} points={seg.map((s) => s.join(",")).join(" ")} fill="none" stroke={INK} strokeWidth="2.2" />;
      })}
      {d.label && <Lbl x={150} y={196} size={9.5} italic>{d.label}</Lbl>}
    </Svg>
  );
}

/* ===================================================================== */
/* 19. REGISTRY — add new types here (one line each)                      */
/* ===================================================================== */
const REGISTRY = {
  // sets
  venn2: Venn2, venn3: Venn3, venn4: Venn4,
  earth: Earth, globe: Earth, "latitude-longitude": Earth,
  // graphs & statistics
  graph: Graph, plot: Plot, coordinate: Plot, "coordinate-plane": Plot, inequality: Plot, "linear-programming": Plot,
  motion: Motion, "v-t": (d, c) => Motion({ ...d, kind: "v-t" }, c), "s-t": (d, c) => Motion({ ...d, kind: "s-t" }, c), "d-t": (d, c) => Motion({ ...d, kind: "d-t" }, c), "a-t": (d, c) => Motion({ ...d, kind: "a-t" }, c),
  "bar-chart": (d, c) => BarChart(d, c, false), histogram: (d, c) => BarChart(d, c, true),
  "pie-chart": PieChart, pie: PieChart, "line-chart": LineChart, "frequency-polygon": LineChart, ogive: LineChart,
  "number-line": NumberLine,
  // geometry
  triangle: Triangle, "right-triangle": Triangle, polygon: Polygon, quadrilateral: Polygon,
  circle: CircleGeo, sector: Sector, "parallel-lines": ParallelLines, bearing: Bearing,
  cube: Solid, cuboid: Solid, cylinder: Solid, cone: Solid, sphere: Solid, hemisphere: Solid, prism: Solid, pyramid: Solid, frustum: Solid,
  vector: Forces, forces: Forces, equilibrium: Forces,
  // physics
  "inclined-plane": InclinedPlane, pulley: Pulley, spring: Spring, pendulum: Pendulum, lever: Lever, moments: Lever,
  mirror: Mirror, lens: Lens, "optical-prism": PrismOptics, "prism-optics": PrismOptics, refraction: Refraction,
  circuit: Circuit,
  wave: Wave, "transverse-wave": Wave, "longitudinal-wave": LongitudinalWave, "standing-wave": StandingWave,
  // chemistry
  bohr: Bohr, "atomic-structure": Bohr, "periodic-table": PeriodicTable, "dot-cross": DotCross, "molecule-shape": MoleculeShape,
  electrolysis: Electrolysis, titration: Titration, distillation: Distillation, "gas-collection": GasCollection,
  "energy-profile": EnergyProfile, "rate-graph": RateGraph,
  // biology
  "animal-cell": AnimalCell, "plant-cell": PlantCell, heart: Heart, "digestive-system": DigestiveSystem,
  kidney: Kidney, nephron: Nephron, neuron: Neuron, flower: Flower, "leaf-section": LeafSection, dna: DNA,
  "food-chain": FoodChain, "food-web": FoodWeb, "ecological-pyramid": EcoPyramid,
  // economics & geography
  "demand-supply": DemandSupply, "supply-demand": DemandSupply, ppc: PPC, "cost-curves": CostCurves,
  compass: Compass, contour: Contour, "climate-graph": ClimateGraph, map: MapSketch,
  // accounts & tables
  "t-account": TAccount, "trial-balance": TrialBalance, table: Table,
  // other
  generic: Generic, image: ImageDiagram,
};

/* ===================================================================== */
/* 20. MAIN COMPONENT                                                     */
/* ===================================================================== */
function Fallback({ type, note }) {
  return (
    <div style={{ border: "1px dashed #999", borderRadius: 8, padding: "10px 12px", margin: "12px 0", fontSize: 13, color: "#555", textAlign: "center", background: "#fff" }}>
      Diagram: {type || "unknown"}{note ? ` (${note})` : ""}
    </div>
  );
}

/** Catches any render-time error inside a diagram so the exam page never crashes. */
class DiagramBoundary extends React.Component {
  constructor(p) { super(p); this.state = { err: false }; }
  static getDerivedStateFromError() { return { err: true }; }
  componentDidUpdate(prev) { if (prev.data !== this.props.data && this.state.err) this.setState({ err: false }); }
  render() { return this.state.err ? <Fallback type={this.props.data?.type} note="could not draw" /> : this.props.children; }
}

function DiagramInner({ data, uid }) {
  const type = String(data.type || "").trim().toLowerCase();
  const fn = REGISTRY[type];
  if (!fn) return <Fallback type={data.type} />;
  let el;
  try {
    el = fn({ ...data, type }, { id: uid });
  } catch (e) {
    if (typeof console !== "undefined") console.warn("Diagram error:", type, e && e.message);
    return <Fallback type={data.type} note="could not draw" />;
  }
  return el;
}

export default function Diagram({ data }) {
  const rawId = React.useId();
  if (!data || typeof data !== "object") return null;
  const uid = "dg" + rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const maxW = num(data.width && data.type !== "generic" ? data.width : 0) || (["t-account", "trial-balance", "table"].includes(data.type) ? 520 : 420);
  return (
    <figure style={{ margin: "12px auto", maxWidth: maxW, width: "100%", background: "#fff", color: INK, border: "1px solid #e5e5e5", borderRadius: 10, padding: 8, boxSizing: "border-box" }}>
      <DiagramBoundary data={data}>
        <DiagramInner data={data} uid={uid} />
      </DiagramBoundary>
      {data.title && !["t-account", "trial-balance"].includes(data.type) && <figcaption style={{ textAlign: "center", fontSize: 12, marginTop: 4, color: "#333", fontFamily: FONT }}>{data.title}</figcaption>}
    </figure>
  );
}
