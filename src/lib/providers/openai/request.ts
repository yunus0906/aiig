import { resolveEndpoint } from '../http';
import type { InputImage } from '../types';

import { supportsResponseFormat } from './capabilities';
import { toImageBlob } from './parse';

export type GenerationRequestInput = {
  baseUrl: string;
  apiKey: string;
  model: string;
  prompt: string;
  size?: string;
};

function authHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
}

export function buildGenerationsRequest(input: GenerationRequestInput): {
  url: string;
  init: RequestInit;
} {
  const body: Record<string, unknown> = {
    model: input.model,
    prompt: input.prompt,
    n: 1,
    size: input.size ?? '1024x1024',
  };

  if (supportsResponseFormat(input.model)) {
    body.response_format = 'b64_json';
  }

  return {
    url: resolveEndpoint(input.baseUrl, '/images/generations'),
    init: {
      method: 'POST',
      headers: { ...authHeaders(input.apiKey), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  };
}

export function buildEditsRequest(
  input: GenerationRequestInput & { inputImage: InputImage },
): { url: string; init: RequestInit } {
  const form = new FormData();
  form.set('model', input.model);
  form.set('prompt', input.prompt);
  form.set('n', '1');
  if (input.size) form.set('size', input.size);
  form.set('image', toImageBlob(input.inputImage), input.inputImage.filename);

  return {
    url: resolveEndpoint(input.baseUrl, '/images/edits'),
    init: {
      method: 'POST',
      headers: authHeaders(input.apiKey),
      body: form,
    },
  };
}

export function buildModelsRequest(baseUrl: string, apiKey: string): {
  url: string;
  init: RequestInit;
} {
  return {
    url: resolveEndpoint(baseUrl, '/models'),
    init: { method: 'GET', headers: authHeaders(apiKey) },
  };
}