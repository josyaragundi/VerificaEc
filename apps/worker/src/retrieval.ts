import { createRetrieval } from "@verifica-ec/retrieval";

export function createWorkerRetrieval(
  url: string,
  key: string,
  ai?: ReviewEnv["AI"],
  signal?: AbortSignal,
) {
  return createRetrieval(
    url,
    key,
    signal,
    ai
      ? (question) => ai.run("@cf/baai/bge-m3", { text: [question] })
      : undefined,
  );
}
