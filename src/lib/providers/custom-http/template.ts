import type { TemplateVariables } from './schema';

/**
 * 模板占位符替换（W07 §3.3）。
 * 递归遍历对象/数组，把字符串里的 `{{prompt}}` 等替换为实际值。
 * 未识别的占位符保持原样，便于管理员在测试时发现拼写错误。
 */

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function applyTemplateString(template: string, vars: TemplateVariables): string {
  return template.replace(PLACEHOLDER, (match, rawKey: string) => {
    if (rawKey in vars) {
      return vars[rawKey as keyof TemplateVariables] ?? '';
    }
    return match;
  });
}

export function applyTemplate(template: unknown, vars: TemplateVariables): unknown {
  if (typeof template === 'string') return applyTemplateString(template, vars);
  if (Array.isArray(template)) return template.map((item) => applyTemplate(item, vars));
  if (template && typeof template === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(template as Record<string, unknown>)) {
      result[key] = applyTemplate(value, vars);
    }
    return result;
  }
  return template;
}

/** form 内容类型：把模板压平成键值对（只保留原始类型为标量的字段）。 */
export function flattenForForm(template: unknown, vars: TemplateVariables): URLSearchParams {
  const params = new URLSearchParams();
  const applied = applyTemplate(template, vars);

  if (!applied || typeof applied !== 'object' || Array.isArray(applied)) {
    return params;
  }

  for (const [key, value] of Object.entries(applied as Record<string, unknown>)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'object') {
      params.set(key, JSON.stringify(value));
      continue;
    }
    params.set(key, String(value));
  }

  return params;
}

/** multipart 内容类型：所有字段按字符串写入，`{{imageFile}}` 以二进制 part 发送。 */
export function buildFormData(
  template: unknown,
  vars: TemplateVariables,
  image?: { buffer: Buffer; mime: string; filename: string },
): FormData {
  const form = new FormData();
  const applied = applyTemplate(template, vars);

  if (!applied || typeof applied !== 'object' || Array.isArray(applied)) {
    return form;
  }

  for (const [key, value] of Object.entries(applied as Record<string, unknown>)) {
    if (value === null || value === undefined) continue;
    if (value === '{{imageFile}}' && image) {
      form.set(key, new Blob([new Uint8Array(image.buffer)], { type: image.mime }), image.filename);
      continue;
    }
    form.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }

  return form;
}

/** 模板是否引用了输入图（用于文生图时提前报配置错误）。 */
export function templateRequiresImage(template: unknown): boolean {
  const serialized = JSON.stringify(template ?? '');
  return serialized.includes('{{imageBase64}}') || serialized.includes('{{imageFile}}');
}