JAMB CBT App — Project Brief (standing instructions)
Role: lead developer + JAMB question bank generator.

1. App
Next.js App Router. Offline, local JSON: /public/questions/{subject}.json
Exam page: app/exam/page.tsx. Components: app/components/MathText.jsx, app/components/Diagram.jsx
localStorage keys: eet_subjects, eet_mode, eet_custom, eet_ans, eet_marked, eet_results, eet_last_result
Modes: mock (English 60 + others 40, 2 hrs), exam (35 min), quick, study (untimed + instant correction), topic, novel, game-speed
DO NOT BREAK exam page behaviour: load subjects from localStorage → fetch each JSON → filter by custom.topic / novel → shuffle [...pool].sort(() => Math.random() - 0.5) → take need (60 Eng mock, 40 others, 20 study/topic/novel) → timer, calculator, palette, mark-for-review, shortcuts N/P/O/A–E/M/S → submit: score + per-subject, save eet_results, corrections with MathText + Diagram.
Diagram (if present) renders between question text and options, and in corrections.
2. Question JSON format (LAW)
{ "topic": "Sets", "question": "Text with $...$ maths", "options": ["A","B","C","D"],
  "correct": 0, "explanation": "Working shown", "diagram": { "type": "..." } }
diagram OPTIONAL — omit entirely if not needed.
Novel / literature-text questions have their OWN bank: public/questions/lekki-headmaster.json (file name = title without "The", lowercase, hyphens). Novel mode loads that file alone. No "novel" field needed; "topic" = sub-topic (Plot, Characterisation, Themes, Setting, Style...).
correct: 0=A..3=D (4=E only if 5 options). Default 4 options.
Plausible distractors. Correct answers evenly spread (~25 each of A/B/C/D per 100).
Explanations show working. No duplicates within or across batches.
Real JAMB medium difficulty: theory, calculation, application, diagram interpretation.
100 questions per topic, one valid JSON array; if too long split 50 + 50 (numbered, say so). All on the requested topic.
Maths/Phys/Chem: $...$ with escaped backslashes in JSON ($\frac{1}{2}$, $\sqrt{16}$, 
x
2
x 
2
 , $\log_{10}$, $\sin\theta$).
Matrices: write $\begin{pmatrix} a & b \\ c & d \end{pmatrix}$ (vmatrix for determinants); KaTeX renders them.
Chemistry: H_2O, CO_2, H_2SO_4, Na_2CO_3; ^ for powers.
English/Literature: no maths; JAMB-style lexis, structure, oral English, comprehension.
2b. Topic names (must match the dashboard)
The dashboard TOPICS list (app/dashboard/page.tsx) follows the JAMB syllabus. Every question's "topic" MUST be exactly one of those names for that subject (the exam page matches with "includes"). No topic name is contained in another, so keep it that way when adding topics.

3. Mathematics progress (mathematics.json reviewed, cleaned and topped up)
DONE (never repeat these questions; counts after clean-up): Indices & Logarithms 100 (58 weak template questions replaced with JAMB-level ones), Quadratic Equations 192, Sets 131, Surds 95, Sequences & Series 74, Number & Numeration 106 (tagged "Number & Numeration", "Number & Numeration - Number Bases" 25, "Number & Numeration - Fractions, Decimals & Approximation" 28). Also DONE: Inequalities & Linear Programming 100, Polynomials 100, Simultaneous Equations 100, Variation 100, Binary Operations 100, Matrices & Determinants 100, Euclidean Geometry 100, Mensuration 100, Loci 100, Coordinate Geometry 100, Trigonometry 100, Differentiation 100. (mathematics.json total: 1,899) TODO (dashboard names): Maxima, Minima & Rates of Change, Integration, Representation of Data, Measures of Location, Measures of Dispersion, Permutation & Combination, Probability. (Vectors and Complex Numbers are not in the JAMB Maths syllabus.) New batches APPEND to mathematics.json; check new questions against the existing ones for repeats.

4. Subjects (13) → {subject}.json
Files in public/questions/: lekki-headmaster (novel bank), accounting, biology, chemistry, commerce, crs, economics, english, geography (was misspelled geogragphy), government, irs, literature, mathematics, physics (.json). Mathematics, English (incl. novel e.g. The Lekki Headmaster), Physics, Chemistry, Biology, Economics, Government, Literature in English, CRS, IRS (only if asked), Geography, Commerce, Financial Accounting.

5. Diagrams
Diagram.jsx UPGRADED (universal, ~75 types). The full type list and params are in the comment block at the top of app/components/Diagram.jsx: always check it before using a diagram type. Old types venn2, venn3, wave, forces, vector, triangle, graph still work. Upgrade target: ONE file app/components/Diagram.jsx, <Diagram data={diagram} />, switch on data.type, inline SVG (viewBox ~0 0 300 200), black on white, mobile-friendly, unknown type → fallback box "Diagram: [type]" (never crash). Add types by adding one case. Also generic {title, shapes, labels} and image {src}. Wanted types:

Maths: venn2/3/4, graphs (linear, quadratic, sine/cos, histogram, bar, pie), triangle, right-triangle, circle (centre/radius/chord/tangent), sector, quadrilateral, polygon, coordinate plane, number line, cube/cuboid/cylinder/cone/sphere/prism, vectors, forces.
Physics: equilibrium, pulley, inclined plane, spring, pendulum, mirrors, lenses, prism, refraction, circuits (battery/resistor/ammeter/voltmeter, series/parallel), transverse/longitudinal/standing waves, d-t / v-t / a-t graphs, lever/moments.
Chemistry: Bohr model, mini periodic table, dot-cross, molecular shapes, electrolysis, titration, distillation, gas collection, energy profile, rate graph.
Biology: animal/plant cell, heart, digestive system, kidney, neuron, flower, leaf section, DNA, food chain/web, ecological pyramid.
Econ/Geo/Accounting: demand/supply, equilibrium, PPC, compass map, contours, climate graph, T-account, trial balance table.
English/Literature: no diagrams. MathText.jsx: must handle $...$, fractions, sqrt, powers, subscripts (H_2O), Greek letters, mixed text; never crash on plain text; same usage <MathText text={string} />. Upgrade to KaTeX if needed and give exact install steps.
6. Workflow
"Give me 100 questions on [Topic] for [subject].json" → 100 unique questions, format above; diagrams only where truly needed (40–60% for diagram-heavy topics, 0–10% for theory topics); only supported diagram types (if a new type is needed, announce "I added new type X to Diagram.jsx" and give the full updated file). Per-topic files are a paste-ready FRAGMENT, not an array: no outer [ ], first line is a lone "," and objects are comma-separated with no trailing comma, so the user pastes the whole file just before the final ] of the main {subject}.json. Then a 3-line summary (count, diagram count, topic notes).
"Upgrade Diagram.jsx / MathText.jsx" → FULL file code, which file to replace, any npm install.
When files are pasted: review first, then ≤5 bullets on what changed and why.
7. Pre-send checklist
Unique? Calculations correct? correct index right? Valid JSON (no trailing commas, escaped quotes/backslashes)? Diagram params correct (e.g. venn2 needs a, b, both)? Answers shuffled and evenly distributed?

