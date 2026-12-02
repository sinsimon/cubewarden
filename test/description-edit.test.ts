import { describe, expect, it } from "vitest";
import { editsScope, saveDescriptionEdit, startDescriptionEdit, type Config } from "../src/index.ts";
import { config } from "./fixtures/cards.ts";

// The workbench's inline description editor. The page redraws its header while the person writes (an agent's
// change, a reference cube loading, a draft preview); the edit must survive that and save to the scope it started in.
const UR = { kind: "archetype", id: "ur" } as const;
const WU = { kind: "archetype", id: "wu" } as const;
const SPELLS = "Spells: cheap instants and sorceries fuel spell payoffs.\nPrimary: Prowess\nSecondary: Card draw";

function cfg(): Config {
  return config({
    archetypes: [
      { id: "ur", name: "Izzet Spells", colors: "UR", description: SPELLS, mechanics: [] },
      { id: "wu", name: "Azorius Flyers", colors: "WU", description: "Fliers.", mechanics: [] },
    ],
  });
}

describe("the inline description editor", () => {
  it("starts from the saved text and saves the text as typed, trimmed, to its scope", () => {
    const c = cfg();
    const edit = startDescriptionEdit(c, UR)!;
    expect(edit.text).toBe(SPELLS);
    edit.text = "  Spells, rewritten.  ";
    expect(saveDescriptionEdit(c, edit)).toBe(true);
    expect(c.archetypes.map((a) => a.description)).toEqual(["Spells, rewritten.", "Fliers."]);
  });

  it("keeps the saved text when the page is redrawn before Save and nothing was typed", () => {
    // Before the fix the redrawn editor was an empty textarea, and Save wrote "" over the archetype's notes.
    const c = cfg();
    const edit = startDescriptionEdit(c, UR)!;
    // A redraw (e.g. an agent's applyChanges) replaces the config's objects: the edit holds its own text.
    const redrawn: Config = structuredClone(c);
    expect(saveDescriptionEdit(redrawn, edit)).toBe(true);
    expect(redrawn.archetypes[0].description).toBe(SPELLS);
  });

  it("belongs to the scope it started in: shown only there, saved only there", () => {
    const c = cfg();
    const edit = startDescriptionEdit(c, UR)!;
    expect(editsScope(edit, { kind: "archetype", id: "ur" })).toBe(true);
    expect(editsScope(edit, WU)).toBe(false);
    expect(editsScope(edit, { kind: "cube" })).toBe(false);
    expect(editsScope(null, UR)).toBe(false);
    edit.text = "New notes";
    saveDescriptionEdit(c, edit);
    expect(c.archetypes.find((a) => a.id === "wu")!.description).toBe("Fliers.");
  });

  it("edits the cube and the colours too, and saves nothing once its archetype is gone", () => {
    const c = cfg();
    expect(startDescriptionEdit(c, { kind: "cube" })!.text).toBe("");
    const white = startDescriptionEdit(c, { kind: "color", color: "W" })!;
    white.text = "Fliers and lifegain.";
    saveDescriptionEdit(c, white);
    expect(c.colors.find((x) => x.code === "W")!.description).toBe("Fliers and lifegain.");
    expect(startDescriptionEdit(c, { kind: "allArchetypes" })).toBeNull();
    const edit = startDescriptionEdit(c, UR)!;
    c.archetypes = c.archetypes.filter((a) => a.id !== "ur");
    expect(saveDescriptionEdit(c, edit)).toBe(false);
  });
});
