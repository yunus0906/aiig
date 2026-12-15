import { z } from 'zod';

/**
 * 自定义 HTTP 适配器配置 Schema（W07 §3.2）。
 * 同时兼容 W07 文档格式（body/bodyType、statusRequest、resultImagePath 等）
 * 与早期简化格式（template/contentType、pollPath/pollTemplate）。
 */

const headersSchema = z.record(z.string(), z.string()).default({});
const bodySchema = z.record(z.string(), z.unknown());

export const customHttpConfigSchema = z
  .object({
    test: z
      .object({
        method: z.enum(['GET', 'POST']).default('GET'),
        path: z.string().min(1, '缺少 test.path').max(200),
        headers: headersSchema.optional(),
        bodyType: z.enum(['json', 'form', 'multipart']).optional(),
        body: bodySchema.optional(),
      })
      .optional(),
    request: z.object({
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH']).default('POST'),
      path: z.string().min(1, '缺少 request.path').max(200),
      // 文档格式
      bodyType: z.enum(['json', 'form', 'multipart']).optional(),
      body: bodySchema.optional(),
      // 兼容早期格式
      contentType: z.enum(['json', 'form', 'multipart']).optional(),
      template: bodySchema.optional(),
      headers: headersSchema,
    }),
    response: z.object({
      imagePath: z.string().min(1).max(200).optional(),
      imageType: z.enum(['base64', 'url']).optional(),
      encoding: z.enum(['base64', 'url']).optional(),
      mime: z.string().max(64).default('image/png'),
      mimeTypePath: z.string().max(200).optional(),
      errorPath: z.string().max(200).optional(),
    }),
    async: z
      .object({
        enabled: z.boolean().default(true),
        taskIdPath: z.string().min(1).max(200),
        statusPath: z.string().min(1).max(200),
        imagePath: z.string().min(1).max(200).optional(),
        resultImagePath: z.string().min(1).max(200).optional(),
        resultType: z.enum(['base64', 'url']).optional(),
        pollPath: z.string().min(1).max(200).optional(),
        pollTemplate: bodySchema.optional(),
        statusRequest: z
          .object({
            method: z.enum(['GET', 'POST', 'PUT', 'PATCH']).default('GET'),
            path: z.string().min(1).max(200),
            headers: headersSchema.optional(),
            bodyType: z.enum(['json', 'form', 'multipart']).optional(),
            body: bodySchema.optional(),
          })
          .optional(),
        errorPath: z.string().max(200).optional(),
        errorMessagePath: z.string().max(200).optional(),
        pendingValues: z.array(z.string()).default(['pending', 'processing', 'running', 'queued']),
        successValues: z
          .array(z.string())
          .default(['succeeded', 'success', 'completed', 'done', 'finished']),
        failedValues: z.array(z.string()).default(['failed', 'error', 'cancelled', 'canceled']),
        failureValues: z.array(z.string()).optional(),
        intervalMs: z.number().int().min(500).max(60_000).default(2000),
      })
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (JSON.stringify(value).length > 64 * 1024) {
      ctx.addIssue({ code: 'custom', message: '高级配置不能超过 64KB' });
    }

    const unsafePath = (path: string | undefined): boolean =>
      Boolean(path && (path.includes('://') || path.includes('..') || path.includes('\\')));

    const paths = [
      ['request', 'path', value.request.path],
      ['test', 'path', value.test?.path],
      ['async', 'pollPath', value.async?.pollPath],
      ['async', 'statusRequest', value.async?.statusRequest?.path],
    ] as const;
    for (const [parent, field, path] of paths) {
      if (unsafePath(path)) {
        ctx.addIssue({
          code: 'custom',
          path: [parent, field],
          message: '路径不能包含协议、反斜杠或 ..',
        });
      }
    }

    const FORBIDDEN_HEADERS = new Set(['host', 'content-length', 'connection']);
    const headerGroups = [
      ['request', 'headers', value.request.headers],
      ['test', 'headers', value.test?.headers],
      ['async', 'statusRequest', value.async?.statusRequest?.headers],
    ] as const;
    for (const [parent, field, headers] of headerGroups) {
      for (const name of Object.keys(headers ?? {})) {
        if (FORBIDDEN_HEADERS.has(name.toLowerCase())) {
          ctx.addIssue({
            code: 'custom',
            path: [parent, field, name],
            message: '不允许覆盖 Host / Content-Length / Connection',
          });
        }
      }
    }

    const isAsync = Boolean(value.async && value.async.enabled !== false);

    if (!isAsync && !value.response.imagePath) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'imagePath'],
        message: '同步模式必须配置 response.imagePath',
      });
    }

    if (!value.async || !isAsync) return;

    if (!value.async.pollPath && !value.async.statusRequest) {
      ctx.addIssue({
        code: 'custom',
        path: ['async', 'pollPath'],
        message: '异步模式必须配置 pollPath 或 statusRequest',
      });
    }

    if (!value.async.imagePath && !value.async.resultImagePath) {
      ctx.addIssue({
        code: 'custom',
        path: ['async', 'resultImagePath'],
        message: '异步模式必须配置 resultImagePath 或 imagePath',
      });
    }
  });

export type CustomHttpConfig = z.infer<typeof customHttpConfigSchema>;

/** 模板中可用的占位符。`taskId` 仅用于轮询模板。 */
export const TEMPLATE_VARIABLES = [
  'token',
  'prompt',
  'model',
  'size',
  'imageBase64',
  'imageMime',
  'imageFile',
  'taskId',
  'providerTaskId',
] as const;

export type TemplateVariables = Record<(typeof TEMPLATE_VARIABLES)[number], string>;
