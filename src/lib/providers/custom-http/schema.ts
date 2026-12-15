import { z } from 'zod';

/**
 * 自定义 HTTP 适配器配置 Schema（W07 §3.2）。
 * 全部存在 provider_configs.extra_config(JSONB)，保存前必须过这里校验。
 */

export const customHttpConfigSchema = z.object({
  request: z.object({
    path: z.string().min(1, '缺少 request.path').max(200),
    contentType: z.enum(['json', 'form', 'multipart']).default('json'),
    template: z.record(z.string(), z.unknown()).default({}),
    headers: z.record(z.string(), z.string()).default({}),
  }),
  response: z.object({
    imagePath: z.string().min(1, '缺少 response.imagePath').max(200),
    errorPath: z.string().max(200).optional(),
    encoding: z.enum(['base64', 'url']).default('base64'),
    mime: z.string().max(64).default('image/png'),
  }),
  async: z
    .object({
      taskIdPath: z.string().min(1).max(200),
      statusPath: z.string().min(1).max(200),
      imagePath: z.string().min(1).max(200),
      errorPath: z.string().max(200).optional(),
      pollPath: z.string().min(1).max(200),
      pollTemplate: z.record(z.string(), z.unknown()).default({}),
      pendingValues: z.array(z.string()).default(['pending', 'processing', 'running', 'queued']),
      successValues: z
        .array(z.string())
        .default(['succeeded', 'success', 'completed', 'done', 'finished']),
      failedValues: z.array(z.string()).default(['failed', 'error', 'cancelled', 'canceled']),
      intervalMs: z.number().int().min(500).max(60_000).default(2000),
    })
    .optional(),
});

export type CustomHttpConfig = z.infer<typeof customHttpConfigSchema>;

/** 模板中可用的占位符。`taskId` 仅用于轮询模板。 */
export const TEMPLATE_VARIABLES = [
  'prompt',
  'model',
  'size',
  'imageBase64',
  'imageMime',
  'taskId',
] as const;

export type TemplateVariables = Record<(typeof TEMPLATE_VARIABLES)[number], string>;