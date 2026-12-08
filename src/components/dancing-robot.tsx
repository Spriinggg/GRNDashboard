"use client";

// A little robot skeleton that dances while the data loads, so a slow moment feels playful rather than stuck.
// Pure SVG + CSS keyframes (no JS, no deps). Respects prefers-reduced-motion: it stands still for anyone who asks for less motion.
//
// `progress` (0 to 1) turns on "fill" mode: the robot is drawn in a vertical gradient that is red (--primary) from the feet up to
// the progress line and grey (--muted-foreground) above it, with a soft fade between — so he colours in from the bottom up as the
// work finishes. Leave `progress` undefined for a plain robot in the inherited text colour (the loading screen uses that).
export function DancingRobot({ size = 120, className, progress }: { size?: number; className?: string; progress?: number | null }) {
  const filling = progress != null;
  const ink = filling ? "url(#dr-ink)" : "currentColor";

  // Gradient stops for fill mode. Vertical, bottom (offset 0) → top (offset 1); red up to the progress line, grey above, fade between.
  const p = filling ? Math.max(0, Math.min(1, progress as number)) : 0;
  const FADE = 0.12;
  const a = Math.max(0, Math.min(1, p - FADE));
  const b = Math.max(0, Math.min(1, p + FADE));

  return (
    <svg
      viewBox="0 0 120 150"
      width={size}
      height={size * (150 / 120)}
      role="img"
      aria-label={filling ? `A little robot colouring in as the work reaches ${Math.round(p * 100)} percent` : "A little robot dancing while your data loads"}
      className={className}
    >
      <style>{`
        .dr-g { transform-box: fill-box; }
        /* The whole fellow bobs and sways in time. */
        .dr-body { transform-origin: 60px 75px; animation: dr-bob 1.1s ease-in-out infinite; }
        .dr-head { transform-origin: 60px 42px; animation: dr-head 1.1s ease-in-out infinite; }
        .dr-arm-l { transform-origin: 34px 70px; animation: dr-arm-l 1.1s ease-in-out infinite; }
        .dr-arm-r { transform-origin: 86px 70px; animation: dr-arm-r 1.1s ease-in-out infinite; }
        .dr-leg-l { transform-origin: 50px 110px; animation: dr-leg-l 1.1s ease-in-out infinite; }
        .dr-leg-r { transform-origin: 70px 110px; animation: dr-leg-r 1.1s ease-in-out infinite; }
        .dr-bulb { transform-origin: 60px 12px; animation: dr-bulb 1.1s ease-in-out infinite; }
        .dr-eye { animation: dr-blink 3s steps(1) infinite; }
        .dr-shadow { transform-origin: 60px 142px; animation: dr-shadow 1.1s ease-in-out infinite; }

        @keyframes dr-bob {
          0%, 100% { transform: translateY(0) rotate(-2deg); }
          50% { transform: translateY(-5px) rotate(2deg); }
        }
        @keyframes dr-head {
          0%, 100% { transform: rotate(5deg); }
          50% { transform: rotate(-5deg); }
        }
        @keyframes dr-arm-l {
          0%, 100% { transform: rotate(18deg); }
          50% { transform: rotate(-28deg); }
        }
        @keyframes dr-arm-r {
          0%, 100% { transform: rotate(-28deg); }
          50% { transform: rotate(18deg); }
        }
        @keyframes dr-leg-l {
          0%, 100% { transform: rotate(-9deg); }
          50% { transform: rotate(6deg); }
        }
        @keyframes dr-leg-r {
          0%, 100% { transform: rotate(6deg); }
          50% { transform: rotate(-9deg); }
        }
        @keyframes dr-bulb {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.3); opacity: 0.55; }
        }
        @keyframes dr-blink {
          0%, 92%, 100% { transform: scaleY(1); }
          96% { transform: scaleY(0.1); }
        }
        @keyframes dr-shadow {
          0%, 100% { transform: scaleX(1); opacity: 0.18; }
          50% { transform: scaleX(0.78); opacity: 0.1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .dr-body, .dr-head, .dr-arm-l, .dr-arm-r, .dr-leg-l, .dr-leg-r, .dr-bulb, .dr-eye, .dr-shadow {
            animation: none !important;
          }
        }
      `}</style>

      {filling ? (
        <defs>
          {/* Bottom (offset 0) → top (offset 1): red up to the progress line, grey above, soft fade between. */}
          <linearGradient id="dr-ink" x1="0" y1="150" x2="0" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--primary)" />
            <stop offset={a} stopColor="var(--primary)" />
            <stop offset={b} stopColor="var(--muted-foreground)" />
            <stop offset="1" stopColor="var(--muted-foreground)" />
          </linearGradient>
        </defs>
      ) : null}

      {/* Ground shadow */}
      <ellipse className="dr-shadow" cx="60" cy="142" rx="26" ry="5" fill={ink} opacity="0.18" />

      <g className="dr-body dr-g" fill="none" stroke={ink} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        {/* Legs */}
        <g className="dr-leg-l dr-g">
          <line x1="50" y1="110" x2="47" y2="132" />
          <line x1="47" y1="132" x2="40" y2="134" />
        </g>
        <g className="dr-leg-r dr-g">
          <line x1="70" y1="110" x2="73" y2="132" />
          <line x1="73" y1="132" x2="80" y2="134" />
        </g>

        {/* Arms (with little hand circles) */}
        <g className="dr-arm-l dr-g">
          <line x1="34" y1="70" x2="22" y2="86" />
          <circle cx="20" cy="88" r="3.5" fill={ink} stroke="none" />
        </g>
        <g className="dr-arm-r dr-g">
          <line x1="86" y1="70" x2="98" y2="86" />
          <circle cx="100" cy="88" r="3.5" fill={ink} stroke="none" />
        </g>

        {/* Ribcage torso */}
        <rect x="42" y="62" width="36" height="46" rx="9" />
        <line x1="48" y1="74" x2="72" y2="74" />
        <line x1="48" y1="84" x2="72" y2="84" />
        <line x1="48" y1="94" x2="72" y2="94" />
        {/* Spine dot (power core) */}
        <circle cx="60" cy="88" r="3" className="dr-core" fill={ink} stroke="none" />

        {/* Neck */}
        <line x1="60" y1="62" x2="60" y2="56" />

        {/* Head */}
        <g className="dr-head dr-g">
          <rect x="44" y="26" width="32" height="30" rx="8" />
          {/* Eyes */}
          <circle className="dr-eye dr-g" cx="53" cy="40" r="3.4" fill={ink} stroke="none" style={{ transformOrigin: "53px 40px" }} />
          <circle className="dr-eye dr-g" cx="67" cy="40" r="3.4" fill={ink} stroke="none" style={{ transformOrigin: "67px 40px" }} />
          {/* Grille mouth */}
          <line x1="52" y1="49" x2="68" y2="49" strokeWidth="2.4" />
          <line x1="56" y1="47" x2="56" y2="51" strokeWidth="2.4" />
          <line x1="60" y1="47" x2="60" y2="51" strokeWidth="2.4" />
          <line x1="64" y1="47" x2="64" y2="51" strokeWidth="2.4" />
          {/* Antenna */}
          <line x1="60" y1="26" x2="60" y2="16" />
          {/* Antenna bulb (pulses) */}
          <circle className="dr-bulb dr-g" cx="60" cy="12" r="4.5" fill={ink} stroke="none" />
        </g>
      </g>
    </svg>
  );
}
