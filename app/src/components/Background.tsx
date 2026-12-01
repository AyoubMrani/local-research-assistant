import { useSettings } from "../lib/store";

/** Animated mesh gradient behind the glass. Colors follow the accent; intensity follows the "vivid" slider. */
export function Background() {
  const vivid = useSettings((s) => s.vivid);
  const dur = 40 - vivid * 22; // more vivid = slightly faster drift
  return (
    <div className="mesh" aria-hidden>
      <div
        className="blob"
        style={{
          top: "-20%",
          left: "-10%",
          background: "radial-gradient(circle, var(--accent), transparent 65%)",
          animation: `drift-a ${dur}s ease-in-out infinite`,
        }}
      />
      <div
        className="blob"
        style={{
          bottom: "-25%",
          right: "-15%",
          background: "radial-gradient(circle, color-mix(in oklab, var(--accent) 40%, #40c8e0), transparent 65%)",
          animation: `drift-b ${dur * 1.3}s ease-in-out infinite`,
        }}
      />
      <div
        className="blob"
        style={{
          top: "30%",
          left: "35%",
          width: "40vmax",
          height: "40vmax",
          background: "radial-gradient(circle, color-mix(in oklab, var(--accent) 50%, #ff375f), transparent 65%)",
          animation: `drift-c ${dur * 1.6}s ease-in-out infinite`,
          opacity: "calc(var(--blob-opacity) * 0.7)",
        }}
      />
    </div>
  );
}
