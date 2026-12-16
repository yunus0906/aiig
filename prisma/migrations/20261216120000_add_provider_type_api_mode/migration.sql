-- 服务商类型与 API 接口：本期只保存配置参数，生图执行仍沿用 adapter_type。
CREATE TYPE "provider_type" AS ENUM ('openai', 'google', 'xai', 'bytedance', 'new_api', 'sub2api_async', 'fal');
CREATE TYPE "api_mode" AS ENUM ('images', 'responses');

ALTER TABLE "provider_configs"
ADD COLUMN "provider_type" "provider_type" NOT NULL DEFAULT 'openai',
ADD COLUMN "api_mode" "api_mode" NOT NULL DEFAULT 'images';