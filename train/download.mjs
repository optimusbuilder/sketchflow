// Download Quick, Draw! numpy bitmaps for the categories sketchflow recognizes.
// Usage: node train/download.mjs
// Output: train/data/<category>.npy  (N rows x 784 uint8, 28x28 bitmaps)

import { mkdirSync, existsSync, createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const BASE = "https://storage.googleapis.com/quickdraw_dataset/full/numpy_bitmap";
const CATEGORIES = ["circle", "square", "triangle", "diamond", "star", "cloud", "lightning"];
const dataDir = new URL("./data/", import.meta.url);

mkdirSync(dataDir, { recursive: true });

for (const category of CATEGORIES) {
  const target = new URL(`${category}.npy`, dataDir);
  if (existsSync(target)) {
    console.log(`skip ${category} (already downloaded)`);
    continue;
  }
  const url = `${BASE}/${category}.npy`;
  console.log(`downloading ${url} ...`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`failed to download ${url}: ${response.status}`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(fileURLToPath(target)));
  console.log(`saved ${category}.npy`);
}

console.log("done");
