import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "../store";
import type { Arrow, BoxShape } from "../engine/types";
import { isBox } from "../engine/types";
import { ARROW_LABEL_SIZE, arrowLabelPoint } from "../engine/renderer";
import { HAND_FONT, INK, LINE_HEIGHT, PAPER, fitToText, fontSizeOf, labelY, measureText } from "../engine/text";

const PLACEHOLDER = "3, 7, 1, 9";

/** Types straight onto the page, exactly where the finished text will sit. */
export default function TextEditor({ element }: { element: BoxShape | Arrow }) {
  const pan = useStore((s) => s.pan);
  const zoom = useStore((s) => s.zoom);
  const shapes = useStore((s) => s.elements).filter(isBox);
  const commitText = useStore((s) => s.commitText);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);

  const box = isBox(element) ? element : null;
  const [text, setText] = useState((box ? box.text : (element as Arrow).label) ?? "");
  const array = box?.kind === "array";
  const original = useRef(element);
  const style = array ? { fontSize: 18 } : box?.textStyle ?? (box ? undefined : { fontSize: ARROW_LABEL_SIZE });
  const size = fontSizeOf(style);
  const measured = measureText(text || (array ? PLACEHOLDER : " "), style);
  const bare = box?.kind === "text";

  useLayoutEffect(() => {
    ref.current?.focus();
    // array values usually get added to, labels usually get replaced
    if (array) ref.current?.setSelectionRange(text.length, text.length);
    else ref.current?.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = (value: string) => {
    setText(value);
    if (array) useStore.getState().updateElement(fitToText({ ...box!, text: value }));
  };

  const finish = () => {
    if (done.current) return;
    done.current = true;
    // the array has been following along; put it back so the edit is one undo step
    if (array) useStore.getState().updateElement(original.current);
    commitText(element.id, ref.current?.value ?? text);
  };
  useEffect(() => {
    done.current = false;
  }, []);

  // values are typed just under the array, with the cells filling in above
  const below = array ? { x: box!.x, y: box!.y + box!.h + 10 } : null;
  const center = box ? { x: box.x + box.w / 2, y: labelY(box) } : arrowLabelPoint(element as Arrow, shapes);
  const width = measured.w + size * 2; // room for the caret and the next letter

  return (
    <textarea
      ref={ref}
      className="text-editor"
      value={text}
      rows={1}
      wrap="off"
      spellCheck={false}
      aria-label={bare ? "Text" : array ? "Array values" : "Label"}
      placeholder={array ? PLACEHOLDER : undefined}
      style={{
        left: pan.x + (below ? below.x : bare ? box!.x : center.x - width / 2) * zoom,
        top: pan.y + (below ? below.y : bare ? box!.y : center.y - measured.h / 2) * zoom,
        width: width * zoom,
        height: measured.h * zoom,
        textAlign: bare || array ? "left" : "center",
        fontSize: size * zoom,
        lineHeight: LINE_HEIGHT,
        fontFamily: style?.fontFamily ?? HAND_FONT,
        fontWeight: style?.bold ? 700 : 400,
        fontStyle: style?.italic ? "italic" : "normal",
        color: element.stroke ?? INK,
        background: box && !array ? "transparent" : PAPER,
      }}
      onChange={(e) => change(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        // Enter finishes a label; in free text it starts the next line
        if (e.key === "Tab" && array) {
          e.preventDefault();
          return change(`${text.trimEnd()}${text.trim().includes(" ") && !text.includes(",") ? " " : ", "}`);
        }
        const finished = e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey || (!bare && !e.shiftKey)));
        const next = e.key === "Tab" && box && !bare;
        if (!finished && !next) return;
        e.preventDefault();
        finish();
        if (next) useStore.getState().addSibling(element.id);
      }}
    />
  );
}
