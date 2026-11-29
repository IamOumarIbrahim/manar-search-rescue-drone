// Worker thread: runs YOLO11n (onnxruntime-node, CPU) so inference never blocks the bridge loop.
import { parentPort, workerData } from "node:worker_threads";
import ort from "onnxruntime-node";
import { decodeYolo, type Letterbox } from "./yoloPost.js";

interface Job {
  id: number;
  frame: Uint8Array;
  letterbox: Letterbox;
}

const { modelPath, threads } = workerData as { modelPath: string; threads: number };
const port = parentPort!;

try {
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ["cpu"],
    intraOpNumThreads: threads,
    graphOptimizationLevel: "all",
  });
  const inputName = session.inputNames[0]!;
  const outputName = session.outputNames[0]!;
  port.postMessage({ type: "ready" });

  port.on("message", async (job: Job | { type: "dispose" }) => {
    if ("type" in job) {
      // Release the native session before the thread ends; terminating mid-session aborts the process.
      await session.release();
      port.postMessage({ type: "disposed" });
      port.close();
      return;
    }
    const t0 = performance.now();
    try {
      const size = job.letterbox.size;
      const plane = size * size;
      const chw = new Float32Array(3 * plane);
      for (let i = 0; i < plane; i++) {
        chw[i] = job.frame[3 * i]! / 255;
        chw[plane + i] = job.frame[3 * i + 1]! / 255;
        chw[2 * plane + i] = job.frame[3 * i + 2]! / 255;
      }
      const result = await session.run({ [inputName]: new ort.Tensor("float32", chw, [1, 3, size, size]) });
      const out = result[outputName]!;
      const boxes = decodeYolo(out.data as Float32Array, out.dims, job.letterbox);
      port.postMessage({ type: "result", id: job.id, boxes, ms: performance.now() - t0 });
    } catch (err) {
      port.postMessage({ type: "error", id: job.id, error: err instanceof Error ? err.message : String(err) });
    }
  });
} catch (err) {
  port.postMessage({ type: "fatal", error: err instanceof Error ? err.message : String(err) });
}
