import type { AdapterType } from '@prisma/client';

/** Provider 抽象（W05 §3.1）。所有适配器只依赖本文件里的类型。 */

export type { AdapterType };

export type InputImage = {
  buffer: Buffer;
  mime: string;
  filename: string;
  width?: number;
  height?: number;
};

export type ProviderGenerateInput = {
  prompt: string;
  model: string;
  size?: string;
  inputImage?: InputImage;
  signal: AbortSignal;
  timeoutMs: number;
};

export type ProviderCapabilities = {
  textToImage: boolean;
  imageToImage: boolean;
  mask: boolean;
  sizes: string[];
  maxImagesPerRequest: number;
  supportsAsync: boolean;
  supportedModels: string[];
};

export type ProviderImage = {
  buffer: Buffer;
  mime: string;
};

export type ProviderGenerateResult =
  | { kind: 'inline'; images: ProviderImage[] }
  | { kind: 'pending'; providerTaskId: string; nextPollAt?: Date };

export type ProviderPollResult =
  | { kind: 'done'; images: ProviderImage[] }
  | { kind: 'pending'; nextPollAt?: Date }
  | { kind: 'failed'; code: import('./errors').ProviderErrorCode; message: string };

export type ProviderTestResult = {
  ok: boolean;
  httpStatus?: number;
  latencyMs: number;
  message?: string;
};

export type ResolvedProviderConfig = {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutSeconds: number;
  extraConfig: Record<string, unknown>;
};

export interface ProviderAdapter {
  readonly type: AdapterType;
  readonly capabilities: ProviderCapabilities;
  generate(input: ProviderGenerateInput): Promise<ProviderGenerateResult>;
  poll?(
    providerTaskId: string,
    options: { signal: AbortSignal; timeoutMs: number },
  ): Promise<ProviderPollResult>;
  testConnection(options: {
    signal: AbortSignal;
    timeoutMs: number;
  }): Promise<ProviderTestResult>;
}