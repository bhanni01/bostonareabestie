// Line drawing of the Leonard P. Zakim Bunker Hill Bridge: two inverted-Y
// towers with obelisk tips and fanned stay cables. Pure geometry, no JS.

const DECK_Y = 128;
const TOWERS = [190, 410] as const;
const SPAN_LEFT = 20;
const SPAN_RIGHT = 580;
const MID = (TOWERS[0] + TOWERS[1]) / 2;

// Anchor heights on the spire (top to bottom) and matching deck stations.
const ANCHORS = [30, 37, 44, 51, 58, 65];

function cables(towerX: number, outerX: number, innerX: number) {
  const lines: Array<[number, number, number, number]> = [];
  ANCHORS.forEach((y, i) => {
    const t = i / ANCHORS.length;
    const outer = outerX + (towerX - outerX) * t * 0.85;
    const inner = innerX + (towerX - innerX) * t * 0.85;
    lines.push([towerX, y, outer, DECK_Y]);
    lines.push([towerX, y, inner, DECK_Y]);
  });
  return lines;
}

export function ZakimBridge({ className = "" }: { className?: string }) {
  const stays = [
    ...cables(TOWERS[0], SPAN_LEFT + 18, MID - 6),
    ...cables(TOWERS[1], SPAN_RIGHT - 18, MID + 6),
  ];

  return (
    <svg
      viewBox="0 0 600 170"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      // Scale to fit the box, anchored to the bottom, so a short box shrinks the bridge
      // instead of cropping it.
      preserveAspectRatio="xMidYMax meet"
      className={`block ${className}`}
    >
      {/* stay cables (thin, drawn first so towers sit on top) */}
      <g strokeWidth={0.9} opacity={0.75}>
        {stays.map(([x1, y1, x2, y2], i) => (
          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
        ))}
      </g>

      {/* towers: obelisk tip, spire, inverted-Y legs down to the water */}
      <g strokeWidth={2}>
        {TOWERS.map((x) => (
          <g key={x}>
            <path d={`M${x} 8 L${x - 3} 18 L${x - 3} 72 M${x} 8 L${x + 3} 18 L${x + 3} 72`} />
            <path d={`M${x - 3} 72 L${x - 18} 150 M${x + 3} 72 L${x + 18} 150`} />
            <path d={`M${x - 9} 112 L${x + 9} 112`} strokeWidth={1.4} />
          </g>
        ))}
      </g>

      {/* deck */}
      <g strokeWidth={2}>
        <path d={`M${SPAN_LEFT} ${DECK_Y} L${SPAN_RIGHT} ${DECK_Y}`} />
        <path d={`M${SPAN_LEFT} ${DECK_Y + 6} L${SPAN_RIGHT} ${DECK_Y + 6}`} strokeWidth={1.2} />
        <path d={`M${SPAN_LEFT + 4} ${DECK_Y + 6} L${SPAN_LEFT + 4} 150 M${SPAN_RIGHT - 4} ${DECK_Y + 6} L${SPAN_RIGHT - 4} 150`} strokeWidth={1.4} />
      </g>

      {/* water */}
      <g strokeWidth={1.2} opacity={0.55}>
        <path d="M40 156 q12 -4 24 0 t24 0 t24 0" />
        <path d="M250 160 q12 -4 24 0 t24 0 t24 0 t24 0" />
        <path d="M470 156 q12 -4 24 0 t24 0 t24 0" />
        <path d="M130 165 q10 -3 20 0 t20 0" />
        <path d="M400 166 q10 -3 20 0 t20 0" />
      </g>
    </svg>
  );
}
