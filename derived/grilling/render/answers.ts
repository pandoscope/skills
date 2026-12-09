/**
 * Answer export of the grilling page: which reasons the page offers for
 * a choice, what one answer exports as, and which answers a copy carries.
 * Pure functions with no DOM, so the export is testable outside a
 * browser; page.ts only lays out what these return.
 *
 * Compiled and inlined into template.html with page.ts by build.ts.
 */

import type { AnswerState } from "./decision-context.ts";
import type { QuestionViewModel } from "./view-model.ts";

/** One question's answer as the page exports it for pasting into chat. */
export interface ExportedAnswer {
  /** Chosen slot id, e.g. "A2"; absent when skipped. */
  answer?: string;
  /** The free-text ruling, when the free-text slot was chosen. */
  freeText?: string;
  /** The chosen option's if-clause, confirmed as why it was chosen. */
  chosenBecause?: string;
  /** What changes in what the chosen option entails. */
  amendment?: string;
  /** If-clauses confirmed as why the other options lost. */
  rejectionReasons?: string[];
  /** The text that overrides the chosen option's stated reason. */
  correction?: string;
  /** Cited preferences the decider says do not apply here. */
  disconfirmedPreferences?: string[];
  /** True when the question was skipped. */
  skipped?: true;
}

/** Exported answers keyed by question id, e.g. "S1Q2". */
export type ExportedAnswers = Record<string, ExportedAnswer>;

/** One reason the page offers, with the slot it belongs to. */
export interface OfferedReason {
  /** Slot id, e.g. "A2". */
  slot: string;
  /** The slot's if-clause. */
  reason: string;
}

/** The reasons the page offers once a slot is chosen. */
export interface ReasonPrompts {
  /** The chosen option's if-clause, offered as why this one; absent when it has none. */
  chosenBecause?: OfferedReason;
  /** Every other listed option's if-clause, offered as why not that one. */
  whyNot: OfferedReason[];
}

/**
 * The reasons to offer for a choice.
 *
 * @param q - The question's view model.
 * @param chosen - The chosen slot number, free-text slot included.
 * @returns The chosen option's if-clause apart from the other options'.
 */
export function reasonPrompts(q: QuestionViewModel, chosen: number): ReasonPrompts {
  void q;
  void chosen;
  throw new Error("not implemented: reasonPrompts");
}

/**
 * What one question's answer exports as.
 *
 * @param q - The question's view model.
 * @param state - The answer state the page holds for it.
 * @returns The exported answer, or undefined while the question is
 *   neither answered nor skipped.
 */
export function exportAnswer(q: QuestionViewModel, state: AnswerState): ExportedAnswer | undefined {
  void q;
  void state;
  throw new Error("not implemented: exportAnswer");
}

/**
 * The answers that are new or changed since the last copy.
 *
 * @param current - Every answer the page exports now.
 * @param copied - The answers as the last copy carried them.
 * @returns The entries of `current` that `copied` lacks or holds
 *   differently; empty when nothing changed.
 */
export function answersSince(current: ExportedAnswers, copied: ExportedAnswers): ExportedAnswers {
  void current;
  void copied;
  throw new Error("not implemented: answersSince");
}
