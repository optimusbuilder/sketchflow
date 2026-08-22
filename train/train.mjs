// Train the sketch shape recognizer on Quick, Draw! bitmaps and export a
// browser-ready model into public/model/.
//
// Prereqs: node train/download.mjs   (fetches category .npy files)
// Run:     node train/train.mjs

import { mkdirSync, writeFileSync } from "node:fs";
import * as tf from "@tensorflow/tfjs";
import { loadDataset, LABELS } from "./prepare.mjs";

const EPOCHS = 8;
const BATCH = 256;

console.log(`tf backend: ${tf.getBackend()}`);
const { trainX, trainY, valX, valY } = loadDataset();

const model = tf.sequential({
  layers: [
    tf.layers.dense({ inputShape: [784], units: 128, activation: "relu" }),
    tf.layers.dropout({ rate: 0.15 }),
    tf.layers.dense({ units: 64, activation: "relu" }),
    tf.layers.dense({ units: LABELS.length, activation: "softmax" }),
  ],
});

model.compile({ optimizer: tf.train.adam(1e-3), loss: "sparseCategoricalCrossentropy", metrics: ["accuracy"] });

const train = tf.tidy(() => ({
  x: tf.tensor2d(trainX),
  y: tf.tensor1d(trainY),
}));
const val = tf.tidy(() => ({
  x: tf.tensor2d(valX),
  y: tf.tensor1d(valY),
}));

await model.fit(train.x, train.y, {
  epochs: EPOCHS,
  batchSize: BATCH,
  validationData: [val.x, val.y],
  shuffle: true,
  callbacks: tf.callbacks.earlyStopping({ monitor: "val_acc", patience: 2, restoreBestWeight: true }),
});

const eval_ = await model.evaluate(val.x, val.y);
console.log(`final val loss=${eval_[0].dataSync()[0].toFixed(4)} acc=${eval_[1].dataSync()[0].toFixed(4)}`);

train.x.dispose();
train.y.dispose();
val.x.dispose();
val.y.dispose();

mkdirSync(new URL("../public/model/", import.meta.url), { recursive: true });

// Pure-JS tfjs has no file:// handler; write the standard browser format ourselves.
const modelDir = new URL("../public/model/", import.meta.url).pathname;
await model.save(
  tf.io.withSaveHandler(async (artifacts) => {
    writeFileSync(`${modelDir}weights.bin`, Buffer.from(artifacts.weightData));
    writeFileSync(
      `${modelDir}model.json`,
      JSON.stringify({
        modelTopology: artifacts.modelTopology,
        weightsManifest: [{ paths: ["weights.bin"], weightsSpec: artifacts.weightSpecs }],
      })
    );
    console.log(`wrote ${modelDir}model.json + weights.bin`);
    return { modelArtifactsInfo: { dateSaved: new Date(), modelTopologyType: "JSON" } };
  })
);
console.log("saved browser model to public/model/");
