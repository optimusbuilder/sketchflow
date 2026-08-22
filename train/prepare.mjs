// Parse Quick, Draw! .npy files into balanced shuffled datasets.
// Used by train.mjs. See download.mjs for fetching the raw files.

import { openSync, readSync, closeSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const LABELS = ["ellipse", "rect", "triangle", "diamond", "star", "cloud", "bolt"];
const CATEGORIES = ["circle", "square", "triangle", "diamond", "star", "cloud", "lightning"];
export const PER_CLASS = 12000;
export const VAL_FRACTION = 0.05;
const DIM = 784; // 28x28 bitmaps

// npy layout: \x93NUMPY | version(2) | headerLen u16 LE | dict | uint8 data
function loadNpy(category) {
  const path = fileURLToPath(new URL(`./data/${category}.npy`, import.meta.url));
  const fd = openSync(path, "r");
  const probe = Buffer.alloc(128);
  readSync(fd, probe, 0, 128, 0);
  if (probe.toString("latin1", 0, 6) !== "\x93NUMPY") throw new Error(`bad magic: ${path}`);
  const headerLen = probe.readUInt16LE(8);
  const dict = probe.toString("latin1", 10, 10 + headerLen);
  const n = Number(/'shape':\s*\((\d+)/.exec(dict)?.[1] ?? 0);
  const take = Math.min(PER_CLASS, n);
  const pixels = Buffer.alloc(take * DIM);
  readSync(fd, pixels, 0, pixels.length, 10 + headerLen);
  closeSync(fd);
  return { category, count: n, used: take, pixels };
}

export function loadDataset() {
  const xs = [];
  const ys = [];
  CATEGORIES.forEach((category, label) => {
    const { count, used, pixels } = loadNpy(category);
    console.log(`${category}: ${count.toLocaleString()} rows -> using ${used} as "${LABELS[label]}"`);
    for (let i = 0; i < used; i++) {
      const row = pixels.subarray(i * DIM, (i + 1) * DIM);
      xs.push(Array.from(row, (v) => v / 255));
      ys.push(label);
    }
  });

  // Fisher-Yates shuffle
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
    [ys[i], ys[j]] = [ys[j], ys[i]];
  }

  const valCount = Math.floor(xs.length * VAL_FRACTION);
  return {
    labels: LABELS,
    valX: xs.slice(0, valCount),
    valY: ys.slice(0, valCount),
    trainX: xs.slice(valCount),
    trainY: ys.slice(valCount),
  };
}
