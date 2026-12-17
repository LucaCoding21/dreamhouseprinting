import { cn } from "@/lib/cn";

/** Skeleton shown while the shop catalog loads (server fetch in flight).
 *  Mirrors page.tsx: hero band with the tiles on its seam, then sidebar + grid. */
export default function ShopLoading() {
  return (
    <main className="animate-pulse pb-6 sm:pb-8">
      <section
        className={cn(
          "bg-dream-paper sm:bg-dream-lavender-soft",
          "lg:bg-[linear-gradient(to_bottom,var(--color-dream-lavender-soft)_calc(100%_-_4.5rem),var(--color-dream-paper)_calc(100%_-_4.5rem))]",
        )}
      >
        <div className="mx-auto max-w-[96rem] px-4 pb-4 pt-8 sm:px-6 sm:pb-10 sm:pt-12 lg:pb-0 lg:pt-10">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-4">
              <div className="h-7 w-56 rounded-lg bg-dream-ink/10 sm:h-10 lg:w-[24rem] xl:h-12 xl:w-[28rem]" />
              <div className="hidden h-4 w-80 rounded bg-dream-ink/10 sm:block" />
            </div>
            <div className="flex gap-2.5">
              <div className="h-11 flex-1 rounded-full bg-white lg:w-[26rem] lg:flex-none" />
              <div className="h-11 w-32 rounded-full bg-white" />
            </div>
          </div>
          <div className="mt-8 hidden gap-3 lg:flex xl:gap-4">
            <div className="flex min-w-[10.5rem] flex-1 items-center justify-center rounded-2xl bg-white">
              <div className="h-5 w-24 rounded bg-dream-line" />
            </div>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="min-w-[10.5rem] flex-1 rounded-2xl bg-white p-1.5 pb-2">
                <div className="aspect-[16/9] w-full rounded-xl bg-dream-lavender-mist" />
                <div className="mx-auto mt-2.5 h-5 w-20 rounded bg-dream-line" />
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="mx-auto mt-2 max-w-[96rem] px-4 sm:mt-6 sm:px-6 lg:mt-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:gap-12">
          <div className="hidden lg:block lg:w-56 lg:shrink-0">
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-9 w-full rounded-full bg-dream-line/60" />
              ))}
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex gap-1.5 lg:hidden">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-8 w-20 rounded-full bg-dream-line/70" />
              ))}
            </div>
            <div className="mb-5 mt-6 h-7 w-48 rounded-lg bg-dream-line lg:mt-0" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4 xl:gap-5">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="overflow-hidden rounded-2xl border border-dream-line bg-white">
                  <div className="aspect-square w-full bg-dream-cream" />
                  <div className="space-y-2 p-4">
                    <div className="h-3 w-16 rounded bg-dream-line/70" />
                    <div className="h-4 w-3/4 rounded bg-dream-line" />
                    <div className="h-6 w-20 rounded-full bg-dream-line/70" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
