import { Button } from "@/components/ui/Button";

/** Save bar that stays pinned to the bottom of the admin scroller while the
 *  long form scrolls (above the phone tab bar below md). */
export function StickySave({ label, pending, onClick }: { label: string; pending: boolean; onClick: () => void }) {
  return (
    <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-dream-line bg-dream-bg/95 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8 md:bottom-0">
      <div className="flex justify-end">
        <Button variant="primary" loading={pending} onClick={onClick} className="w-full sm:w-auto">
          {label}
        </Button>
      </div>
    </div>
  );
}
