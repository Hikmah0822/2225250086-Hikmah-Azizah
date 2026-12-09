/**
 * A tiny 3D world built from CSS 3D transforms (no 3D library): boxes, planes and two sets
 * (school yard and classroom). World units are px; y points UP here and is converted to CSS
 * (y down) by `at()`. Faces are shaded by hand (top lighter, sides darker) for a blocky 3D look.
 */
import type { CSSProperties, ReactNode } from 'react';

export type V3 = [number, number, number];

/** CSS translate for a world point (y up). */
export const at = (x: number, y: number, z: number) => `translate3d(${x}px, ${-y}px, ${z}px)`;

/** Lighten (k > 0) or darken (k < 0) a #rrggbb colour. */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(Math.min(255, Math.max(0, k >= 0 ? c + (255 - c) * k : c * (1 + k))));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

// Thin dark edge on every face gives the cartoon (toon) outline look.
const FACE: CSSProperties = { position: 'absolute', backfaceVisibility: 'hidden', boxShadow: 'inset 0 0 0 1.6px rgba(58,38,22,.55)' };

/** A group that positions and rotates its children (rotation order: Y, then X, then Z). */
export function G({ p = [0, 0, 0], ry = 0, rx = 0, rz = 0, children }: { p?: V3; ry?: number; rx?: number; rz?: number; children: ReactNode }) {
  return <div style={{ position: 'absolute', transformStyle: 'preserve-3d', transform: `${at(...p)} rotateY(${ry}deg) rotateX(${rx}deg) rotateZ(${rz}deg)` }}>{children}</div>;
}

interface BoxProps {
  /** Size: width (x), height (y), depth (z). */
  s: V3;
  /** Centre. */
  p?: V3;
  c: string;
  /** Optional colours per face. */
  top?: string;
  front?: string;
  /** Content drawn on the front face (e.g. a face or a board). */
  children?: ReactNode;
  ry?: number;
  rx?: number;
  rz?: number;
  radius?: number;
}

/** A shaded box. */
export function Box({ s: [w, h, d], p = [0, 0, 0], c, top, front, children, ry = 0, rx = 0, rz = 0, radius = 0 }: BoxProps) {
  const face = (W: number, H: number, transform: string, bg: string, content?: ReactNode) => (
    <div style={{ ...FACE, left: -W / 2, top: -H / 2, width: W, height: H, transform, background: bg, borderRadius: radius }}>{content}</div>
  );
  return (
    <div style={{ position: 'absolute', transformStyle: 'preserve-3d', transform: `${at(...p)} rotateY(${ry}deg) rotateX(${rx}deg) rotateZ(${rz}deg)` }}>
      {face(w, h, `translateZ(${d / 2}px)`, front ?? c, children)}
      {face(w, h, `rotateY(180deg) translateZ(${d / 2}px)`, shade(c, -0.3))}
      {face(d, h, `rotateY(90deg) translateZ(${w / 2}px)`, shade(c, -0.16))}
      {face(d, h, `rotateY(-90deg) translateZ(${w / 2}px)`, shade(c, -0.1))}
      {face(w, d, `rotateX(90deg) translateZ(${h / 2}px)`, top ?? shade(c, 0.14))}
      {face(w, d, `rotateX(-90deg) translateZ(${h / 2}px)`, shade(c, -0.4))}
    </div>
  );
}

/** A flat rectangle. `facing`: 'up' (floor), 'down' (ceiling), 'front' (+z), 'right' (+x), 'left' (-x). */
export function Plane({ w, h, p, facing, bg, children }: { w: number; h: number; p: V3; facing: 'up' | 'down' | 'front' | 'right' | 'left'; bg: string; children?: ReactNode }) {
  const rot = { up: 'rotateX(90deg)', down: 'rotateX(-90deg)', front: '', right: 'rotateY(90deg)', left: 'rotateY(-90deg)' }[facing];
  return (
    <div style={{ position: 'absolute', transformStyle: 'preserve-3d', transform: `${at(...p)} ${rot}` }}>
      <div style={{ ...FACE, left: -w / 2, top: -h / 2, width: w, height: h, background: bg }}>{children}</div>
    </div>
  );
}

/** Soft round shadow on the floor. */
export function Shadow({ x, z, r = 50, o = 0.28 }: { x: number; z: number; r?: number; o?: number }) {
  return <Plane w={r * 2} h={r * 1.4} p={[x, 0.6, z]} facing="up" bg={`radial-gradient(closest-side, rgba(15,23,42,${o}), transparent)`} />;
}

// ---------- props ----------
function Desk({ x, z }: { x: number; z: number }) {
  return (
    <>
      <Box s={[120, 8, 70]} p={[x, 74, z]} c="#b7793f" />
      {[-52, 52].map((dx) => [-28, 28].map((dz) => <Box key={`${dx}${dz}`} s={[6, 70, 6]} p={[x + dx, 35, z + dz]} c="#4b5563" />))}
      <Box s={[110, 26, 60]} p={[x, 57, z]} c="#a16a35" />
      {/* chair */}
      <Box s={[60, 6, 56]} p={[x, 44, z + 62]} c="#2563eb" />
      <Box s={[60, 46, 6]} p={[x, 70, z + 90]} c="#2563eb" />
      {[-26, 26].map((dx) => <Box key={dx} s={[5, 42, 5]} p={[x + dx, 21, z + 62]} c="#4b5563" />)}
    </>
  );
}

function Tree({ x, z, k = 1 }: { x: number; z: number; k?: number }) {
  return (
    <>
      <Box s={[30 * k, 150 * k, 30 * k]} p={[x, 75 * k, z]} c="#7c4a2a" />
      <Box s={[170 * k, 110 * k, 170 * k]} p={[x, 190 * k, z]} c="#3f9d4c" />
      <Box s={[120 * k, 80 * k, 120 * k]} p={[x + 20 * k, 270 * k, z - 10 * k]} c="#4caf5a" />
      <Shadow x={x} z={z} r={110 * k} o={0.22} />
    </>
  );
}

function Window({ w = 150, h = 120 }: { w?: number; h?: number }) {
  return (
    <div style={{ width: w, height: h, background: 'linear-gradient(160deg,#bfe3ff,#7fb8e6)', border: '8px solid #f8fafc', boxSizing: 'border-box', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
      <div style={{ borderRight: '6px solid #f8fafc' }} />
      <div />
    </div>
  );
}

// ---------- sets ----------
export const BOARD = { w: 440, h: 270, y: 225, z: -300 };

/** Classroom: board on the back wall, windows on the left, door on the right, desks at the sides. */
export function Classroom({ board }: { board: ReactNode }) {
  const wallH = 460;
  return (
    <>
      {/* floor with planks */}
      <Plane w={1600} h={1300} p={[0, 0, 150]} facing="up" bg="repeating-linear-gradient(90deg,#c99862 0 78px,#bd8b55 78px 80px)" />
      {/* ceiling */}
      <Plane w={1600} h={1300} p={[0, wallH, 150]} facing="down" bg="#efe9dc" />
      {/* back wall */}
      <Plane w={1600} h={wallH} p={[0, wallH / 2, -320]} facing="front" bg="linear-gradient(180deg,#f2e8d2 0 70%,#c9b48f 70% 71%,#d8c4a0 71%)">
        {/* clock */}
        <div style={{ position: 'absolute', left: 1050, top: 40, width: 56, height: 56, borderRadius: 28, background: '#fff', border: '6px solid #334155' }}>
          <div style={{ position: 'absolute', left: 25, top: 10, width: 3, height: 20, background: '#334155' }} />
          <div style={{ position: 'absolute', left: 25, top: 26, width: 16, height: 3, background: '#334155' }} />
        </div>
        {/* posters */}
        <div style={{ position: 'absolute', left: 330, top: 120, width: 80, height: 110, background: '#fde68a', border: '4px solid #f59e0b', fontSize: 14, fontWeight: 800, color: '#92400e', textAlign: 'center', paddingTop: 30, boxSizing: 'border-box' }}>
          △□
          <br />◇
        </div>
        <div style={{ position: 'absolute', left: 1180, top: 120, width: 90, height: 70, background: '#bbf7d0', border: '4px solid #16a34a' }} />
      </Plane>
      {/* board frame + board */}
      <Box s={[BOARD.w + 24, BOARD.h + 24, 10]} p={[0, BOARD.y, BOARD.z - 14]} c="#94a3b8" />
      <Plane w={BOARD.w} h={BOARD.h} p={[0, BOARD.y, BOARD.z - 8]} facing="front" bg="#fbfdff">
        {board}
      </Plane>
      <Box s={[BOARD.w, 8, 18]} p={[0, BOARD.y - BOARD.h / 2 - 14, BOARD.z - 2]} c="#94a3b8" />
      {/* teacher's table */}
      <Box s={[160, 76, 70]} p={[-420, 38, -230]} c="#9a6436" />
      <Box s={[40, 30, 30]} p={[-440, 91, -230]} c="#ef4444" />
      {/* left wall with windows */}
      <Plane w={1300} h={wallH} p={[-650, wallH / 2, 150]} facing="right" bg="linear-gradient(180deg,#efe3c8 0 70%,#c9b48f 70% 71%,#d8c4a0 71%)">
        {[150, 450, 750].map((x) => (
          <div key={x} style={{ position: 'absolute', left: x, top: 90 }}>
            <Window />
          </div>
        ))}
      </Plane>
      {/* right wall with door */}
      <Plane w={1300} h={wallH} p={[650, wallH / 2, 150]} facing="left" bg="linear-gradient(180deg,#efe3c8 0 70%,#c9b48f 70% 71%,#d8c4a0 71%)">
        <div style={{ position: 'absolute', left: 420, top: 170, width: 120, height: 290, background: '#8b5a2b', border: '6px solid #6b4420' }}>
          <div style={{ position: 'absolute', right: 12, top: 140, width: 12, height: 12, borderRadius: 6, background: '#fbbf24' }} />
        </div>
      </Plane>
      {/* desks */}
      {[-470, 470].map((x) => [-40, 160, 360].map((z) => <Desk key={`${x}${z}`} x={x} z={z} />))}
    </>
  );
}

/** School yard: building with red roof, flag pole, trees, paving. */
export function Yard() {
  return (
    <>
      <Plane w={3000} h={2200} p={[0, 0, 0]} facing="up" bg="linear-gradient(180deg,#86c46a,#6fae55)" />
      {/* paving path */}
      <Plane w={520} h={1600} p={[0, 0.4, 200]} facing="up" bg="repeating-linear-gradient(0deg,#a9a398 0 58px,#968f84 58px 60px)" />
      {/* building */}
      <Box s={[1500, 300, 200]} p={[0, 150, -720]} c="#f4efe4" front="linear-gradient(180deg,#f4efe4 0 78%,#d9cdb6 78%)">
        <div style={{ position: 'absolute', inset: 0 }}>
          {[80, 300, 520, 960, 1180].map((x) => (
            <div key={x} style={{ position: 'absolute', left: x, top: 70 }}>
              <Window w={160} h={120} />
            </div>
          ))}
          <div style={{ position: 'absolute', left: 690, top: 60, width: 120, height: 180, background: '#7c4a2a', border: '6px solid #5b3418' }} />
          <div style={{ position: 'absolute', left: 600, top: 12, width: 300, height: 40, background: '#1d4ed8', color: '#fff', fontWeight: 900, fontSize: 24, textAlign: 'center', lineHeight: '40px', fontFamily: 'Poppins, sans-serif' }}>SMP NUSANTARA</div>
        </div>
      </Box>
      {/* roof */}
      <Box s={[1560, 40, 260]} p={[0, 320, -720]} c="#c2410c" />
      <Box s={[1500, 40, 200]} p={[0, 356, -720]} c="#b33a0a" />
      {/* flag pole */}
      <Box s={[8, 300, 8]} p={[-330, 150, -380]} c="#cbd5e1" />
      <Box s={[70, 22, 2]} p={[-292, 287, -380]} c="#dc2626" />
      <Box s={[70, 22, 2]} p={[-292, 265, -380]} c="#f8fafc" />
      <Box s={[70, 14, 70]} p={[-330, 7, -380]} c="#94a3b8" />
      <Tree x={520} z={-420} />
      <Tree x={-700} z={-300} k={1.1} />
      <Tree x={800} z={-150} k={0.9} />
      {/* bench */}
      <Box s={[180, 10, 50]} p={[380, 46, -150]} c="#1d4ed8" />
      {[-70, 70].map((dx) => <Box key={dx} s={[10, 42, 40]} p={[380 + dx, 21, -150]} c="#475569" />)}
    </>
  );
}

// ---------- camera ----------
export interface Cam {
  c: V3; // camera position
  t: V3; // looks at
}

/**
 * CSS transform for the world so that the camera at `c` looks at `t`.
 * P is the CSS perspective (distance from the viewer to the screen plane).
 */
export function cameraTransform({ c, t }: Cam, P: number): string {
  // Convert to CSS axes (y down).
  const C = [c[0], -c[1], c[2]];
  const T = [t[0], -t[1], t[2]];
  const d = [T[0] - C[0], T[1] - C[1], T[2] - C[2]];
  const yaw = Math.atan2(d[0], -d[2]);
  const h = Math.hypot(d[0], d[2]);
  const pitch = Math.atan2(-d[1], h);
  return `translateZ(${P}px) rotateX(${pitch}rad) rotateY(${yaw}rad) translate3d(${-C[0]}px, ${-C[1]}px, ${-C[2]}px)`;
}
