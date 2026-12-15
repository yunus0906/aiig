/**
 * 自定义 HTTP 适配器的示例配置（W07 §3.8）。
 * 后台"填入示例"按钮会直接写入这些 JSON，管理员在此基础上改路径即可。
 */

export const CUSTOM_HTTP_EXAMPLES: Array<{ name: string; description: string; config: unknown }> = [
  {
    name: '同步返回 base64',
    description: '一次 POST 直接返回图片的 base64，适合大多数中转服务。',
    config: {
      request: {
        path: '/images/generations',
        contentType: 'json',
        template: {
          model: '{{model}}',
          prompt: '{{prompt}}',
          size: '{{size}}',
          response_format: 'b64_json',
        },
        headers: {},
      },
      response: {
        imagePath: 'data[0].b64_json',
        errorPath: 'error.message',
        encoding: 'base64',
        mime: 'image/png',
      },
    },
  },
  {
    name: '异步任务轮询',
    description: '提交后返回 task_id，再按固定间隔查询状态，适合自建排队服务。',
    config: {
      request: {
        path: '/task/submit',
        contentType: 'json',
        template: {
          prompt: '{{prompt}}',
          model: '{{model}}',
          width: 1024,
          height: 1024,
        },
        headers: {},
      },
      response: {
        imagePath: 'data.url',
        errorPath: 'message',
        encoding: 'url',
        mime: 'image/png',
      },
      async: {
        taskIdPath: 'data.task_id',
        statusPath: 'data.status',
        imagePath: 'data.images[0].url',
        errorPath: 'data.error',
        pollPath: '/task/query',
        pollTemplate: { task_id: '{{taskId}}' },
        pendingValues: ['pending', 'processing', 'running'],
        successValues: ['succeeded', 'success', 'completed'],
        failedValues: ['failed', 'error', 'cancelled'],
        intervalMs: 2000,
      },
    },
  },
];