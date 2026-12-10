"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";

export interface EditActions {
  rotate: () => void;
  duplicate: () => void;
  center: () => void;
  forward: () => void;
  backward: () => void;
  remove: () => void;
  done: () => void;
  isText: boolean;
  fontSize: number;
  /** Undo point, taken before a size or colour change. */
  beginChange: () => void;
  setFontSize: (size: number) => void;
  textAlign: "left" | "center" | "right";
  alignText: (align: "left" | "center" | "right") => void;
  /** Open the Text panel (font, size) on the selected text. */
  editFont: () => void;
  textColor: string;
  textColours: string[];
  setTextColor: (hex: string) => void;
}

/**
 * Phone editing tools: while art is selected, a short sheet (Done top right,
 * labelled actions below) takes the place of the tool tabs. It floats over the stage
 * rather than resizing it, so the shirt never jumps mid-drag. Resizing is done with the
 * handles on the art itself.
 */
export function MobileEditTools({ actions: a }: { actions: EditActions }) {
  // Size and Colour open in place of the actions, in the same sheet.
  const [panel, setPanel] = useState<"size" | "colour" | null>(null);
  const pick = (size: number) => {
    a.beginChange();
    a.setFontSize(size);
  };
  // Portalled so no stage overflow or stacking context can clip it.
  return createPortal(
    <section
      aria-label="Edit artwork"
      className="fixed inset-x-0 bottom-0 z-[45] rounded-t-[18px] bg-white px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-2px_8px_rgba(27,20,88,0.06)] lg:hidden"
    >
      <div className="flex items-center justify-between pl-2">
        <h2 className="font-display text-[16px] font-bold text-dream-ink">{panel && a.isText ? (panel === "size" ? "Text size" : "Text colour") : a.isText ? "Edit text" : "Edit artwork"}</h2>
        <button type="button" onClick={panel && a.isText ? () => setPanel(null) : a.done} className="h-11 px-2 text-[16px] font-bold text-dream-purple">
          Done
        </button>
      </div>
      {a.isText ? (
        // Ten actions as two rows of five, so every label has room. Middle
        // covers the Center action here.
        panel ? (
          <div className="flex h-[7.75rem] flex-col justify-center">
            {panel === "size" ? (
              <SizeStrip value={a.fontSize} onPick={pick} />
            ) : (
              <ColourGrid value={a.textColor} colours={a.textColours} onStart={a.beginChange} onPick={a.setTextColor} />
            )}
          </div>
        ) : (
          // Twelve actions as two rows of six.
          <div className="grid grid-cols-6 gap-y-1">
            <Tile icon={<FontIcon />} label="Font" onClick={a.editFont} />
            <Tile icon={<span className="text-[17px] font-bold leading-[21px]">{a.fontSize}</span>} label="Size" onClick={() => setPanel("size")} />
            <Tile
              icon={<span className="h-[21px] w-[21px] rounded-full ring-1 ring-inset ring-dream-ink/25" style={{ backgroundColor: a.textColor }} />}
              label="Colour"
              onClick={() => setPanel("colour")}
            />
            <Tile icon={<AlignIcon align="left" />} label="Left" onClick={() => a.alignText("left")} pressed={a.textAlign === "left"} />
            <Tile icon={<AlignIcon align="center" />} label="Middle" onClick={() => a.alignText("center")} pressed={a.textAlign === "center"} />
            <Tile icon={<AlignIcon align="right" />} label="Right" onClick={() => a.alignText("right")} pressed={a.textAlign === "right"} />
            <Tile icon={<RotateIcon />} label="Rotate" onClick={a.rotate} />
            <Tile icon={<CopyIcon />} label="Copy" onClick={a.duplicate} />
            <Tile icon={<CenterIcon />} label="Center" onClick={a.center} />
            <Tile icon={<FrontIcon />} label="Forward" onClick={a.forward} />
            <Tile icon={<BackIcon />} label="Back" onClick={a.backward} />
            <Tile icon={<TrashIcon />} label="Delete" onClick={a.remove} danger />
          </div>
        )
      ) : (
        <div className="grid grid-cols-6">
          <Tile icon={<RotateIcon />} label="Rotate" onClick={a.rotate} />
          <Tile icon={<CopyIcon />} label="Copy" onClick={a.duplicate} />
          <Tile icon={<CenterIcon />} label="Center" onClick={a.center} />
          <Tile icon={<FrontIcon />} label="Forward" onClick={a.forward} />
          <Tile icon={<BackIcon />} label="Back" onClick={a.backward} />
          <Tile icon={<TrashIcon />} label="Delete" onClick={a.remove} danger />
        </div>
      )}
    </section>,
    document.body
  );
}

const SIZES = [12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 80, 96, 120];

/** Swipe along a row of sizes and tap one. */
function SizeStrip({ value, onPick }: { value: number; onPick: (size: number) => void }) {
  const on = useRef<HTMLButtonElement | null>(null);
  const opened = useRef(false);
  useEffect(() => {
    const b = on.current;
    if (b?.parentElement) b.parentElement.scrollTo({ left: b.offsetLeft - b.parentElement.clientWidth / 2 + b.offsetWidth / 2, behavior: opened.current ? "smooth" : "auto" });
    opened.current = true;
  }, [value]);
  const nearest = SIZES.reduce((best, n) => (Math.abs(n - value) < Math.abs(best - value) ? n : best));
  return (
    <div className="no-scrollbar relative -mx-3 flex items-center overflow-x-auto px-[42%]">
      {SIZES.map((n) => (
        <button
          key={n}
          ref={n === nearest ? on : undefined}
          type="button"
          aria-pressed={n === value}
          onClick={() => onPick(n)}
          className={cn("h-16 w-16 shrink-0 tabular-nums", n === nearest ? "text-[30px] font-bold text-dream-purple" : "text-[18px] font-medium text-dream-faint")}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/** Two rows of eight: the preset text colours, then a pick-anything wheel. */
function ColourGrid({ value, colours, onStart, onPick }: { value: string; colours: string[]; onStart: () => void; onPick: (hex: string) => void }) {
  const current = value.toLowerCase();
  const ring = (on: boolean) => (on ? "ring-2 ring-dream-purple ring-offset-2" : "ring-1 ring-inset ring-dream-ink/15");
  return (
    <div className="grid grid-cols-8 gap-x-2 gap-y-3.5 px-2">
      {colours.map((hex) => (
        <button
          key={hex}
          type="button"
          aria-label={hex}
          aria-pressed={hex === current}
          onClick={() => {
            onStart();
            onPick(hex);
          }}
          className={cn("mx-auto aspect-square w-full max-w-9 rounded-full", ring(hex === current))}
          style={{ backgroundColor: hex }}
        />
      ))}
      <label
        className={cn("relative mx-auto aspect-square w-full max-w-9 rounded-full", ring(!colours.includes(current)))}
        style={{ background: "conic-gradient(from 0deg, #ef4444, #facc15, #16a34a, #38bdf8, #7c3aed, #ec4899, #ef4444)" }}
      >
        <input type="color" aria-label="Custom colour" value={value} onClick={onStart} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 h-full w-full opacity-0" />
      </label>
    </div>
  );
}

const TILE = "flex h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1.5 whitespace-nowrap text-[12px] font-medium max-[359px]:text-[10.5px]";

function Tile({ icon, label, onClick, danger, pressed }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={cn(TILE, "active:opacity-60", danger ? "text-dream-danger" : pressed ? "text-dream-purple" : "text-dream-ink")}
    >
      {icon}
      {label}
    </button>
  );
}

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}
function AlignIcon({ align }: { align: "left" | "center" | "right" }) {
  const short = { left: 4, center: 7, right: 10 }[align];
  return <Svg><path d={`M4 6h16M${short} 12h10M4 18h16`} /></Svg>;
}
const FontIcon = () => <Svg><path d="M5 6V4h14v2M12 4v16M9 20h6" /></Svg>;
const RotateIcon = () => <Svg><path d="M20 11a8 8 0 1 0-2.4 6.4" /><path d="M20 4v7h-7" /></Svg>;
const CopyIcon = () => <Svg><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></Svg>;
const CenterIcon = () => <Svg><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></Svg>;
const FrontIcon = () => <Svg><path d="m12 3 8 5-8 5-8-5 8-5Z" fill="currentColor" /><path d="m20 14-8 5-8-5" /></Svg>;
const BackIcon = () => <Svg><path d="m12 11 8 5-8 5-8-5 8-5Z" fill="currentColor" /><path d="M4 8l8-5 8 5" /></Svg>;
const TrashIcon = () => <Svg><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" /></Svg>;
