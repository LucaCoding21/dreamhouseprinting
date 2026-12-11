"use client";

import { useEffect, useRef, useState } from "react";
import { formatCAD } from "@/lib/money";
import { priceJob, type JobInput, type ProductPricing } from "@/lib/pricing/recipe";

/** Most pieces drawn. The scale is logarithmic: small orders are where price moves. */
const QMAX = 500;
const HEIGHT = 210;
const PAD = { left: 44, right: 12, top: 12, bottom: 26 };

/** Bottom of the stack first. Same colours as the terms under the price. */
const LAYERS = [
  { key: "garment", fill: "fill-dream-ink" },
  { key: "setup", fill: "fill-dream-sun" },
  { key: "printing", fill: "fill-dream-purple" },
  { key: "shipping", fill: "fill-dream-lavender" },
] as const;

/** Price per piece from 1 to 500 pieces, split into its four ingredients. */
export function PriceChart({ pricing, job }: { pricing: ProductPricing; job: JobInput }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={box} style={{ height: HEIGHT }}>
      {width > 0 && <Plot width={width} pricing={pricing} job={job} />}
    </div>
  );
}

function Plot({ width, pricing, job }: { width: number; pricing: ProductPricing; job: JobInput }) {
  const w = width - PAD.left - PAD.right;
  const h = HEIGHT - PAD.top - PAD.bottom;

  // Even steps along the log scale, plus both sides of every price break so
  // the drops stay vertical.
  const quantities = new Set<number>();
  for (let i = 0; i <= 150; i++) quantities.add(Math.round(Math.exp((i / 150) * Math.log(QMAX))));
  for (const rate of Object.values(pricing.rates)) {
    for (const { minQty } of rate.printing) {
      if (minQty > 1 && minQty <= QMAX) quantities.add(minQty - 1).add(minQty);
    }
  }
  const points = [...quantities]
    .sort((a, b) => a - b)
    .map((qty) => {
      const price = priceJob(pricing, { ...job, qty });
      let sum = 0;
      return { qty, unit: price.perUnit, tops: LAYERS.map((l) => (sum += price.parts[l.key])) };
    });

  const highest = Math.max(...points.map((p) => p.unit));
  const step = [5, 10, 20, 25, 50, 100, 200].find((s) => highest / s <= 4) ?? 500;
  const yMax = Math.ceil(highest / step) * step;
  const x = (qty: number) => PAD.left + (Math.log(qty) / Math.log(QMAX)) * w;
  const y = (v: number) => PAD.top + h - (v / yMax) * h;
  const xy = (qty: number, v: number) => `${x(qty).toFixed(1)},${y(v).toFixed(1)}`;

  const marks = width < 480 ? [1, 10, 100, 500] : [1, 5, 10, 20, 50, 100, 250, 500];
  const here = Math.min(job.qty, QMAX);
  const herePrice = priceJob(pricing, { ...job, qty: here }).perUnit;
  const flip = x(here) > width - 100;

  return (
    <svg width={width} height={HEIGHT} role="img" aria-label="Price per piece from 1 to 500 pieces">
      {Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step).map((v) => (
        <g key={v}>
          <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="stroke-dream-line" />
          <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end" className="fill-dream-muted text-[12px]">
            ${v}
          </text>
        </g>
      ))}
      {LAYERS.map((layer, i) => (
        <polygon
          key={layer.key}
          className={layer.fill}
          points={[
            ...points.map((p) => xy(p.qty, p.tops[i])),
            ...points.map((p) => xy(p.qty, i === 0 ? 0 : p.tops[i - 1])).reverse(),
          ].join(" ")}
        />
      ))}
      {marks.map((qty) => (
        <text key={qty} x={x(qty)} y={HEIGHT - 6} textAnchor="middle" className="fill-dream-muted text-[12px]">
          {qty}
        </text>
      ))}
      <line
        x1={x(here)}
        x2={x(here)}
        y1={PAD.top}
        y2={PAD.top + h}
        strokeDasharray="4 4"
        className="stroke-dream-ink"
      />
      <circle cx={x(here)} cy={y(herePrice)} r={4.5} className="fill-dream-ink" />
      <text
        x={flip ? x(here) - 8 : x(here) + 8}
        y={Math.max(PAD.top + 12, y(herePrice) - 8)}
        textAnchor={flip ? "end" : "start"}
        paintOrder="stroke"
        strokeWidth={4}
        className="fill-dream-ink stroke-white text-[13px] font-bold"
      >
        {formatCAD(herePrice)}
      </text>
    </svg>
  );
}
