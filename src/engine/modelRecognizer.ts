// Optional ML recognizer trained on Quick, Draw! (see train/).
// Lazy-loads the model on first use so the app works fully without it.

import type { ShapeKind } from "./types";

const LABEL_TO_KIND: Record<string, ShapeKind> = {
  ellipse: "ellipse",
  rect: "rect",
  triangle: "triangle",
  diamond: "diamond",
  star: "star",
  cloud: "cloud",
  bolt: "bolt",
};

export interface ModelPrediction {
  kind: ShapeKind;
  confidence: number;
}

let modelPromise: Promise<{ predict: (pixels: Float32Array) => { label: string; confidence: number } | null }> | null = null;

async function load() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tf: any = await import("@tensorflow/tfjs");
  const model = await tf.loadLayersModel(new URL("/model/model.json", window.location.origin).href);
  return {
    predict(pixels: Float32Array) {
      const input = tf.tensor3d(Array.from(pixels), [1, 28, 28, 1]);
      const out = model.predict(input);
      const probs = Array.from(out.dataSync()) as number[];
      input.dispose();
      out.dispose();
      let best = 0;
      for (let i = 1; i < probs.length; i++) if (probs[i] > probs[best]) best = i;
      const labels = Object.keys(LABEL_TO_KIND);
      if (best >= labels.length) return null;
      return { label: labels[best], confidence: probs[best] };
    },
  };
}

function getModel() {
  modelPromise ??= load().catch((error) => {
    console.warn("shape model unavailable, heuristics only", error);
    modelPromise = null;
    throw error;
  });
  return modelPromise;
}

/** Render stroke points into the same 28x28 normalized bitmap space as training. */
function rasterize(points: [number, number][]): Float32Array {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const size = 280; // supersample then downscale
  const pad = size * 0.08;
  const scale = (size - pad * 2) / Math.max(maxX - minX, maxY - minY, 1);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = size / 22;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    const px = pad + (x - minX) * scale + ((size - pad * 2) - (maxX - minX) * scale) / 2;
    const py = pad + (y - minY) * scale + ((size - pad * 2) - (maxY - minY) * scale) / 2;
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  // downscale to 28x28 luminance
  const small = document.createElement("canvas");
  small.width = 28;
  small.height = 28;
  small.getContext("2d")!.drawImage(canvas, 0, 0, 28, 28);
  const data = small.getContext("2d")!.getImageData(0, 0, 28, 28).data;
  const pixels = new Float32Array(784);
  for (let i = 0; i < 784; i++) pixels[i] = data[i * 4] / 255;
  return pixels;
}

/** Returns a prediction only when the model is confident enough to propose. */
export async function recognizeWithModel(points: [number, number][]): Promise<ModelPrediction | null> {
  try {
    const model = await getModel();
    const result = model.predict(rasterize(points));
    if (!result || result.confidence < 0.75) return null;
    const kind = LABEL_TO_KIND[result.label];
    if (!kind) return null;
    return { kind, confidence: result.confidence };
  } catch {
    return null; // heuristics remain the fallback
  }
}
