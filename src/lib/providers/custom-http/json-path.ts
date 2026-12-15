/**
 * 极简 JSON 路径取值（W07 §3.4）。
 * 支持 `data[0].url`、`result.images[0].b64` 这类写法；
 * 不支持脚本、通配符与过滤器——配置由管理员填写，必须保持可预测。
 */

type PathToken = string | number;

function tokenize(path: string): PathToken[] {
  const tokens: PathToken[] = [];
  let buffer = '';

  for (let i = 0; i < path.length; i += 1) {
    const char = path[i];

    if (char === '.') {
      if (buffer) {
        tokens.push(buffer);
        buffer = '';
      }
      continue;
    }

    if (char === '[') {
      if (buffer) {
        tokens.push(buffer);
        buffer = '';
      }
      const closing = path.indexOf(']', i);
      if (closing === -1) throw new Error(`路径缺少 ]：${path}`);
      const index = path.slice(i + 1, closing).trim();
      if (!/^\d+$/.test(index)) throw new Error(`只支持数字下标：${path}`);
      tokens.push(Number(index));
      i = closing;
      continue;
    }

    buffer += char;
  }

  if (buffer) tokens.push(buffer);
  return tokens;
}

export function getByPath(input: unknown, path: string): unknown {
  if (!path) return input;

  const tokens = tokenize(path);
  let current: unknown = input;

  for (const token of tokens) {
    if (current === null || current === undefined) return undefined;

    if (typeof token === 'number') {
      if (!Array.isArray(current)) return undefined;
      current = current[token];
      continue;
    }

    if (typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[token];
  }

  return current;
}

/** 取字符串；非字符串返回 null，便于统一判空。 */
export function getStringByPath(input: unknown, path: string): string | null {
  const value = getByPath(input, path);
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return null;
}