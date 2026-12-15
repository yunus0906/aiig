import { z } from 'zod';

/**
 * 统一错误码（00-conventions §5.3）。
 * 对外只暴露 code + 固定文案；上游报文、堆栈、连接串一律不进响应体。
 */
export const ERROR_DEFINITIONS = {
  VALIDATION_ERROR: { status: 400, message: '请求参数有误' },
  UNAUTHORIZED: { status: 401, message: '请先登录' },
  LOGIN_FAILED: { status: 401, message: '用户名或密码错误' },
  LOGIN_RATE_LIMITED: { status: 429, message: '登录尝试过于频繁，请稍后再试' },
  FORBIDDEN: { status: 403, message: '没有权限执行此操作' },
  CSRF_FAILED: { status: 403, message: '请求来源校验失败，请刷新页面重试' },
  VISITOR_REQUIRED: { status: 400, message: '会话标识缺失，请刷新页面重试' },
  UPLOAD_NOT_FOUND: { status: 404, message: '图片不存在或已过期' },
  UPLOAD_INVALID_TYPE: { status: 415, message: '只支持 JPG、PNG、WebP 图片' },
  UPLOAD_TOO_LARGE: { status: 413, message: '图片体积超出限制' },
  UPLOAD_INVALID_IMAGE: { status: 400, message: '图片已损坏或无法解析' },
  UPLOAD_IMAGE_TOO_LARGE: { status: 400, message: '图片分辨率超出限制' },
  UPLOAD_RATE_LIMITED: { status: 429, message: '上传过于频繁，请稍后再试' },
  STYLE_NOT_FOUND: { status: 404, message: '风格不存在或已下架' },
  STYLE_DISABLED: { status: 400, message: '风格已下架' },
  IMAGE_REQUIRED_FOR_STYLE: { status: 400, message: '请上传参考图片' },
  PROMPT_REQUIRED: { status: 400, message: '请输入图片描述' },
  PROMPT_TOO_LONG: { status: 400, message: '描述超出长度限制' },
  CONTENT_BLOCKED: { status: 400, message: '内容不符合生成规范，请调整描述' },
  FILE_NOT_FOUND: { status: 404, message: '图片不存在或已过期' },
  FILE_FORBIDDEN: { status: 403, message: '不能使用他人的图片' },
  UNSUPPORTED_CAPABILITY: { status: 400, message: '当前模型不支持该生成方式' },
  SIZE_UNSUPPORTED: { status: 400, message: '当前模型不支持该尺寸' },
  PROVIDER_NOT_CONFIGURED: { status: 503, message: '生图服务尚未配置' },
  PROVIDER_DISABLED: { status: 503, message: '生图服务已停用' },
  RATE_LIMITED: { status: 429, message: '操作太频繁，请稍后再试' },
  CONFLICT: { status: 409, message: '当前状态不允许该操作' },
  STYLE_HAS_TASKS: { status: 409, message: '该风格已有生成记录，无法删除' },
  STYLE_NAME_EXISTS: { status: 409, message: '风格名称已存在' },
  PROMPT_INVALID: { status: 400, message: '描述内容不符合要求' },
  STYLE_PROMPT_REQUIRED: { status: 400, message: '请选择风格或填写描述' },
  INPUT_IMAGE_REQUIRED: { status: 400, message: '请上传一张图片' },
  IMAGE_TOO_LARGE_FOR_EDIT: { status: 400, message: '图生图请使用不超过 4MB 的图片' },
  NO_DEFAULT_PROVIDER: { status: 503, message: 'AI 服务暂未配置' },
  PROVIDER_AUTH_FAILED: { status: 502, message: 'AI 服务鉴权失败' },
  PROVIDER_RATE_LIMITED: { status: 502, message: 'AI 服务限流' },
  PROVIDER_BAD_REQUEST: { status: 502, message: 'AI 服务不支持当前请求' },
  PROVIDER_TIMEOUT: { status: 504, message: 'AI 服务响应超时' },
  PROVIDER_UNAVAILABLE: { status: 502, message: 'AI 服务暂时不可用' },
  PROVIDER_BAD_RESPONSE: { status: 502, message: 'AI 服务返回了无法识别的内容' },
  GENERATION_RATE_LIMITED: { status: 429, message: '生成过于频繁，请稍后再试' },
  DAILY_QUOTA_EXCEEDED: { status: 429, message: '今日生成次数已用完' },
  TASK_NOT_FOUND: { status: 404, message: '任务不存在' },
  TASK_NOT_COMPLETED: { status: 409, message: '任务尚未完成' },
  TASK_HAS_DEPENDENCIES: { status: 409, message: '该记录仍被引用，无法删除' },
  GENERATION_FAILED: { status: 502, message: '生成失败，请重试' },
  PROVIDER_NOT_FOUND: { status: 404, message: 'AI 配置不存在' },
  PROVIDER_LAST_DEFAULT: { status: 409, message: '至少保留一个默认配置' },
  PROVIDER_IN_USE: { status: 409, message: '该配置仍被任务引用，无法删除' },
  PROVIDER_TEST_FAILED: { status: 502, message: '连接测试失败' },
  PROVIDER_TEST_RATE_LIMITED: { status: 429, message: '测试过于频繁，请稍后再试' },
  SETTINGS_INVALID: { status: 400, message: '设置项校验失败' },
  STORAGE_UNAVAILABLE: { status: 503, message: '存储服务暂时不可用' },
  INTERNAL_ERROR: { status: 500, message: '服务器开小差了，请稍后再试' },
} as const;

export type ErrorCode = keyof typeof ERROR_DEFINITIONS;

export type AppErrorOptions = {
  /** 覆盖默认文案（仍不得包含上游报文或堆栈） */
  message?: string;
  /** 字段级错误，键为表单字段名 */
  fields?: Record<string, string>;
  /** 结构化附加信息，写入日志，不返回前端 */
  details?: Record<string, unknown>;
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, options: AppErrorOptions = {}) {
    const definition = ERROR_DEFINITIONS[code];
    super(options.message ?? definition.message);
    this.name = 'AppError';
    this.code = code;
    this.status = definition.status;
    this.fields = options.fields;
    this.details = options.details;
  }
}

/** 上游错误码 → 对外错误码（W05 §3.5）。 */
export const PROVIDER_ERROR_MAP = {
  PROVIDER_AUTH_FAILED: 'PROVIDER_AUTH_FAILED',
  PROVIDER_RATE_LIMITED: 'PROVIDER_RATE_LIMITED',
  PROVIDER_BAD_REQUEST: 'PROVIDER_BAD_REQUEST',
  PROVIDER_TIMEOUT: 'PROVIDER_TIMEOUT',
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  PROVIDER_BAD_RESPONSE: 'PROVIDER_BAD_RESPONSE',
  STORAGE_UNAVAILABLE: 'STORAGE_UNAVAILABLE',
} as const;

/** 从 ZodError 生成字段级错误。 */
export function fieldsFromZod(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}