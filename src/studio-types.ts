/** Each mounted widget owns one live document, revision, and undo history. */
export type StudioMode = "live" | "score";

export interface StudioSnapshot {
  args: Record<string, unknown>;
  playback: string;
  status: string;
  error: string | null;
  settings?: Record<string, unknown>;
  selection?: { from: number; to: number; text: string };
  /** Play was pressed in the widget (Strudel: the Play button or the editor's evaluate keys, and that evaluation succeeded; score: ▶ or ⌘/Ctrl+Enter, and playback started). */
  playPressed?: boolean;
}
