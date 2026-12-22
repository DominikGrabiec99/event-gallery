import { describe, expect, it } from "vitest";
import {
  NO_SELECTION,
  selectionReducer,
  type SelectionAction,
} from "@/features/gallery/selection";

const run = (...actions: SelectionAction[]) => {
  const selection = actions.reduce(selectionReducer, NO_SELECTION);
  return { active: selection.active, ids: [...selection.ids] };
};

describe("selectionReducer", () => {
  it("zaznacza i odznacza", () => {
    expect(
      run(
        { type: "enter" },
        { type: "toggle", id: "a" },
        { type: "toggle", id: "b" },
        { type: "toggle", id: "a" },
      ),
    ).toEqual({ active: true, ids: ["b"] });
  });

  it("zaznacza wszystko, czyści i wychodzi", () => {
    const all: SelectionAction = { type: "selectAll", ids: ["a", "b"] };
    expect(run({ type: "enter" }, all).ids).toEqual(["a", "b"]);
    expect(run({ type: "enter" }, all, { type: "clear" })).toEqual({
      active: true,
      ids: [],
    });
    expect(run({ type: "enter" }, all, { type: "exit" })).toEqual({
      active: false,
      ids: [],
    });
  });
});
