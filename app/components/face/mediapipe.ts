// Browser-only loaders for MediaPipe. Everything runs on the visitor's
// device — the photo never leaves the browser and there's no per-use cost.
// Only the library's runtime and model files are downloaded (once, cached).
import type {
  FaceLandmarker,
  ImageSegmenter,
} from "@mediapipe/tasks-vision";

// Keep in step with the installed @mediapipe/tasks-vision version.
const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const SEGMENTER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";

let faceLandmarker: Promise<FaceLandmarker> | null = null;
let hairSegmenter: Promise<ImageSegmenter> | null = null;

export function getFaceLandmarker(): Promise<FaceLandmarker> {
  faceLandmarker ??= (async () => {
    const vision = await import("@mediapipe/tasks-vision");
    const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
    return vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: FACE_MODEL_URL },
      runningMode: "IMAGE",
      numFaces: 1,
    });
  })().catch((error) => {
    faceLandmarker = null; // allow a retry after a network failure
    throw error;
  });
  return faceLandmarker;
}

export function getHairSegmenter(): Promise<ImageSegmenter> {
  hairSegmenter ??= (async () => {
    const vision = await import("@mediapipe/tasks-vision");
    const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
    return vision.ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: SEGMENTER_MODEL_URL },
      runningMode: "IMAGE",
      outputCategoryMask: true,
      outputConfidenceMasks: false,
    });
  })().catch((error) => {
    hairSegmenter = null;
    throw error;
  });
  return hairSegmenter;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("사진을 불러오지 못했습니다."));
    image.src = src;
  });
}

// Downscales a picked file so analysis stays fast and the data URL small.
export async function fileToDataUrl(
  file: File,
  maxSide = 1024,
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
