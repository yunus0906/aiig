/**
 * 前台表单状态派生（W13 §7）。
 * 纯函数：所有禁用原因集中在一处，组件只负责展示。
 */

export type GenerationMode = 'style' | 'text_to_image' | 'image_to_image';

export type FormStateInput = {
  styleId: string | null;
  fileId: string | null;
  uploading: boolean;
  prompt: string;
  promptMaxLength: number;
  submitting: boolean;
  providerReady: boolean;
  supportsImageToImage: boolean;
};

export type FormState = {
  canSubmit: boolean;
  reason: string | null;
  mode: GenerationMode | null;
};

export function deriveMode(input: {
  styleId: string | null;
  fileId: string | null;
}): GenerationMode | null {
  if (input.styleId) return 'style';
  if (input.fileId) return 'image_to_image';
  return null;
}

export function deriveFormState(input: FormStateInput): FormState {
  const promptEmpty = input.prompt.trim().length === 0;
  const mode: GenerationMode | null =
    input.styleId
      ? 'style'
      : promptEmpty
        ? null
        : input.fileId
          ? 'image_to_image'
          : 'text_to_image';

  if (!input.providerReady) {
    return { canSubmit: false, reason: '生图服务尚未配置，请联系管理员', mode };
  }

  if (input.styleId && !input.supportsImageToImage) {
    return { canSubmit: false, reason: '当前生图服务不支持参考图生成', mode };
  }

  if (input.uploading) {
    return { canSubmit: false, reason: '图片上传中，请稍候', mode };
  }

  if (input.styleId && !input.fileId) {
    return { canSubmit: false, reason: '请上传参考图片', mode };
  }

  if (!input.styleId && promptEmpty) {
    return { canSubmit: false, reason: '请输入图片描述，或选择一个风格', mode };
  }

  if (input.prompt.length > input.promptMaxLength) {
    return { canSubmit: false, reason: '描述超出长度限制', mode };
  }

  if (input.submitting) {
    return { canSubmit: false, reason: '正在提交', mode };
  }

  return { canSubmit: true, reason: null, mode };
}

export const MODE_LABEL: Record<GenerationMode, string> = {
  style: '风格生成',
  image_to_image: '图生图',
  text_to_image: '文生图',
};