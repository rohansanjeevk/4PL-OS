// What The Waterline's scenes share (#1506): a container and the colours of the sea.
import type { Paint } from '../viz/waterLayout';

const FILL: Record<Paint, string> = { past: 'var(--red)', late: 'var(--amber)', risk: 'var(--scene-chalk)', ok: 'var(--scene-under)' };

/** The sea's two washes, as `<id>-sea` and `<id>-far`, and the ribs of a container's side. */
export function WaterDefs({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-sea`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="var(--scene-sea1)" />
        <stop offset="1" stopColor="var(--scene-sea2)" />
      </linearGradient>
      <linearGradient id={`${id}-far`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="var(--scene-far)" stopOpacity=".55" />
        <stop offset="1" stopColor="var(--scene-sea1)" stopOpacity=".75" />
      </linearGradient>
      <pattern id="water-ribs" width="4" height="8" patternUnits="userSpaceOnUse">
        <path d="M0 0h1.4v8H0z" fill="#000" opacity=".16" />
      </pattern>
    </defs>
  );
}

/** The long side of a container, or its door end. At risk has an amber edge, so the four are told apart without their colour. */
export function Hull({ paint, w, h, doors }: { paint: Paint; w: number; h: number; doors?: boolean }) {
  return (
    <>
      <rect width={w} height={h} rx={1} fill={FILL[paint]} />
      {doors && w > 9 && <path d={`M${w * 0.3} 1V${h - 1}M${w * 0.5} 1V${h - 1}M${w * 0.7} 1V${h - 1}`} stroke="#000" strokeWidth=".8" opacity=".3" />}
      {!doors && w > 9 && <rect x={w > 54 ? 38 : 0} width={w > 54 ? w - 38 : w} height={h} rx={1} fill="url(#water-ribs)" />}
      <rect y={h - Math.min(1.6, h / 5)} width={w} height={Math.min(1.6, h / 5)} fill="#000" opacity=".22" />
      <rect width={w} height={Math.min(1.4, h / 5)} fill="#fff" opacity=".38" />
      {paint === 'risk' && <rect x=".75" y=".75" width={Math.max(0.5, w - 1.5)} height={h - 1.5} fill="none" stroke="var(--amber)" strokeWidth="1.5" />}
      {paint === 'past' && w > 9 && <path d={`M${w - Math.min(6, w / 4)} 0H${w}V${h}H${w - Math.min(6, w / 4)}z`} fill="#fff" opacity=".85" />}
    </>
  );
}
