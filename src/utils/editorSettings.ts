export interface EditorSettings {
  vimMode: boolean;
  vimRelativeNumbers: boolean;
  vimJkEscape: boolean;
  wordWrap: boolean;
  tabSize: 2 | 4;
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  vimMode: false,
  vimRelativeNumbers: true,
  vimJkEscape: true,
  wordWrap: true,
  tabSize: 2,
};

const STORAGE_KEY = "notepadpro_editor_settings";

export function loadEditorSettings(): EditorSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_EDITOR_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      // Vim is strictly controlled by the vim-mode plugin (default OFF until explicitly enabled)
      vimMode: false,
      vimRelativeNumbers:
        parsed.vimRelativeNumbers === undefined
          ? true
          : Boolean(parsed.vimRelativeNumbers),
      vimJkEscape:
        parsed.vimJkEscape === undefined ? true : Boolean(parsed.vimJkEscape),
      wordWrap: parsed.wordWrap === undefined ? true : Boolean(parsed.wordWrap),
      tabSize: parsed.tabSize === 4 ? 4 : 2,
    };
  } catch {
    return DEFAULT_EDITOR_SETTINGS;
  }
}

export function saveEditorSettings(settings: EditorSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}
