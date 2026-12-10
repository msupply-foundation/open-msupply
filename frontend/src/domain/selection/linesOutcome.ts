/**
 * What a fold over a selection of lines comes to, for a line action whose
 * server answers per line (a plural mutation, or one call each).
 */
export type LinesOutcome = {
  /** How many lines the server accepted — 0 means nothing changed. */
  applied: number;
  /** The first refusal, to report once rather than per line. */
  message?: string;
  /** Set when a Forbidden stopped the run, for the caller to report. */
  forbidden?: string[];
};
