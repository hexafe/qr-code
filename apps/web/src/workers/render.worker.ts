import { embedQrArt, type EmbedRequest, type EmbedResult, type MutableRgbaImage } from "@qrart/core";

export interface RenderWorkerRequest {
  id: number;
  image: MutableRgbaImage;
  request: EmbedRequest;
}

export interface RenderWorkerResponse {
  id: number;
  result?: EmbedResult;
  error?: string;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<RenderWorkerRequest>) => void) | null;
  postMessage(message: RenderWorkerResponse, transfer?: Transferable[]): void;
}

const workerGlobal = self as unknown as WorkerScope;

workerGlobal.onmessage = (event: MessageEvent<RenderWorkerRequest>) => {
  const { id, image, request } = event.data;

  try {
    const result = embedQrArt(image, request);
    const response: RenderWorkerResponse = { id, result };
    workerGlobal.postMessage(response, [result.image.data.buffer as ArrayBuffer]);
  } catch (error) {
    const response: RenderWorkerResponse = {
      id,
      error: error instanceof Error ? error.message : "Render failed."
    };
    workerGlobal.postMessage(response);
  }
};
