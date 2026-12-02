/**
 * The workbench's inline description editor (under the title of the cube, a colour or an archetype).
 *
 * The text being written lives here, with the scope it was started in, not only in the page's textarea: the page
 * redraws its header whenever an agent changes the project, a reference cube finishes loading or a draft rule is
 * previewed, and a redrawn editor must show the same text again. Save writes to the scope the edit started in.
 */
import type { Config, Scope } from "./model.ts";

export interface DescriptionEdit {
  /** The scope whose description is being written. */
  scope: Scope;
  /** The text as typed so far. */
  text: string;
}

type Holder = { description?: string };

const scopeKey = (s: Scope) => (s.kind === "color" ? `color:${s.color}` : s.kind === "archetype" ? `archetype:${s.id}` : s.kind);

/** What holds a scope's description: the cube, a colour or an archetype. Null for the shared scopes or a scope gone. */
export function descriptionHolder(config: Config, scope: Scope): Holder | null {
  if (scope.kind === "cube") return config.cube;
  if (scope.kind === "color") return config.colors.find((c) => c.code === scope.color) ?? null;
  if (scope.kind === "archetype") return config.archetypes.find((a) => a.id === scope.id) ?? null;
  return null;
}

/** Starts editing a scope's description from its saved text; null when the scope has none to edit. */
export function startDescriptionEdit(config: Config, scope: Scope): DescriptionEdit | null {
  const holder = descriptionHolder(config, scope);
  return holder ? { scope: structuredClone(scope), text: holder.description ?? "" } : null;
}

/** True when the edit belongs to this scope: the page shows the editor there, and only there. */
export function editsScope(edit: DescriptionEdit | null, scope: Scope): edit is DescriptionEdit {
  return !!edit && scopeKey(edit.scope) === scopeKey(scope);
}

/** Writes the edited text (trimmed) to the scope the edit started in. False when that scope no longer exists. */
export function saveDescriptionEdit(config: Config, edit: DescriptionEdit): boolean {
  const holder = descriptionHolder(config, edit.scope);
  if (!holder) return false;
  holder.description = edit.text.trim();
  return true;
}
