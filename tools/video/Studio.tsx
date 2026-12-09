/**
 * Learning video "Besok Ulangan, Aku Belum Belajar!" — a short 3D story (TikTok style) in which
 * Atik teaches Russel the six quadrilaterals the night before a test. Russel guesses wrong on purpose
 * (the misconceptions in docs/04 §5) and Atik corrects him on the whiteboard.
 *
 * Two formats from one timeline: ?fmt=landscape (1280×720) or ?fmt=portrait (720×1280).
 * Every frame is a pure function of t, so render.mjs captures frames in sync with the soundtrack
 * (out/timeline.json, out/mouth.json from tts.py). Figures are drawn by the app's ShapeFigure,
 * whose marks (right angles, equal sides, parallel arrows) follow the real geometry while a shape morphs.
 */
import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import ShapeFigure from '../../src/components/geometry/ShapeFigure';
import MathText from '../../src/components/ui/MathText';
import { SHAPE_THEME } from '../../src/content/shapes';
import { vec, type Quad } from '../../src/lib/geometry/vector';
import type { Annotation, HighlightKey, LabShapeId, Layer, ShapeId } from '../../src/types';
import Kid, { type Act, type Who } from './Kid';
import { Classroom, Yard, cameraTransform, type Cam, type V3 } from './World';
import script from './script.json';
import timelineData from './out/timeline.json';
import mouthData from './out/mouth.json';

// ---------- format ----------
const PORTRAIT = new URLSearchParams(location.search).get('fmt') === 'portrait';
const W = PORTRAIT ? 720 : 1280;
const H = PORTRAIT ? 1280 : 720;
const PERSPECTIVE = 1000;

// ---------- data ----------
type Shot = 'wide' | 'two' | 'russel' | 'atik' | 'board';
interface Fig {
  shape: LabShapeId;
  quad: keyof typeof QUADS;
  layers?: Layer[];
  highlight?: HighlightKey[];
  annotations?: Annotation[];
  morph?: boolean;
  from?: keyof typeof QUADS;
  /** Unit squares inside (area as counting squares). */
  grid?: { cols: number; rows: number };
  /** Dashed rectangle around the shape (rhombus/kite = half of it). */
  box?: boolean;
}
interface Beat {
  who: Who;
  say: string;
  hint?: string;
  shot: Shot;
  act?: Partial<Record<Who, Act>>;
  fig?: Fig;
  formula?: string;
  verdict?: 'right' | 'wrong';
  quiz?: { q: string; seconds: number };
  answer?: string;
  reveal?: number;
  paper?: boolean;
  note?: string;
  /** Both kids turn to the camera and look into it (talking to the viewer). */
  faceCamera?: boolean;
}
interface Scene {
  id: string;
  type: 'story' | 'class' | 'family' | 'test';
  set?: 'yard';
  title?: string[];
  card?: string;
  shape?: ShapeId;
  label?: string;
  definition?: string;
  beats: Beat[];
}
interface TimedBeat {
  start: number;
  speech: number;
  length: number;
}
interface TimedScene {
  id: string;
  start: number;
  lead: number;
  end: number;
  beats: TimedBeat[];
}
const SCENES = script.scenes as Scene[];
const TIMELINE = timelineData as { duration: number; fps: number; scenes: TimedScene[] };
const MOUTH = mouthData as unknown as Record<Who, number[]>;
const SHAPE_SCENES = SCENES.filter((s) => s.type === 'class');

const QUADS = {
  rect: [vec(-4, 2), vec(4, 2), vec(4, -2), vec(-4, -2)],
  square: [vec(-2, 2), vec(2, 2), vec(2, -2), vec(-2, -2)],
  para: [vec(-5, 2), vec(3, 2), vec(5, -2), vec(-3, -2)],
  rhombus: [vec(-4, 2), vec(1, 2), vec(4, -2), vec(-1, -2)],
  rhombusUp: [vec(0, 4), vec(3, 0), vec(0, -4), vec(-3, 0)],
  kite: [vec(0, 4), vec(3, -1), vec(0, -3), vec(-3, -1)],
  trap: [vec(-4.5, 2), vec(4.5, 2), vec(2.5, -2), vec(-2.5, -2)],
} satisfies Record<string, Quad>;
const MORPH_TIME = 1.6;

// ---------- time helpers ----------
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => {
  const c = clamp(x);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
};
const prog = (t: number, from: number, dur = 0.5) => ease((t - from) / dur);
const popScale = (t: number, from: number, dur = 0.45) => {
  const x = clamp((t - from) / dur);
  const k = 1.70158;
  return x === 0 ? 0 : Math.max(0, 1 + (k + 1) * Math.pow(x - 1, 3) + k * Math.pow(x - 1, 2));
};
const pop = (t: number, from: number, dur = 0.45): CSSProperties => ({ opacity: clamp(((t - from) / dur) * 3), transform: `scale(${popScale(t, from, dur)})` });

interface Ctx {
  abs: number;
  t: number; // seconds since the scene started
  beat: number;
  timed: TimedScene;
  scene: Scene;
}
const beatAt = (c: Ctx, i: number) => (c.timed.beats[i]?.start ?? c.timed.start) - c.timed.start;
const cur = (c: Ctx): Beat | undefined => (c.beat >= 0 ? c.scene.beats[c.beat] : undefined);
const speechEnd = (c: Ctx) => (c.beat >= 0 ? beatAt(c, c.beat) + c.timed.beats[c.beat].speech : 0);
const afterSpeech = (c: Ctx) => c.beat >= 0 && c.t >= speechEnd(c) - 0.05;
const mouthAt = (who: Who, abs: number) => MOUTH[who]?.[Math.floor(abs * (TIMELINE.fps ?? 25))] ?? 0;

// ---------- 3D story ----------
type SetName = 'yard' | 'class';
// In portrait the kids stand closer together so both fit the narrow frame.
const SPOTS: Record<SetName, Record<Who, V3>> = PORTRAIT
  ? { yard: { atik: [-80, 0, -60], russel: [80, 0, -60] }, class: { atik: [-105, 0, -150], russel: [105, 0, -150] } }
  : { yard: { atik: [-110, 0, -60], russel: [110, 0, -60] }, class: { atik: [-150, 0, -150], russel: [150, 0, -150] } };
/** Camera per set and shot; portrait cameras stand further back so both kids fit the narrow frame. */
const SHOTS: Record<SetName, Record<Exclude<Shot, 'board'>, { land: Cam; port: Cam }>> = {
  yard: {
    wide: { land: { c: [0, 200, 560], t: [0, 110, -200] }, port: { c: [0, 185, 600], t: [0, 118, -120] } },
    two: { land: { c: [0, 150, 300], t: [0, 130, -60] }, port: { c: [0, 160, 330], t: [0, 122, -60] } },
    russel: { land: { c: [40, 172, 185], t: [110, 168, -60] }, port: { c: [40, 175, 230], t: [80, 160, -60] } },
    atik: { land: { c: [-40, 172, 185], t: [-110, 168, -60] }, port: { c: [-40, 175, 230], t: [-80, 160, -60] } },
  },
  class: {
    wide: { land: { c: [0, 215, 430], t: [0, 160, -220] }, port: { c: [0, 205, 520], t: [0, 150, -200] } },
    two: { land: { c: [0, 150, 230], t: [0, 140, -150] }, port: { c: [0, 160, 340], t: [0, 128, -150] } },
    russel: { land: { c: [40, 172, 75], t: [150, 168, -150] }, port: { c: [40, 175, 120], t: [105, 160, -150] } },
    atik: { land: { c: [-40, 172, 75], t: [-150, 168, -150] }, port: { c: [-40, 175, 120], t: [-105, 160, -150] } },
  },
};

/** How long a kid runs into the shot: the first part of the line, so the face can be seen after. */
const runTime = (timed: TimedBeat) => Math.max(0.8, timed.speech * 0.45);

/** Which shot to show now: after a wrong guess cut to both kids (Atik facepalms). */
function shotNow(c: Ctx): Shot {
  const b = cur(c);
  if (!b) return 'wide';
  // A panicked line: once the run-in is over, cut to a close-up of the panicking face.
  if (b.hint?.includes('panik') && b.act?.[b.who] === 'run' && c.t - beatAt(c, c.beat) > runTime(c.timed.beats[c.beat])) return b.who;
  if (b.verdict === 'wrong' && afterSpeech(c)) return 'two';
  return b.shot;
}

/** Each kid's action now. */
function actOf(c: Ctx, who: Who): { act: Act; since: number } {
  const b = cur(c);
  if (!b) return { act: 'idle', since: 0 };
  const b0 = beatAt(c, c.beat);
  if (b.verdict === 'wrong' && afterSpeech(c)) return who === 'atik' ? { act: 'facepalm', since: speechEnd(c) } : { act: 'think', since: speechEnd(c) };
  if (b.verdict === 'right' && afterSpeech(c)) return { act: 'cheer', since: speechEnd(c) };
  const a = b.act?.[who];
  if (a) return { act: a, since: b0 };
  return { act: b.who === who ? 'talk' : 'idle', since: b0 };
}

function World3D({ c, set, shot }: { c: Ctx; set: SetName; shot: Exclude<Shot, 'board'> }) {
  const base = SHOTS[set][shot][PORTRAIT ? 'port' : 'land'];
  const b = cur(c);
  const timed = c.beat >= 0 ? c.timed.beats[c.beat] : undefined;
  // Slow push-in during the beat, plus a little hand-held sway.
  const into = timed ? clamp((c.t - beatAt(c, c.beat)) / Math.max(1, timed.length)) * 0.07 : 0;
  const cam: Cam = {
    c: [
      base.c[0] + (base.t[0] - base.c[0]) * into + Math.sin(c.abs * 0.7) * 3,
      base.c[1] + (base.t[1] - base.c[1]) * into + Math.sin(c.abs * 0.9) * 2,
      base.c[2] + (base.t[2] - base.c[2]) * into,
    ],
    t: base.t,
  };
  const spots = SPOTS[set];
  const kids = (['atik', 'russel'] as Who[]).map((who) => {
    const { act, since } = actOf(c, who);
    const [x0, , z] = spots[who];
    let x = x0;
    let ry = who === 'atik' ? 22 : -22;
    // Russel runs in from the right at the start of the story.
    if (act === 'run' && timed) {
      const k = clamp((c.t - since) / runTime(timed));
      x = 760 + (x - 760) * ease(k);
      ry = k < 1 ? -90 : -22;
    }
    // The speaker in a close-up turns to the camera.
    const speaking = b?.who === who;
    const toCamera = (Math.atan2(cam.c[0] - x, cam.c[2] - z) * 180) / Math.PI;
    if (speaking && (shot === 'russel' || shot === 'atik')) ry = toCamera;
    // Talking to the viewer: turn smoothly to the camera.
    if (b?.faceCamera) ry = ry + (toCamera - ry) * prog(c.t, beatAt(c, c.beat), 0.5);
    const actT = c.t - since;
    const running = act === 'run' && timed && c.t - since < runTime(timed);
    // A line acted as panic ("panik" in its hint): panicked face for the whole line.
    const panicky = b?.who === who && Boolean(b.hint?.includes('panik'));
    const mood = panicky ? 'panic' : act === 'think' ? 'sad' : act === 'shock' || (act === 'run' && running) ? 'shock' : 'happy';
    return (
      <Kid
        key={who}
        who={who}
        x={x}
        z={z}
        ry={ry}
        t={c.abs}
        act={act === 'run' && !running ? (panicky ? 'panic' : 'talk') : act}
        actT={actT}
        actK={clamp(actT / 0.3)}
        mouth={mouthAt(who, c.abs)}
        mood={mood}
        look={b?.faceCamera ? 0 : who === 'atik' ? 2 : -2}
        paper={who === 'russel' && b?.paper}
      />
    );
  });
  return (
    <div style={{ position: 'absolute', inset: 0, perspective: PERSPECTIVE, overflow: 'hidden', background: set === 'yard' ? 'linear-gradient(180deg,#4f9ee0 0%,#8cc4ef 55%,#cfe7f8 100%)' : '#e9dcc0', filter: 'saturate(1.35) contrast(1.02) brightness(0.88)' }}>
      {set === 'yard' && <Clouds t={c.abs} />}
      <div style={{ position: 'absolute', left: W / 2, top: H / 2, transformStyle: 'preserve-3d', transform: cameraTransform(cam, PERSPECTIVE) }}>
        {set === 'yard' ? <Yard /> : <Classroom board={<BoardMini c={c} />} />}
        {kids}
      </div>
    </div>
  );
}

/** Soft white clouds drifting slowly in the sky. */
function Clouds({ t }: { t: number }) {
  const clouds = [
    [0.1, 0.06, 240],
    [0.55, 0.02, 320],
    [0.85, 0.12, 200],
    [0.35, 0.16, 180],
  ];
  return (
    <>
      {clouds.map(([x, y, w], i) => (
        <div
          key={i}
          style={{ position: 'absolute', left: ((x * W + t * (6 + i * 2)) % (W + w)) - w / 2, top: y * H, width: w, height: w * 0.32, borderRadius: w, background: 'rgba(255,255,255,.85)', filter: 'blur(6px)', boxShadow: `${w * 0.25}px ${-w * 0.08}px 0 ${w * 0.02}px rgba(255,255,255,.8)` }}
        />
      ))}
    </>
  );
}

// ---------- whiteboard (math) ----------
/** The current figure's quad, morphing from the previous one when asked. */
function currentFig(c: Ctx): { f: Fig; quad: Quad } | null {
  const beats = c.scene.beats;
  let i = -1;
  for (let k = 0; k <= Math.max(c.beat, 0); k++) if (beats[k]?.fig) i = k;
  if (i < 0) return null;
  const f = beats[i].fig!;
  let quad: Quad = QUADS[f.quad];
  if (f.morph && i <= c.beat) {
    let prev: keyof typeof QUADS | undefined = f.from;
    for (let k = i - 1; k >= 0; k--)
      if (beats[k].fig) {
        prev = beats[k].fig!.quad;
        break;
      }
    if (prev) {
      const k = prog(c.t, beatAt(c, i) + 0.2, MORPH_TIME);
      quad = QUADS[prev].map((p, j) => vec(p.x + (QUADS[f.quad][j].x - p.x) * k, p.y + (QUADS[f.quad][j].y - p.y) * k)) as Quad;
    }
  }
  return { f, quad };
}

function FigureAt({ f, quad, unit }: { f: Fig; quad: Quad; unit: number }) {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const w = (Math.max(...xs) - Math.min(...xs) + 3.4) * unit;
  const h = (Math.max(...ys) - Math.min(...ys) + 3.4) * unit;
  return (
    <div style={{ width: w, height: h, position: 'relative' }}>
      <ShapeFigure shape={f.shape} quad={quad} layers={f.layers} highlight={f.highlight} annotations={f.annotations} grid={f.grid} hideLengths className="v-fill" />
      {f.box && (
        <svg width={w} height={h} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          <rect x={1.7 * unit} y={1.7 * unit} width={w - 3.4 * unit} height={h - 3.4 * unit} fill="rgba(251,191,36,.12)" stroke="#d97706" strokeWidth={3} strokeDasharray="10 7" rx={4} />
        </svg>
      )}
    </div>
  );
}

/** Small copy of the board drawing on the 3D classroom wall. */
function BoardMini({ c }: { c: Ctx }) {
  const cf = c.scene.type === 'class' ? currentFig(c) : null;
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
      {cf ? <FigureAt f={cf.f} quad={cf.quad} unit={19} /> : <div style={{ fontFamily: 'Poppins', fontWeight: 800, fontSize: 34, color: '#1e3a8a' }}>SEGIEMPAT</div>}
    </div>
  );
}

function Stamp({ c }: { c: Ctx }) {
  const b = cur(c);
  if (!b?.verdict || !afterSpeech(c)) return null;
  const end = speechEnd(c);
  const right = b.verdict === 'right';
  const shake = right ? 0 : Math.sin((c.t - end) * 40) * 8 * (1 - clamp((c.t - end) / 0.5));
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: PORTRAIT ? 300 : 110, display: 'flex', justifyContent: 'center', zIndex: 20, pointerEvents: 'none' }}>
      <div
        className="stamp"
        style={{
          borderColor: right ? '#16a34a' : '#dc2626',
          color: right ? '#16a34a' : '#dc2626',
          transform: `translateX(${shake}px) rotate(${right ? -8 : 8}deg) scale(${popScale(c.t, end - 0.05, 0.3)})`,
        }}
      >
        {right ? 'BENAR!' : 'SALAH!'}
      </div>
    </div>
  );
}

function Countdown({ c }: { c: Ctx }) {
  const b = cur(c);
  if (!b?.quiz) return null;
  const from = speechEnd(c);
  const sec = b.quiz.seconds;
  const left = Math.ceil(sec - (c.t - from));
  if (c.t < from || left <= 0) return null;
  const pulse = 1 + 0.15 * (1 - ((c.t - from) % 1));
  return (
    <div style={{ position: 'absolute', right: PORTRAIT ? 40 : 90, top: PORTRAIT ? 230 : 60, zIndex: 20, width: 120, height: 120, borderRadius: 60, background: '#fde047', border: '6px solid #1e1b4b', display: 'grid', placeItems: 'center', fontFamily: 'Anton, sans-serif', fontSize: 70, color: '#1e1b4b', transform: `scale(${pulse})` }}>
      {left}
    </div>
  );
}

/** Key words in a line, highlighted in yellow on screen (subtitles, board text). */
const KEYWORDS = ['persegi panjang', 'belah ketupat', 'layang-layang', 'jajargenjang', 'trapesium', 'persegi', 'siku-siku', 'sama panjang', 'sejajar', 'tegak lurus', 'diagonal', 'tinggi', 'alas', 'luas', 'setengah', 'bagi dua', 'sepasang', 'dua pasang', 'empat puluh', 'cilok'];
const KEY_RE = new RegExp(`(${KEYWORDS.join('|')})`, 'gi');
function highlight(text: string, color = '#fcd34d'): ReactNode {
  return text.split(KEY_RE).map((part, i) => (i % 2 === 1 ? <span key={i} style={{ color }}>{part}</span> : <span key={i}>{part}</span>));
}

/** Size of one unit on the board: as big as possible while the figure fits its area. */
function fitUnit(quad: Quad): number {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs) + 3.4;
  const h = Math.max(...ys) - Math.min(...ys) + 3.4;
  return PORTRAIT ? Math.min(52, 640 / w, 400 / h) : Math.min(44, 520 / w, 380 / h);
}

/** Explanation screen in a tutor style: teal chalkboard, question title, definition pill, figure card and key points that build up one by one. */
function MathBoard({ c }: { c: Ctx }) {
  const beats = c.scene.beats;
  let formula: string | undefined;
  let formulaAt = -1;
  for (let k = 0; k <= c.beat; k++)
    if (beats[k].formula) {
      formula = beats[k].formula;
      formulaAt = k;
    }
  const notes: { text: string; at: number }[] = [];
  for (let k = 0; k <= c.beat; k++) if (beats[k].note) notes.push({ text: beats[k].note!, at: beatAt(c, k) });
  const shown = notes.slice(-2);
  const n = SHAPE_SCENES.indexOf(c.scene) + 1;
  const cf = c.scene.type === 'class' ? currentFig(c) : null;
  const title = (word: string, before = 'Apa itu ', after = '?') => (
    <div className="board-title" style={{ fontSize: PORTRAIT ? 64 : 54, transform: `scale(${popScale(c.t, 0.05, 0.4)})` }}>
      {before}
      <span style={{ color: '#fcd34d' }}>{word}</span>
      {after}
    </div>
  );
  const pill = (text: string, from: number) => (
    <div className="board-pill" style={{ fontSize: PORTRAIT ? 26 : 22, transform: `scale(${popScale(c.t, from, 0.35)})` }}>
      {text}
    </div>
  );
  let body: ReactNode = null;
  if (c.scene.type === 'class' && cf) {
    const card = (
      <div className="board-card" style={{ transform: `scale(${popScale(c.t, 0.5, 0.45)})` }}>
        <FigureAt f={cf.f} quad={cf.quad} unit={fitUnit(cf.quad)} />
      </div>
    );
    const side = (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        {shown.map((x, i) => (
          <div key={x.at} className="board-note" style={{ fontSize: PORTRAIT ? 28 : 25, background: i === shown.length - 1 ? '#fcd34d' : '#e6f1fa', opacity: i === shown.length - 1 ? 1 : 0.75, transform: `scale(${popScale(c.t, x.at + 0.1, 0.35)})` }}>
            <MathText text={x.text} />
          </div>
        ))}
        {formula && (
          <div key={formulaAt} className="board-formula" style={{ fontSize: PORTRAIT ? 46 : 40, transform: `scale(${popScale(c.t, beatAt(c, formulaAt) + 0.2, 0.4)})` }}>
            <MathText text={formula} />
          </div>
        )}
      </div>
    );
    body = (
      <>
        {title(c.scene.label!.toLowerCase())}
        {c.scene.definition && pill(c.scene.definition, 0.3)}
        {PORTRAIT ? (
          <>
            {card}
            {side}
          </>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 36 }}>
            {card}
            <div style={{ width: 430 }}>{side}</div>
          </div>
        )}
      </>
    );
  } else if (c.scene.type === 'family') {
    body = (
      <>
        {title('segiempat', 'Keluarga ', '')}
        {pill('persegi = persegi panjang + belah ketupat', beatAt(c, 1) + 0.3)}
        <Family c={c} />
      </>
    );
  } else if (c.scene.type === 'test') {
    const q = beats.find((x) => x.quiz)!.quiz!;
    const ansIdx = beats.findIndex((x) => x.answer);
    body = (
      <>
        {title('terakhir!', 'Tes ', '')}
        <div className="board-formula" style={{ fontSize: PORTRAIT ? 36 : 34, maxWidth: PORTRAIT ? 620 : 900, textAlign: 'center', lineHeight: 1.3, transform: `scale(${popScale(c.t, 0.3, 0.4)})` }}>
          {highlight(q.q, '#be185d')}
        </div>
        {c.beat >= ansIdx && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, ...pop(c.t, beatAt(c, ansIdx) + 0.2) }}>
            <div className="board-card">
              <FigureAt f={{ shape: 'rhombus', quad: 'rhombus', layers: ['sides', 'angles'] }} quad={QUADS.rhombus} unit={24} />
            </div>
            <div className="board-title" style={{ fontSize: 46, color: '#fcd34d' }}>{beats[ansIdx].answer}</div>
          </div>
        )}
      </>
    );
  }
  return (
    <div className="chalk" style={{ position: 'absolute', inset: 0 }}>
      <ChalkSymbols />
      {n > 0 && c.scene.type === 'class' && (
        <div className="board-pill" style={{ position: 'absolute', ...(PORTRAIT ? { right: 18, top: 70 } : { left: 18, top: 18 }), fontSize: 18 }}>
          {n}/6
        </div>
      )}
      <div style={{ position: 'absolute', left: 0, right: 0, top: PORTRAIT ? 150 : 20, bottom: PORTRAIT ? 260 : 110, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', gap: PORTRAIT ? 22 : 14 }}>
        {body}
      </div>
    </div>
  );
}

/** Faint chalk symbols on the board background. */
function ChalkSymbols() {
  const syms = ['+', '×', '?', '÷', '=', '△', '□', '+', '?', '◇'];
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {syms.map((x, i) => (
        <div key={i} style={{ position: 'absolute', left: `${(i * 37 + 7) % 92}%`, top: `${(i * 53 + 11) % 88}%`, fontSize: 40 + (i % 3) * 14, color: 'rgba(255,255,255,.1)', fontWeight: 800, transform: `rotate(${(i * 23) % 40 - 20}deg)` }}>
          {x}
        </div>
      ))}
    </div>
  );
}

function Family({ c }: { c: Ctx }) {
  const reveal = cur(c)?.reveal ?? 0;
  const since = (n: number) => {
    const i = c.scene.beats.findIndex((b) => (b.reveal ?? 0) >= n);
    return i >= 0 ? beatAt(c, i) : 1e9;
  };
  type Node = { id: string; label: string; shape?: LabShapeId; color: string; x: number; y: number; level: number };
  const nodes: Node[] = [
    { id: 'root', label: 'SEGIEMPAT', color: '#1e1b4b', x: 340, y: 50, level: 1 },
    { id: 'trap', label: 'Trapesium', shape: 'trapezoid', color: SHAPE_THEME.trapezoid.hex, x: 115, y: 180, level: 1 },
    { id: 'par', label: 'Jajargenjang', shape: 'parallelogram', color: SHAPE_THEME.parallelogram.hex, x: 340, y: 180, level: 1 },
    { id: 'kite', label: 'Layang-layang', shape: 'kite', color: SHAPE_THEME.kite.hex, x: 565, y: 180, level: 1 },
    { id: 'rect', label: 'Persegi panjang', shape: 'rectangle', color: SHAPE_THEME.rectangle.hex, x: 230, y: 310, level: 2 },
    { id: 'rh', label: 'Belah ketupat', shape: 'rhombus', color: SHAPE_THEME.rhombus.hex, x: 450, y: 310, level: 2 },
    { id: 'sq', label: 'Persegi', shape: 'square', color: SHAPE_THEME.square.hex, x: 340, y: 440, level: 3 },
  ];
  const edges: [string, string, number, boolean?][] = [
    ['root', 'trap', 1],
    ['root', 'par', 1],
    ['root', 'kite', 1],
    ['par', 'rect', 2],
    ['par', 'rh', 2],
    ['kite', 'rh', 2, true],
    ['rect', 'sq', 3],
    ['rh', 'sq', 3],
  ];
  const at = (id: string) => nodes.find((n) => n.id === id)!;
  const lvlFrom = (lvl: number) => (lvl === 1 ? 0.2 : since(lvl) + (lvl === 2 ? 1 : 0.3));
  const shown = (lvl: number) => lvl === 1 || reveal >= lvl;
  const zoom = PORTRAIT ? 0.98 : 0.92;
  return (
    <div style={{ position: 'relative', width: 680, height: 500, zoom }}>
      <svg width={680} height={500} style={{ position: 'absolute', inset: 0 }}>
        {edges.map(([a, b, lvl, dashed]) => {
          if (!shown(lvl)) return null;
          const p = prog(c.t, lvlFrom(lvl) + 0.15, 0.5);
          const A = at(a);
          const B = at(b);
          return <line key={a + b} x1={A.x} y1={A.y + 26} x2={A.x + (B.x - A.x) * p} y2={A.y + 26 + (B.y - 52 - A.y) * p} stroke={dashed ? '#f9a8d4' : 'rgba(255,255,255,.85)'} strokeWidth={dashed ? 3 : 4} strokeDasharray={dashed ? '9 7' : undefined} strokeLinecap="round" />;
        })}
      </svg>
      {nodes.map((n) => {
        if (!shown(n.level)) return null;
        const hot = n.id === 'sq' && reveal >= 3;
        return (
          <div
            key={n.id}
            style={{ position: 'absolute', left: n.x - 100, top: n.y - 26, width: 200, height: 56, display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', boxSizing: 'border-box', background: '#fff', border: `${hot ? 5 : 3}px solid ${n.color}`, borderRadius: 14, ...pop(c.t, lvlFrom(n.level) + (n.id === 'root' ? 0 : 0.2)) }}
          >
            {n.shape && (
              <div style={{ width: 44, height: 36 }}>
                <ShapeFigure shape={n.shape} compact accent={n.color} className="v-fill" />
              </div>
            )}
            <div className="marker" style={{ fontSize: n.shape ? 19 : 28, color: n.color, flex: 1, textAlign: n.shape ? 'left' : 'center' }}>
              {n.label}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- overlays ----------
/** Russel owes Atik one cilok for every wrong answer: count the wrong guesses already made. */
function ciloks(abs: number): { n: number; last: number } {
  let n = 0;
  let last = -1;
  TIMELINE.scenes.forEach((ts) => {
    const sc = SCENES.find((s) => s.id === ts.id)!;
    sc.beats.forEach((b, i) => {
      const at = ts.beats[i].start + ts.beats[i].speech;
      if (b.verdict === 'wrong' && abs >= at) {
        n++;
        last = at;
      }
    });
  });
  return { n, last };
}

function CilokCounter({ c }: { c: Ctx }) {
  const { n, last } = ciloks(c.abs);
  if (n === 0) return null;
  const bump = popScale(c.abs, last, 0.4);
  return (
    <div style={{ position: 'absolute', ...(PORTRAIT ? { left: 16, top: 70 } : { right: 16, top: 18 }), zIndex: 27, display: 'flex', alignItems: 'center', gap: 8, background: '#fff7ed', border: '4px solid #1e1b4b', borderRadius: 999, padding: '4px 16px 4px 10px', transform: `scale(${0.85 + 0.15 * bump})`, transformOrigin: PORTRAIT ? 'left center' : 'right center', boxShadow: '0 6px 14px rgba(0,0,0,.25)' }}>
      <span style={{ fontSize: 30 }}>🍡</span>
      <span style={{ fontFamily: 'Anton, sans-serif', fontSize: 28, color: '#1e1b4b', letterSpacing: 1 }}>UTANG CILOK: {n}</span>
    </div>
  );
}

/**
 * Subtitles: the spoken line in chunks, the current chunk shown.
 * Story shots: big condensed caps with a small yellow name tag (story-channel style).
 * Board shots: a dark rounded bar with key words in yellow (tutor style).
 */
function Subtitles({ c, board }: { c: Ctx; board: boolean }) {
  const b = cur(c);
  if (!b || c.t > speechEnd(c) + 0.15) return null;
  const per = board ? 6 : 3;
  const words = b.say.split(/\s+/);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += per) chunks.push(words.slice(i, i + per).join(' '));
  const b0 = beatAt(c, c.beat);
  const total = chunks.reduce((s, x) => s + x.length, 0);
  const frac = clamp((c.t - b0) / Math.max(0.1, speechEnd(c) - b0));
  let acc = 0;
  let idx = chunks.length - 1;
  let startFrac = 0;
  for (let i = 0; i < chunks.length; i++) {
    const next = acc + chunks[i].length / total;
    if (frac <= next) {
      idx = i;
      startFrac = acc;
      break;
    }
    acc = next;
  }
  if (idx === chunks.length - 1 && frac > acc) startFrac = acc;
  const chunkStart = b0 + startFrac * (speechEnd(c) - b0);
  const name = b.who === 'atik' ? 'ATIK' : 'RUSSEL';
  if (board)
    return (
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: PORTRAIT ? 150 : 26, display: 'flex', justifyContent: 'center', zIndex: 25 }}>
        <div className="board-sub" style={{ fontSize: PORTRAIT ? 32 : 28, maxWidth: W - 60 }}>
          <span className="board-sub-name">{name}</span>
          {highlight(chunks[idx])}
        </div>
      </div>
    );
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: PORTRAIT ? 880 : undefined, bottom: PORTRAIT ? undefined : 40, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, zIndex: 25 }}>
      <div className="story-name">{name}</div>
      <div key={idx} className="story-sub" style={{ fontSize: PORTRAIT ? 64 : 58, maxWidth: W - 60, transform: `scale(${0.9 + 0.1 * popScale(c.t, chunkStart, 0.2)})` }}>
        {chunks[idx].toUpperCase()}
      </div>
    </div>
  );
}

function TitleCard({ c }: { c: Ctx }) {
  const title = c.scene.title;
  if (!title || c.t > 4.6) return null;
  const out = 1 - prog(c.t, 4.2, 0.4);
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: PORTRAIT ? 170 : 40, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, zIndex: 30, opacity: out }}>
      <div style={{ ...pop(c.t, 0.1, 0.35), background: '#fde047', color: '#1e1b4b', fontFamily: 'Anton, sans-serif', fontSize: 24, padding: '2px 16px', borderRadius: 6, letterSpacing: 1 }}>SEGIEMPATKU · EPISODE 1</div>
      {title.map((line, i) => (
        <div key={line} className="title-big" style={{ ...pop(c.t, 0.25 + i * 0.3, 0.4), fontSize: PORTRAIT ? 66 : 76, color: i === 1 ? '#fde047' : '#fff' }}>
          {line}
        </div>
      ))}
    </div>
  );
}

function SceneCard({ c }: { c: Ctx }) {
  if (!c.scene.card || c.t > c.timed.lead) return null;
  const a = Math.min(prog(c.t, 0, 0.3), 1 - prog(c.t, c.timed.lead - 0.4, 0.4));
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(15,12,40,.92)', display: 'grid', placeItems: 'center', opacity: a, zIndex: 40 }}>
      <div className="title-big" style={{ fontSize: PORTRAIT ? 64 : 78, color: '#fde047', transform: `scale(${0.9 + 0.1 * prog(c.t, 0, 1.6)})` }}>
        {c.scene.card}
      </div>
    </div>
  );
}

function Progress({ c }: { c: Ctx }) {
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 7, background: 'rgba(0,0,0,.2)', zIndex: 50 }}>
      <div style={{ width: `${(c.abs / TIMELINE.duration) * 100}%`, height: '100%', background: 'linear-gradient(90deg,#fde047,#fb923c)' }} />
    </div>
  );
}

// ---------- frame ----------
function context(t: number): Ctx {
  const idx = TIMELINE.scenes.findIndex((s) => t < s.end);
  const timed = TIMELINE.scenes[idx === -1 ? TIMELINE.scenes.length - 1 : idx];
  const scene = SCENES.find((s) => s.id === timed.id)!;
  let beat = -1;
  timed.beats.forEach((b, i) => {
    if (t >= b.start) beat = i;
  });
  return { abs: t, t: t - timed.start, beat, timed, scene };
}

export default function Studio() {
  const initial = Number(new URLSearchParams(location.search).get('t') ?? 0);
  const [t, setT] = useState(initial);
  useEffect(() => {
    const w = window as unknown as { __render: (x: number) => void; __duration: number };
    w.__render = (x: number) => flushSync(() => setT(x));
    w.__duration = TIMELINE.duration;
  }, []);
  const c = context(t);
  const shot = shotNow(c);
  const set: SetName = c.scene.set === 'yard' ? 'yard' : 'class';
  return (
    <div className="stage" style={{ width: W, height: H }}>
      {shot === 'board' ? <MathBoard c={c} /> : <World3D c={c} set={set} shot={shot} />}
      {shot !== 'board' && <div className="warm-haze" />}
      {shot !== 'board' && <div className="vignette" />}
      <CilokCounter c={c} />
      <Countdown c={c} />
      <Stamp c={c} />
      <TitleCard c={c} />
      <Subtitles c={c} board={shot === 'board'} />
      <SceneCard c={c} />
      <Progress c={c} />
      <div style={{ position: 'absolute', right: 16, top: PORTRAIT ? 18 : undefined, bottom: PORTRAIT ? undefined : 10, fontFamily: 'Anton, sans-serif', fontSize: 18, color: 'rgba(255,255,255,.75)', textShadow: '0 2px 4px rgba(0,0,0,.4)', zIndex: 26, letterSpacing: 1 }}>SEGIEMPATKU</div>
    </div>
  );
}
