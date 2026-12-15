/** 标题区（W12 §3）。 */
export function Hero({ description }: { description: string }) {
  return (
    <div className="mt-6">
      <h1 className="text-2xl leading-tight font-semibold tracking-tight md:text-3xl">
        选一个风格，上传照片
      </h1>
      <p className="mt-2 text-sm text-muted-foreground md:text-base">{description}</p>
    </div>
  );
}