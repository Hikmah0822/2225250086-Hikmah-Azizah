/**
 * Russel and Atik: original blocky 3D students (SMP uniform: white shirt, navy bottoms).
 * Their faces are their own design: big round eyes with iris and shine, Russel with freckles and a
 * hair tuft, Atik in a hijab with eyelashes. Every pose is a pure function of time.
 */
import { Box, G } from './World';

export type Who = 'russel' | 'atik';
export type Act = 'idle' | 'talk' | 'point' | 'run' | 'jump' | 'facepalm' | 'shock' | 'cheer' | 'wave' | 'think' | 'panic';
export type Mood = 'happy' | 'shock' | 'sad' | 'panic';

const SKIN = { russel: '#d39a62', atik: '#f0c49d' };
const HAIR = '#2a1d16';
const SHIRT = '#f8fafc';
const NAVY = '#1e3a8a';
const HIJAB = '#f4f1ea';

interface Pose {
  lift: number; // whole body up (jump)
  lean: number; // forward lean (deg)
  legP: number;
  legN: number;
  armP: [number, number]; // [rx, rz] for the +x arm
  armN: [number, number];
  headRx: number;
  headRy: number;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** Joint angles for an action. `k` (0..1) blends from idle into the action. */
export function pose(act: Act, t: number, at: number, k: number, talking: number): Pose {
  const idle: Pose = {
    lift: Math.sin(t * 2) * 1,
    lean: 0,
    legP: 0,
    legN: 0,
    armP: [Math.sin(t * 1.6) * 4 + talking * (18 + Math.sin(t * 5) * 12), -6],
    armN: [-Math.sin(t * 1.6) * 4, 6],
    headRx: talking * Math.sin(t * 6) * 3,
    headRy: 0,
  };
  let a: Pose = idle;
  switch (act) {
    case 'run': {
      const s = Math.sin(t * 15);
      a = { ...idle, lift: Math.abs(s) * 7, lean: 10, legP: s * 45, legN: -s * 45, armP: [-s * 45, -8], armN: [s * 45, 8] };
      break;
    }
    case 'jump': {
      const hop = Math.abs(Math.sin(at * 6.5)) * 46 * (1 - clamp((at - 1.2) / 0.6));
      a = { ...idle, lift: hop, armP: [10, -150 + Math.sin(t * 9) * 10], armN: [10, 150 - Math.sin(t * 9) * 10] };
      break;
    }
    case 'cheer': {
      a = { ...idle, lift: Math.abs(Math.sin(at * 7)) * 22, armP: [8, -160 + Math.sin(t * 10) * 12], armN: [8, 160 - Math.sin(t * 10) * 12] };
      break;
    }
    case 'facepalm':
      a = { ...idle, armP: [140, 22], headRx: -12 };
      break;
    case 'think':
      // scratching the head: hand beside the hair, wiggling
      a = { ...idle, armP: [-6 + Math.sin(t * 14) * 6, -172], headRx: -4, headRy: -10 };
      break;
    case 'shock':
      a = { ...idle, lift: Math.abs(Math.sin(at * 9)) * 10 * (1 - clamp(at / 0.8)), armP: [30, -65], armN: [30, 65], headRx: 6 };
      break;
    case 'panic': {
      // Both hands up beside the head (face stays visible), whole body trembling.
      const shiver = Math.sin(t * 38) * 2.5;
      a = { ...idle, lift: Math.abs(Math.sin(t * 19)) * 3, armP: [12 + shiver, -150], armN: [12 - shiver, 150], headRx: Math.sin(t * 9) * 3, headRy: Math.sin(t * 13) * 6 };
      break;
    }
    case 'point':
      a = { ...idle, armP: [15, -100] };
      break;
    case 'wave':
      a = { ...idle, armP: [10, -150 + Math.sin(t * 10) * 22] };
      break;
    case 'talk':
      a = { ...idle, armN: [20 + Math.sin(t * 4) * 15, 10] };
      break;
  }
  const mix = (x: number, y: number) => x + (y - x) * k;
  return {
    lift: mix(idle.lift, a.lift),
    lean: mix(idle.lean, a.lean),
    legP: mix(idle.legP, a.legP),
    legN: mix(idle.legN, a.legN),
    armP: [mix(idle.armP[0], a.armP[0]), mix(idle.armP[1], a.armP[1])],
    armN: [mix(idle.armN[0], a.armN[0]), mix(idle.armN[1], a.armN[1])],
    headRx: mix(idle.headRx, a.headRx),
    headRy: mix(idle.headRy, a.headRy),
  };
}

function Face({ who, t, mouth, mood, look }: { who: Who; t: number; mouth: number; mood: Mood; look: number }) {
  const offset = who === 'russel' ? 0 : 1.7;
  const cycle = (t + offset) % 3.9;
  const blink = cycle < 0.14 ? Math.sin((cycle / 0.14) * Math.PI) : 0;
  const panic = mood === 'panic';
  const open = panic ? 1.22 : mood === 'shock' ? 1.15 : 1 - blink * 0.9;
  // Panicked eyes: tiny trembling pupils.
  const jx = panic ? Math.sin(t * 47) * 1.2 : 0;
  const jy = panic ? Math.cos(t * 41) * 0.9 : 0;
  const eye = (x: number) => (
    <g key={x}>
      <ellipse cx={x} cy={30} rx={who === 'russel' ? 9.5 : 9} ry={10.5 * open} fill="#fff" stroke="#2b1d14" strokeWidth={1.2} />
      {open > 0.35 && (
        <>
          <circle cx={x + look + jx} cy={31 + jy} r={panic ? 3.6 : 6.4} fill={who === 'russel' ? '#6b3f1d' : '#3b2416'} />
          <circle cx={x + look + jx} cy={31 + jy} r={panic ? 2 : 3.4} fill="#120c08" />
          {!panic && <circle cx={x + look + 2} cy={28} r={2} fill="#fff" />}
        </>
      )}
      {who === 'atik' && open > 0.35 && (
        <path d={x < 33 ? `M${x - 9} 24 l-4 -3 M${x - 7} 21 l-2 -4` : `M${x + 9} 24 l4 -3 M${x + 7} 21 l2 -4`} stroke="#2b1d14" strokeWidth={1.4} strokeLinecap="round" />
      )}
    </g>
  );
  const browY = panic ? 9 : mood === 'shock' ? 11 : mood === 'sad' ? 16 : 14;
  const browTilt = mood === 'sad' ? 3 : 0;
  const thick = who === 'russel' ? 3.6 : 2;
  const talking = mouth > 0.06;
  return (
    <svg viewBox="0 0 66 62" width={66} height={62} style={{ display: 'block' }}>
      {/* panic: blue forehead lines */}
      {panic && (
        <g stroke="#3b82f6" strokeWidth={1.6} strokeLinecap="round" opacity={0.75}>
          {[22, 27, 32, 37, 42].map((x) => (
            <line key={x} x1={x} y1={0} x2={x} y2={6 + (x % 2) * 2} />
          ))}
        </g>
      )}
      {/* brows (panic: worried, inner ends raised) */}
      {panic ? (
        <>
          <path d="M11 17 Q19 15 28 11" stroke="#2b1d14" strokeWidth={thick} fill="none" strokeLinecap="round" />
          <path d="M38 11 Q47 15 55 17" stroke="#2b1d14" strokeWidth={thick} fill="none" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d={`M12 ${browY + browTilt} Q20 ${browY - 4} 28 ${browY}`} stroke="#2b1d14" strokeWidth={thick} fill="none" strokeLinecap="round" />
          <path d={`M38 ${browY} Q46 ${browY - 4} 54 ${browY + browTilt}`} stroke="#2b1d14" strokeWidth={thick} fill="none" strokeLinecap="round" />
        </>
      )}
      {eye(21)}
      {eye(45)}
      {/* cheeks */}
      {who === 'russel' ? (
        <g fill="#9a5b2e" opacity={0.6}>
          <circle cx={13} cy={42} r={1.1} />
          <circle cx={17} cy={44} r={1.1} />
          <circle cx={12} cy={46} r={1.1} />
          <circle cx={53} cy={42} r={1.1} />
          <circle cx={49} cy={44} r={1.1} />
          <circle cx={54} cy={46} r={1.1} />
        </g>
      ) : (
        <g fill="#f59eb0" opacity={0.7}>
          <ellipse cx={12} cy={43} rx={5} ry={3} />
          <ellipse cx={54} cy={43} rx={5} ry={3} />
        </g>
      )}
      {/* nose */}
      <path d="M33 37 q-2 4 1 5" stroke="#8a5a36" strokeWidth={1.6} fill="none" strokeLinecap="round" opacity={0.7} />
      {/* sweat drops */}
      {panic && (
        <g fill="#7dd3fc" stroke="#0284c7" strokeWidth={0.8}>
          <path d={`M58 ${10 + ((t * 30) % 14)} q-3 5 0 7 q3 -2 0 -7 Z`} />
          <path d={`M7 ${16 + ((t * 24 + 6) % 12)} q-2.4 4 0 5.6 q2.4 -1.6 0 -5.6 Z`} />
        </g>
      )}
      {/* mouth */}
      {panic ? (
        // Wide, wobbly panicked mouth; opens further while speaking.
        <g>
          <path
            d={`M21 ${49 - mouth * 2} Q27 ${45 - mouth * 3} 33 ${49 - mouth * 2} Q39 ${45 - mouth * 3} 45 ${49 - mouth * 2} L45 ${51 + mouth * 4} Q33 ${57 + mouth * 5} 21 ${51 + mouth * 4} Z`}
            fill="#5b1414"
            stroke="#2b1d14"
            strokeWidth={1}
          />
          <path d={`M23 ${49 - mouth * 2} L43 ${49 - mouth * 2}`} stroke="#fff" strokeWidth={2.2} strokeLinecap="round" />
        </g>
      ) : mood === 'shock' && !talking ? (
        <ellipse cx={33} cy={51} rx={4} ry={5} fill="#5b1414" />
      ) : talking ? (
        <g>
          <ellipse cx={33} cy={50} rx={(who === 'russel' ? 8 : 6) + mouth * 2} ry={1.8 + mouth * 5.5} fill="#5b1414" />
          <ellipse cx={33} cy={52 + mouth * 2} rx={4 + mouth} ry={1 + mouth * 2} fill="#f87171" />
        </g>
      ) : mood === 'sad' ? (
        <path d="M26 52 Q33 48 40 52" stroke="#5b1414" strokeWidth={2.4} fill="none" strokeLinecap="round" />
      ) : (
        <path d={who === 'russel' ? 'M23 47 Q33 56 43 47' : 'M27 48 Q33 53 39 48'} stroke="#5b1414" strokeWidth={2.4} fill={who === 'russel' ? '#fff' : 'none'} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/** One arm. `longSleeve`: the shirt covers the arm down to the wrist (Atik, with hijab). */
function Arm({ x, rot, skin, longSleeve }: { x: number; rot: [number, number]; skin: string; longSleeve?: boolean }) {
  return (
    <G p={[x, 120, 0]} rx={rot[0]} rz={rot[1]}>
      <Box s={[21, 30, 21]} p={[0, -14, 0]} c={SHIRT} />
      {longSleeve ? (
        <>
          <Box s={[19, 30, 19]} p={[0, -43, 0]} c={SHIRT} />
          <Box s={[20, 4, 20]} p={[0, -56, 0]} c="#e2e8f0" />
        </>
      ) : (
        <Box s={[17, 30, 17]} p={[0, -43, 0]} c={skin} />
      )}
      <Box s={[19, 14, 19]} p={[0, -64, 0]} c={skin} />
    </G>
  );
}

function Leg({ x, rx, pants }: { x: number; rx: number; pants: string }) {
  return (
    <G p={[x, 60, 0]} rx={rx}>
      <Box s={[24, 52, 24]} p={[0, -26, 0]} c={pants} />
      <Box s={[26, 11, 32]} p={[0, -53, 4]} c="#111827" />
    </G>
  );
}

export interface KidProps {
  who: Who;
  x: number;
  z: number;
  ry: number;
  t: number;
  act: Act;
  actT: number; // seconds since the action started
  actK: number; // blend 0..1
  mouth: number;
  mood: Mood;
  look?: number;
  paper?: boolean;
}

export default function Kid({ who, x, z, ry, t, act, actT, actK, mouth, mood, look = 0, paper }: KidProps) {
  const p = pose(act, t, actT, actK, mouth > 0.06 ? 1 : 0);
  const skin = SKIN[who];
  const girl = who === 'atik';
  return (
    <G p={[x, p.lift, z]} ry={ry}>
      <G rx={p.lean}>
        <Leg x={15} rx={-p.legP} pants={girl ? HIJAB : NAVY} />
        <Leg x={-15} rx={-p.legN} pants={girl ? HIJAB : NAVY} />
        {girl ? <Box s={[70, 62, 42]} p={[0, 34, 0]} c={NAVY} /> : <Box s={[64, 10, 34]} p={[0, 63, 0]} c="#111827" />}
        {/* shirt with pocket, badge and (Russel) tie */}
        <Box s={[64, 64, 34]} p={[0, 96, 0]} c={SHIRT}>
          <svg viewBox="0 0 64 64" width={64} height={64} style={{ display: 'block' }}>
            <rect x={40} y={20} width={14} height={12} rx={2} fill="none" stroke="#cbd5e1" strokeWidth={1.5} />
            <rect x={9} y={22} width={18} height={6} rx={1} fill={girl ? '#a855f7' : '#f97316'} />
            {!girl && <path d="M29 0 L35 0 L34 6 L37 36 L32 42 L27 36 L30 6 Z" fill={NAVY} />}
          </svg>
        </Box>
        {girl && <Box s={[78, 40, 44]} p={[0, 116, 2]} c={HIJAB} />}
        <Box s={[24, 10, 22]} p={[0, 131, 0]} c={skin} />
        <Arm x={43} rot={p.armP} skin={skin} longSleeve={girl} />
        {paper && (
          <Box s={[64, 80, 3]} p={[0, 248, 14]} rz={Math.sin(t * 8) * 5} c="#ffffff">
            <div style={{ fontFamily: 'Poppins, sans-serif', fontWeight: 900, color: '#dc2626', fontSize: 34, textAlign: 'center', lineHeight: '80px' }}>100</div>
          </Box>
        )}
        <Arm x={-43} rot={p.armN} skin={skin} longSleeve={girl} />
        <G p={[0, 136, 0]} rx={p.headRx} ry={p.headRy}>
          <Box s={[66, 62, 58]} p={[0, 32, 0]} c={skin}>
            <Face who={who} t={t} mouth={mouth} mood={mood} look={look} />
          </Box>
          {girl ? (
            <>
              <Box s={[78, 14, 68]} p={[0, 68, -2]} c={HIJAB} />
              <Box s={[8, 76, 66]} p={[37, 30, -2]} c={HIJAB} />
              <Box s={[8, 76, 66]} p={[-37, 30, -2]} c={HIJAB} />
              <Box s={[78, 76, 8]} p={[0, 30, -34]} c={HIJAB} />
              <Box s={[78, 9, 6]} p={[0, 61, 31]} c={HIJAB} />
              <Box s={[6, 6, 4]} p={[30, 50, 33]} c="#f472b6" />
            </>
          ) : (
            <>
              <Box s={[70, 18, 62]} p={[0, 70, 0]} c={HAIR} />
              <Box s={[70, 12, 8]} p={[0, 58, 28]} c={HAIR} />
              <Box s={[6, 28, 50]} p={[34, 52, -4]} c={HAIR} />
              <Box s={[6, 28, 50]} p={[-34, 52, -4]} c={HAIR} />
              <Box s={[70, 44, 8]} p={[0, 44, -30]} c={HAIR} />
              <Box s={[12, 24, 12]} p={[8, 86, 6]} rz={-25} c={HAIR} />
              <Box s={[10, 16, 10]} p={[-6, 82, 2]} rz={20} c={HAIR} />
            </>
          )}
        </G>
      </G>
    </G>
  );
}
