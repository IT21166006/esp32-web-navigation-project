import { M } from "@/lib/nav";

/** Google-Maps-style turn arrows drawn with plain SVG strokes. */
export default function ManeuverIcon({
  code,
  size = 48,
  color = "#fff",
}: {
  code: number;
  size?: number;
  color?: string;
}) {
  const common = { fill: "none", stroke: color, strokeWidth: 5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

  const straight = (
    <g {...common}>
      <path d="M24 42 V10" />
      <path d="M13 20 L24 9 L35 20" />
    </g>
  );
  const turn = (
    <g {...common}>
      <path d="M16 42 V28 Q16 19 25 19 H38" />
      <path d="M30 10 L39 19 L30 28" />
    </g>
  );

  let body = straight;
  let transform = "";
  switch (code) {
    case M.RIGHT:
      body = turn;
      break;
    case M.LEFT:
      body = turn;
      transform = "translate(48 0) scale(-1 1)";
      break;
    case M.SLIGHT_RIGHT:
      transform = "rotate(40 24 26)";
      break;
    case M.SLIGHT_LEFT:
      transform = "rotate(-40 24 26)";
      break;
    case M.SHARP_RIGHT:
      transform = "rotate(125 24 26)";
      break;
    case M.SHARP_LEFT:
      transform = "rotate(-125 24 26)";
      break;
    case M.UTURN:
      body = (
        <g {...common}>
          <path d="M14 42 V20 Q14 8 25 8 Q36 8 36 20 V32" />
          <path d="M28 25 L36 33 L44 25" />
        </g>
      );
      break;
    case M.ROUNDABOUT:
      body = (
        <g {...common}>
          <circle cx="24" cy="30" r="9" />
          <path d="M24 44 V39" />
          <path d="M24 21 V6" />
          <path d="M16 13 L24 5 L32 13" />
        </g>
      );
      break;
    case M.ARRIVE:
      body = (
        <g {...common}>
          <path d="M24 42 C14 30 12 25 12 19 A12 12 0 0 1 36 19 C36 25 34 30 24 42 Z" />
          <circle cx="24" cy="19" r="4" />
        </g>
      );
      break;
    default:
      break;
  }

  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden>
      <g transform={transform}>{body}</g>
    </svg>
  );
}
