import { EditorSelection, EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentUnit } from "@codemirror/language";
import { matchDialectFence } from "@bitcobblers/wod-wiki-core";
import {
  computeWhiteboardEnterAction,
  isFenceDelimiterLine,
  whiteboardScriptLanguage,
} from "@bitcobblers/wod-wiki-lang";
import { sectionAtPos, sectionField, type EditorSection } from "./section-state";

const INDENTED_CLOSING_FENCE_RE = /^([ \t]+)(`{3,}|~{3,})[ \t]*$/;

function findDialectSection(state: EditorState, pos: number): EditorSection | null {
  const sections = state.field(sectionField, false);
  if (!sections) return null;
  const section = sectionAtPos(state, pos);
  if (!section) return null;
  if (section.type === "time" || section.type === "log") return section;
  if (section.type === "code") {
    const openingLine = state.doc.line(section.startLine);
    if (matchDialectFence(openingLine.text.trim())) {
      return section;
    }
  }
  return null;
}

function findClosingFenceSection(
  state: EditorState,
  pos: number,
  fenceChar: string,
): EditorSection | null {
  if (fenceChar === "`") {
    return findDialectSection(state, pos);
  }
  const sections = state.field(sectionField, false);
  if (!sections) return null;
  const section = sectionAtPos(state, pos);
  if (!section) return null;
  const openingLine = state.doc.line(section.startLine).text.trim();
  return openingLine.startsWith("~~~") ? section : null;
}

function isDialectFenceDelimiter(state: EditorState, pos: number): boolean {
  const section = findDialectSection(state, pos);
  if (!section) return false;
  const line = state.doc.lineAt(pos);
  if (line.number !== section.startLine && line.number !== section.endLine) {
    return false;
  }
  return isFenceDelimiterLine(line.text);
}

/**
 * True when `pos` sits inside an editable Whiteboard Script body line
 * (inside a closed or unclosed `time`/`log`/`wod` fence body in Markdown,
 * or in a standalone Whiteboard Script editor without `sectionField`).
 * Never matches opening or closing fence delimiter lines, prose, frontmatter,
 * or `query`/`wql` blocks.
 */
export function isWhiteboardScriptBody(state: EditorState, pos: number): boolean {
  const sections = state.field(sectionField, false);
  if (sections) {
    const section = findDialectSection(state, pos);
    if (!section) return false;
    const line = state.doc.lineAt(pos);
    if (line.number <= section.startLine) return false;
    if (/^\s*(?:`{3,}|~{3,})\s*$/.test(line.text)) return false;
    return line.number <= section.endLine;
  }
  return (
    whiteboardScriptLanguage.isActiveAt(state, pos, -1) ||
    whiteboardScriptLanguage.isActiveAt(state, pos, 1)
  );
}

/**
 * Handles Enter / Shift-Enter inside Whiteboard Script blocks (and on their
 * opening/closing fence delimiters):
 * - Preserves exact current indentation across lines without auto-inserting `+2` spaces
 * - Resets explicit indentation to column 0 on double-Enter (blank indented line)
 * - Auto-continues `-` and `+` lap markers and clears them cleanly on double-Enter
 * - Keeps opening and closing fence delimiters aligned at column 0
 */
export function insertWhiteboardNewline(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const { state } = view;
  const handlesRange = (pos: number) =>
    isWhiteboardScriptBody(state, pos) || isDialectFenceDelimiter(state, pos);
  const inWhiteboard = state.selection.ranges.every(
    (range) => handlesRange(range.from) && handlesRange(range.to),
  );
  if (!inWhiteboard) return false;

  const unit = state.facet(indentUnit);
  const transaction = state.changeByRange((range) => {
    const startLine = state.doc.lineAt(range.from);
    const endLine = state.doc.lineAt(range.to);

    if (startLine.number === endLine.number) {
      const action = computeWhiteboardEnterAction(
        startLine.text,
        range.from - startLine.from,
        range.to - startLine.from,
        unit,
      );
      const replaceFrom = startLine.from + action.replaceFromCol;
      return {
        changes: {
          from: replaceFrom,
          to: startLine.from + action.replaceToCol,
          insert: action.insert,
        },
        range: EditorSelection.cursor(replaceFrom + action.cursorOffset),
      };
    }

    const beforeOnStart = startLine.text.slice(0, range.from - startLine.from);
    const action = computeWhiteboardEnterAction(
      beforeOnStart,
      beforeOnStart.length,
      beforeOnStart.length,
      unit,
    );
    const afterOnEnd = endLine.text.slice(range.to - endLine.from);
    const leadingAfter = /^[ \t]+/.exec(afterOnEnd)?.[0].length ?? 0;
    const replaceFrom = startLine.from + action.replaceFromCol;
    return {
      changes: {
        from: replaceFrom,
        to: range.to + leadingAfter,
        insert: action.insert,
      },
      range: EditorSelection.cursor(replaceFrom + action.cursorOffset),
    };
  });

  view.dispatch(state.update(transaction, { scrollIntoView: true, userEvent: "input" }));
  return true;
}

/**
 * When the user types or pastes a closing backtick or tilde fence on an
 * indented line inside a fenced workout block, snap the closing fence to
 * column 0 immediately so the fence never stays indented or corrupts
 * subsequent lines.
 */
const closingFenceDedentFilter: Extension = EditorState.transactionFilter.of((tr) => {
  if (
    !tr.docChanged ||
    !(tr.isUserEvent("input") || tr.isUserEvent("input.paste")) ||
    tr.startState.readOnly
  ) {
    return tr;
  }
  const nextState = tr.state;
  const sel = nextState.selection.main;
  if (!sel.empty) return tr;

  const line = nextState.doc.lineAt(sel.head);
  const match = INDENTED_CLOSING_FENCE_RE.exec(line.text);
  if (!match) return tr;

  const section = findClosingFenceSection(nextState, sel.head, match[2][0]);
  if (!section || line.number <= section.startLine) return tr;

  const indentLen = match[1].length;
  return [
    tr,
    {
      changes: { from: line.from, to: line.from + indentLen, insert: "" },
      selection: EditorSelection.cursor(Math.max(line.from, sel.head - indentLen)),
      sequential: true,
    },
  ];
});

/**
 * High-precedence Enter binding + closing-fence column-0 alignment for
 * Whiteboard Script blocks.
 * Sits below `wodCompletionKeymap` (`Prec.highest`) so active arrow-selected
 * completions commit first, and above `markdownKeymap` (`Prec.high`) when mounted
 * before `markdown(...)`. Returns `false` outside workout fence bodies.
 */
export const wodIndentKeymap: Extension = [
  Prec.high(
    keymap.of([
      {
        key: "Enter",
        run: insertWhiteboardNewline,
        shift: insertWhiteboardNewline,
      },
    ]),
  ),
  closingFenceDedentFilter,
];
