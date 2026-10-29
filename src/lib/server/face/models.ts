import "server-only";

import path from "node:path";
import { InferenceSession } from "onnxruntime-node";

// The two ONNX models, loaded once per server instance. They ship in the repo under models/face/
// (sources, licenses and checksums in its README) and reach the Vercel bundle through
// outputFileTracingIncludes in next.config.ts. Loading takes about a second, so the first face check
// on a cold instance is slower than the rest.

export const MODEL_DIR = path.join(process.cwd(), "models", "face");
export const DETECTOR_FILE = "face_detection_yunet_2023mar.onnx";
export const RECOGNIZER_FILE = "face_recognition_sface_2021dec_int8.onnx";

export type FaceModels = { detector: InferenceSession; recognizer: InferenceSession };

let loading: Promise<FaceModels> | null = null;

export function loadFaceModels(): Promise<FaceModels> {
  if (!loading) {
    // logSeverityLevel 3: errors only. SFace's export makes onnxruntime warn once per weight.
    const options = { logSeverityLevel: 3 } as const;
    loading = Promise.all([
      InferenceSession.create(path.join(MODEL_DIR, DETECTOR_FILE), options),
      InferenceSession.create(path.join(MODEL_DIR, RECOGNIZER_FILE), options),
    ]).then(
      ([detector, recognizer]) => ({ detector, recognizer }),
      (err: unknown) => {
        // Let the next request try again instead of caching the failure.
        loading = null;
        throw err;
      },
    );
  }
  return loading;
}
