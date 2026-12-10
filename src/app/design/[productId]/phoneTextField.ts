import * as fabric from "fabric";

/**
 * Phone typing. Words on a canvas are pixels, so a phone offers no caret
 * handles or select-all / copy / paste menu for them. While text is being
 * edited, a real text field takes the words' place: same spot, font, size and
 * colour. The canvas stops drawing its copy, so there is only ever one on
 * screen and nothing has to chase anything. Closing the keyboard swaps back.
 *
 * Plain DOM rather than React, so every keystroke lands in the same frame. It
 * lives inside the canvas's own wrapper and so moves and zooms with the shirt.
 */
export function attachPhoneTextField(
  canvas: fabric.Canvas,
  on: {
    /** Shrink the text into its print box. */
    fit: (t: fabric.IText) => void;
    /** Fitting changed the text size. */
    resized: () => void;
    /** Editing finished; `before` is the scene to undo to, null if unchanged. */
    done: (before: object | null) => void;
  },
) {
  const field = document.createElement("textarea");
  field.wrap = "off";
  field.spellcheck = false;
  field.tabIndex = -1;
  field.setAttribute("aria-label", "Your text");
  Object.assign(field.style, {
    position: "absolute",
    left: "0",
    top: "0",
    zIndex: "5",
    margin: "0",
    border: "0",
    borderRadius: "0",
    outline: "none",
    resize: "none",
    overflow: "hidden",
    background: "transparent",
    whiteSpace: "pre",
    letterSpacing: "0",
    transformOrigin: "0 0",
    caretColor: "#7664ff",
    touchAction: "manipulation",
    userSelect: "text",
    webkitUserSelect: "text",
    opacity: "0",
    pointerEvents: "none",
  });
  canvas.wrapperEl.appendChild(field);

  let text: fabric.IText | null = null;
  let before: object = {};
  let startText = "";
  let startSize = 0;

  const drawing = (t: fabric.IText, show: boolean) => {
    const o = t as unknown as { _renderText?: () => void };
    if (show) delete o._renderText;
    else o._renderText = () => {};
    t.set({ dirty: true, hasControls: show, hasBorders: show });
    // Now, not next frame, or the words blink out during the swap.
    canvas.renderAll();
  };

  const measure = document.createElement("canvas").getContext("2d");
  const place = () => {
    if (!text) return;
    // Phones zoom the page into a field under 16px, so never lay it out below
    // that; the transform takes it back down.
    const k = Math.max(1, 16 / text.fontSize);
    const fs = text.fontSize * k;
    const line = fs * text.lineHeight * text._fontSizeMult;
    // Where the two draw their first baseline, so the words do not hop.
    let lift = 0;
    if (measure) {
      measure.font = `${text.fontWeight} ${fs}px ${text.fontFamily}`;
      const m = measure.measureText("Hg");
      const a = m.fontBoundingBoxAscent;
      const d = m.fontBoundingBoxDescent;
      lift = fs * text._fontSizeMult * (1 - text._fontSizeFraction) - ((line - a - d) / 2 + a);
    }
    const width = text.width * k + fs * 2;
    // Small text still needs a finger-sized area to hold or double-tap.
    const pad = Math.max(0, (64 * k) / text.scaleY - line) / 2;
    const c = text.getCenterPoint();
    Object.assign(field.style, {
      width: `${width}px`,
      height: `${line * (text._textLines.length + 1) + pad * 2}px`,
      padding: `${pad}px ${fs}px`,
      fontFamily: text.fontFamily,
      fontWeight: String(text.fontWeight),
      lineHeight: `${line}px`,
      textAlign: text.textAlign,
      color: String(text.fill),
      transform: `translate(${c.x}px, ${c.y}px) rotate(${text.angle}deg) scale(${text.scaleX / k}, ${text.scaleY / k}) translate(${-width / 2}px, ${(-text.height * k) / 2 + lift - pad}px)`,
    });
    // globals.css pins phone fields to 16px with !important.
    field.style.setProperty("font-size", `${fs}px`, "important");
  };

  const start = (t: fabric.IText) => {
    text = t;
    before = canvas.toObject();
    startText = t.text;
    startSize = t.fontSize;
    field.value = t.text;
    place(); // in position before the focus, so the caret never flies in
    drawing(t, false);
    field.style.opacity = "1";
    field.style.pointerEvents = "auto";
    field.focus({ preventScroll: true });
    // The starter words are there to be replaced.
    field.setSelectionRange(t.text === "Your text" ? 0 : t.text.length, t.text.length);
  };

  const sync = () => {
    const t = text;
    if (!t) return;
    // Fit from the size it started at, so deleting words grows it back.
    t.set({ text: field.value, fontSize: startSize });
    t.initDimensions();
    on.fit(t);
    t.setCoords();
    place();
    canvas.requestRenderAll();
  };
  field.addEventListener("input", sync);
  // Fabric cancels every selection that starts inside its wrapper, which would
  // kill the phone's own hold / double-tap menu. Keep ours from reaching it.
  field.addEventListener("selectstart", (e) => e.stopPropagation());
  // The designer's own shortcuts (Delete, Ctrl+Z) must not fire while typing.
  field.addEventListener("keydown", (e) => e.stopPropagation());

  field.addEventListener("blur", () => {
    const t = text;
    if (!t) return;
    sync();
    text = null;
    drawing(t, true);
    field.style.opacity = "0";
    field.style.pointerEvents = "none";
    if (!canvas.contains(t)) return;
    // Told once, at the end: it re-renders the whole editor, too slow per letter.
    if (t.fontSize !== startSize) on.resized();
    const changed = t.text !== startText;
    if (!t.text.trim()) {
      canvas.remove(t);
      canvas.discardActiveObject();
    }
    on.done(changed ? before : null);
  });

  // The canvas swallows touches, so a tap on it would not blur the field.
  const away = (e: PointerEvent) => {
    if (text && e.target !== field) field.blur();
  };
  document.addEventListener("pointerdown", away, true);
  const close = () => field.blur();
  canvas.on("selection:cleared", close);
  canvas.on("selection:updated", close);

  let tappedActive = false;
  canvas.on("mouse:down:before", (e) => {
    const t = e.target;
    tappedActive = !!t && canvas.getActiveObject() === t;
    if (t?.type === "i-text") (t as fabric.IText).editable = !window.matchMedia("(max-width: 1023px)").matches;
  });
  canvas.on("mouse:up", (e) => {
    const t = e.target as fabric.IText | undefined;
    if (t?.type !== "i-text" || t.editable || !tappedActive || canvas.getActiveObject() !== t) return;
    // A tap that landed on a resize dot still counts: on small text the dots
    // cover the words. Only a real drag, or the delete badge, does not.
    if (e.transform?.actionPerformed || e.transform?.corner === "deleteControl") return;
    start(t); // synchronous: iOS only opens the keyboard inside the tap
  });

  return () => {
    text = null;
    document.removeEventListener("pointerdown", away, true);
    field.remove();
  };
}
