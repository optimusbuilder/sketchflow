import { useState } from "react";
import "../App.css";

export default function Landing({ onStart }: { onStart: () => void }) {
  const [leaving, setLeaving] = useState(false);

  return (
    <div className={`landing${leaving ? " leaving" : ""}`}>
      <section className="hero-wrap">
        <div className="hero">
          <span className="hero-badge">hand-drawn diagramming, in your browser</span>
          <h1>
            sketch ideas into <em>flow</em>
          </h1>
          <p>
            Draw rough boxes and circles — sketchflow snaps them into clean shapes, wires them
            with bending arrows, and keeps everything on your device.
          </p>
          <button
            className="cta"
            onClick={() => {
              setLeaving(true);
              setTimeout(onStart, 350);
            }}
          >
            Start sketching →
          </button>
        </div>

        <svg className="demo" viewBox="0 0 800 320">
          {/* flow: rect -> diamond -> ellipse */}
          <rect className="draw shape-rect" x="50" y="140" width="150" height="90" rx="4" pathLength={1} />
          <path className="draw shape-diamond" d="M380,120 L460,185 L380,250 L300,185 Z" pathLength={1} />
          <ellipse className="draw shape-ellipse" cx="640" cy="185" rx="105" ry="70" pathLength={1} />
          {/* connectors */}
          <polyline className="draw conn conn-1" points="202,185 298,185" fill="none" pathLength={1} />
          <polyline className="draw conn conn-2" points="462,185 533,185" fill="none" pathLength={1} />
          {/* labels */}
          <text className="label label-1" x="125" y="188">idea</text>
          <text className="label label-2" x="380" y="192">hmm?</text>
          <text className="label label-3" x="640" y="192">done</text>
          {/* scribble hint */}
          <path
            className="scribble"
            d="M300,300 q25,-20 50,0 q25,20 50,0 q25,-20 50,0 q25,20 50,0 q25,-20 50,0"
            fill="none"
            pathLength={1}
          />
          {/* cursor dots tracing strokes */}
          <circle className="dot dot-rect" r="6" />
          <circle className="dot dot-diamond" r="6" />
          <circle className="dot dot-ellipse" r="6" />
          <circle className="dot dot-scribble" r="6" />
        </svg>
      </section>

      <footer>free · local-first · no account</footer>
    </div>
  );
}
