"use client";
/**
 * MathText — renders plain text mixed with maths / chemistry notation.
 *
 * Usage (unchanged): <MathText text={string} />
 *
 * Supports:
 *  - $...$ maths rendered with KaTeX:  $\frac{1}{2}$, $\sqrt{16}$, $x^2$, $\log_{10} x$, $\sin\theta$
 *  - Bare function names inside $...$ get fixed automatically: $sin\theta$ -> \sin\theta, $log_{10}$ -> \log_{10}
 *  - Multi-digit / signed powers: $2^10$ -> 2^{10},  $10^-3$ -> 10^{-3}
 *  - Literal dollar sign: write \$ (in JSON: "\\$"). An unmatched single $ is shown as a normal $.
 *  - Chemistry / simple notation OUTSIDE $...$: H_2O, H_2SO_4, Na_2CO_3, SO_4^{2-}, Ca^{2+}, 10^5 Pa
 *    -> rendered with upright <sub>/<sup> (correct chemistry style, no italics).
 *  - Old style without $ (e.g. "\sqrt{16}") still renders, as before.
 *  - Plain English is returned untouched and can never crash the page.
 *
 * Output is inline <span> elements only, so it is safe inside <p>, <b> and <button>.
 * Requires: npm install katex
 */
import React from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

// Cache rendered KaTeX HTML so the corrections page (100+ questions) stays fast.
const cache = new Map();

// Fix common authoring slips before handing the string to KaTeX.
function normaliseLatex(src) {
  let s = String(src).trim();
  // bare function names -> \sin etc.  (no regex look-behind: old Safari would crash)
  s = s.replace(/(^|[^\\a-zA-Z])(cosec|arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc|log|ln|exp|lim|max|min)(?![a-zA-Z])/g,
    (m, pre, fn) => pre + (fn === "cosec" ? "\\operatorname{cosec}" : "\\" + fn));
  s = s.replace(/\s*\^\s*/g, "^").replace(/\s*_\s*/g, "_");
  // thousands separators: 387,500 must not get a space after the comma
  s = s.replace(/(\d),(?=\d{3}(?!\d))/g, "$1{,}");
  // multi-digit or signed exponent/subscript without braces: x^10 -> x^{10}, 10^-3 -> 10^{-3}
  s = s.replace(/([\^_])([-+]?\d+(?:\.\d+)?)/g, (m, op, n) => (n.length > 1 ? `${op}{${n}}` : m));
  return s;
}

function renderLatex(latex) {
  const key = latex;
  if (cache.has(key)) return cache.get(key);
  let html;
  try {
    html = katex.renderToString(normaliseLatex(latex), {
      throwOnError: false,
      displayMode: false,
      strict: "ignore",
      trust: false,
      output: "html",
    });
  } catch {
    html = null;
  }
  if (cache.size > 2000) cache.clear();
  cache.set(key, html);
  return html;
}

const balanced = (s) => {
  let n = 0;
  for (const c of s) { if (c === "{") n++; else if (c === "}" && --n < 0) return false; }
  return n === 0;
};

function Latex({ src }) {
  // KaTeX has no Naira glyph: draw ₦ as normal text between maths pieces, e.g. $\text{₦}80,000$
  if (src.includes("₦")) {
    const pieces = src.split(/\\text\{\s*₦\s*\}|₦/);
    if (pieces.every(balanced)) {
      return (
        <span>
          {pieces.map((p, i) => (
            <React.Fragment key={i}>
              {i > 0 && <span>₦</span>}
              {p.trim() && <Latex src={p} />}
            </React.Fragment>
          ))}
        </span>
      );
    }
  }
  const html = renderLatex(src);
  if (html == null) return <span>{src}</span>;
  return <span className="math-inline" dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * Plain-text segment: turn X_2 / X^{2+} into <sub>/<sup>, and render any
 * word that contains a LaTeX command (\sqrt, \frac, \theta ...) with KaTeX.
 */
// _ or ^ followed by {..}, a (signed) number, a lone + or -, or a single letter.
// Only applied when directly after a letter/digit/bracket (so "snake_case" style words are left alone).
const SCRIPT_RE = /([_^])(\{[^{}]*\}|[-+]?\d+[+-]?|[+-]|[a-z](?![a-z]))/g;

function scriptify(text, keyBase) {
  const out = [];
  let last = 0;
  let m;
  SCRIPT_RE.lastIndex = 0;
  while ((m = SCRIPT_RE.exec(text))) {
    const start = m.index;
    if (start === 0 || !/[A-Za-z0-9)\]}]/.test(text[start - 1])) continue;
    if (start > last) out.push(text.slice(last, start));
    let body = m[2];
    if (body.startsWith("{")) body = body.slice(1, -1);
    const Tag = m[1] === "_" ? "sub" : "sup";
    out.push(<Tag key={keyBase + "-" + start} style={{ fontSize: "0.75em", lineHeight: 0 }}>{body}</Tag>);
    last = start + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function PlainText({ text, k }) {
  if (!text) return null;
  // words containing a backslash command -> KaTeX (old behaviour, kept)
  if (/\\[a-zA-Z]+/.test(text)) {
    return (
      <span>
        {text.split(/(\s+)/).map((w, i) =>
          /\\[a-zA-Z]+/.test(w) ? <Latex key={i} src={w} /> : <span key={i}>{scriptify(w, k + "-" + i)}</span>
        )}
      </span>
    );
  }
  if (!/[_^]/.test(text)) return <span>{text}</span>;
  return <span>{scriptify(text, k)}</span>;
}

/** Split into [{math:boolean, text}] on unescaped $ pairs. */
function tokenize(str) {
  const parts = [];
  let buf = "";
  let inMath = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    // \$ = a literal dollar sign (kept as \$ inside maths so KaTeX draws "$")
    if (ch === "\\" && str[i + 1] === "$") { buf += inMath ? "\\$" : "$"; i++; continue; }
    if (ch === "$") {
      parts.push({ math: inMath, text: buf });
      buf = "";
      inMath = !inMath;
      continue;
    }
    buf += ch;
  }
  if (inMath) {
    // unmatched $ -> treat it as a literal dollar sign
    parts.push({ math: false, text: "$" + buf });
  } else {
    parts.push({ math: false, text: buf });
  }
  return parts.filter((p) => p.text !== "");
}

export default function MathText({ text }) {
  if (text === null || text === undefined || text === "") return null;
  const str = String(text);
  try {
    const parts = tokenize(str);
    return (
      <span className="math-text">
        {parts.map((p, i) =>
          p.math ? <Latex key={i} src={p.text} /> : <PlainText key={i} k={String(i)} text={p.text} />
        )}
      </span>
    );
  } catch {
    return <span>{str}</span>;
  }
}
