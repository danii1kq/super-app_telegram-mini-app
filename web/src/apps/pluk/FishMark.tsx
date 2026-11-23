import { FISH_PALETTES, type FishKind } from './AquariumWater';

/**
 * A fish, drawn small.
 *
 * The collection used to print a bracket character where a fish should be,
 * which read as a typo rather than as an icon. This is the same fish the tank
 * draws - a fan tail, a body, a stripe or two, an eye - at icon size, in the
 * species' own colour, so the list and the tank agree about what a fish is.
 */
export function FishMark({ kind, size = 26 }: { kind: FishKind; size?: number }) {
  const p = FISH_PALETTES[kind];
  // The tail is a fan whose spread comes from the species, so a wide-tailed
  // fish looks wide in the list too.
  const spread = 2.6 + p.tail * .22;
  const bars = Math.min(4, p.bars);

  return (
    <svg
      className="pluk-fish-mark"
      viewBox="0 0 26 16"
      width={size}
      height={Math.round(size * 16 / 26)}
      aria-hidden="true"
      focusable="false"
    >
      {/* The tail, behind the body. */}
      <path
        d={`M3 8 L${3 + p.tail * .42} ${8 - spread} L${3 + p.tail * .42} ${8 + spread} Z`}
        fill={p.body}
        opacity=".55"
      />
      {/* The body. */}
      <ellipse cx="15.4" cy="8" rx="8.2" ry="5.1" fill={p.body} opacity=".92" />
      {/* A darker belly, so the body has a shape and not just a fill. */}
      <path d="M8 10.4 q7.4 3.4 14.6 -1.1" stroke="#0d1a18" strokeWidth="1.1" fill="none" opacity=".18" strokeLinecap="round" />
      {/* The bars the species carries. */}
      {Array.from({ length: bars }, (_, i) => (
        <path
          key={i}
          d={`M${10.4 + i * 2.5} ${8 - 2.5 + i * .2} q1.5 2.5 0 5`}
          stroke="#0d1a18"
          strokeWidth=".85"
          fill="none"
          opacity=".28"
          strokeLinecap="round"
        />
      ))}
      {/* The eye: a pale ring with a dark pupil, which is what makes it read
          as an animal rather than as a leaf. */}
      <circle cx="20.2" cy="6.3" r="1.7" fill={p.eye} />
      <circle cx="20.6" cy="6.3" r=".85" fill="#0d1a18" />
    </svg>
  );
}
