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
        method: 'POST',
        path: '/images/generations',
        bodyType: 'json',
        body: {
          model: '{{model}}',
          prompt: '{{prompt}}',
          size: '{{size}}',
          response_format: 'b64_json',
        },
        headers: { Authorization: 'Bearer {{token}}' },
      },
      response: {
        imagePath: 'data[0].b64_json',
        imageType: 'base64',
        mime: 'image/png',
        errorPath: 'error.message',
      },
    },
  },
  {
    name: '异步任务轮询',
    description: '提交后返回 task_id，再按固定间隔查询状态，适合自建排队服务。',
    config: {
      request: {
        method: 'POST',
        path: '/task/submit',
        bodyType: 'json',
        body: {
          prompt: '{{prompt}}',
          model: '{{model}}',
          width: 1024,
          height: 1024,
        },
        headers: { Authorization: 'Bearer {{token}}' },
      },
      response: {
        mime: 'image/png',
        errorPath: 'message',
      },
      async: {
        enabled: true,
        taskIdPath: 'data.task_id',
        statusPath: 'data.status',
        resultImagePath: 'data.images[0].url',
        resultType: 'url',
        errorMessagePath: 'data.error',
        statusRequest: {
          method: 'GET',
          path: '/task/{{providerTaskId}}',
          headers: { Authorization: 'Bearer {{token}}' },
        },
        pendingValues: ['pending', 'processing', 'running'],
        successValues: ['succeeded', 'success', 'completed'],
        failureValues: ['failed', 'error', 'cancelled'],
        intervalMs: 2000,
      },
    },
  },
];