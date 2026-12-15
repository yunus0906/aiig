/**
 * Prompt 组合（W10 §4）。
 * 纯函数、无副作用；所有输入先 trim，内部换行保留。
 */

export const MAX_FINAL_PROMPT_LENGTH = 20_000;

const HEADER = '你是一名专业的 AI 图片创作助手。';
const IMAGE_REQUIREMENT = '根据参考图片和指定风格进行创作，尽可能保留主体的关键特征。';

export function buildStylePrompt(stylePrompt: string, userPrompt: string): string {
  const style = stylePrompt.trim();
  const user = userPrompt.trim();

  const sections = [HEADER, `【风格要求】\n${style}`];

  if (user) {
    sections.push(`【用户额外要求】\n${user}`);
  }

  sections.push(`【图片要求】\n${IMAGE_REQUIREMENT}`);

  return sections.join('\n\n');
}

/** 自定义模式：最终 Prompt 就是用户输入（去首尾空白），不套模板。 */
export function buildCustomPrompt(userPrompt: string): string {
  return userPrompt.trim();
}

export type ComposePromptInput = {
  mode: 'style' | 'text_to_image' | 'image_to_image';
  stylePrompt?: string | null;
  userPrompt: string;
};

export function composePrompt(input: ComposePromptInput): string {
  if (input.mode === 'style') {
    return buildStylePrompt(input.stylePrompt ?? '', input.userPrompt);
  }
  return buildCustomPrompt(input.userPrompt);
}