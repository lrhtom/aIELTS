import * as ort from 'onnxruntime-web/wasm';
import { comparePhones, decodePhones, referencePhones } from './phones';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = {
  wasm: new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href,
};

async function load(name: string) {
  const response = await fetch('/api/v1/speech/' + name);
  if (!response.ok) throw new Error('Speech asset unavailable');
  return response;
}

async function evaluate(samples: Float32Array, transcript: string) {
  const reference = referencePhones(transcript, await (await load('cmudict.dict')).text());
  const model = await (await load('hubert.onnx')).arrayBuffer();
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  const spoken: number[] = [];
  // Limit attention memory on long turns. Avoid a tiny final window.
  const windowSize = 8 * 16000;
  for (let i = 0; i < samples.length; i += windowSize) {
    const end = i + windowSize;
    const chunk = samples.slice(i, end);
    if (chunk.length < 1600) break;
    const mean = chunk.reduce((sum, x) => sum + x, 0) / chunk.length;
    const rms = Math.sqrt(chunk.reduce((sum, x) => sum + (x - mean) ** 2, 0) / chunk.length);
    if (rms < 0.0005) continue;
    for (let j = 0; j < chunk.length; j++) chunk[j] = (chunk[j]! - mean) / rms;
    const input = new ort.Tensor('float32', chunk, [1, chunk.length]);
    const result = await session.run({ input_values: input });
    const logits = result.logits!;
    spoken.push(...decodePhones(logits.data as Float32Array, logits.dims[2]!));
    logits.dispose();
    input.dispose();
  }
  return comparePhones(reference, spoken, samples);
}

self.onmessage = async ({ data }: MessageEvent<{samples: Float32Array; transcript: string}>) => {
  try {
    self.postMessage(await evaluate(data.samples, data.transcript));
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Inference failed' });
  }
};
