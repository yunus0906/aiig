import { z } from 'zod';

/** 风格表单校验（W09 §3）。文案与 §8 验收标准保持一致。 */

export const styleInputSchema = z.object({
  name: z.string().trim().min(2, '名称至少 2 个字符').max(32, '名称最多 32 个字符'),
  description: z.string().trim().max(200, '简介最多 200 个字符').optional(),
  prompt: z
    .string()
    .trim()
    .min(10, '风格 Prompt 至少 10 个字符')
    .max(4000, '风格 Prompt 最多 4000 个字符'),
  coverFileId: z.uuid('封面上传记录不合法').optional(),
  sortOrder: z.coerce.number().int('排序值必须是整数').min(-1_000_000).max(1_000_000).optional(),
  enabled: z.boolean().optional(),
});

export type StyleInput = z.infer<typeof styleInputSchema>;

/** 部分更新：全部字段可选，但一旦出现就要满足长度限制。 */
export const stylePatchSchema = styleInputSchema.partial().extend({
  move: z.enum(['up', 'down']).optional(),
});

export type StylePatch = z.infer<typeof stylePatchSchema>;