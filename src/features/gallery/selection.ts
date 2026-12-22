"use client";

import { useMemo, useReducer } from "react";

export type Selection = { active: boolean; ids: ReadonlySet<string> };

export type SelectionAction =
  | { type: "enter" | "exit" | "clear" }
  | { type: "toggle"; id: string }
  | { type: "selectAll"; ids: string[] };

export const NO_SELECTION: Selection = { active: false, ids: new Set() };

export function selectionReducer(
  selection: Selection,
  action: SelectionAction,
): Selection {
  switch (action.type) {
    case "enter":
      return { active: true, ids: new Set() };
    case "exit":
      return NO_SELECTION;
    case "clear":
      return { ...selection, ids: new Set() };
    case "selectAll":
      return { ...selection, ids: new Set(action.ids) };
    case "toggle": {
      const ids = new Set(selection.ids);
      if (!ids.delete(action.id)) ids.add(action.id);
      return { ...selection, ids };
    }
  }
}

export function useSelection() {
  const [selection, dispatch] = useReducer(selectionReducer, NO_SELECTION);
  const actions = useMemo(
    () => ({
      enter: () => dispatch({ type: "enter" }),
      exit: () => dispatch({ type: "exit" }),
      clear: () => dispatch({ type: "clear" }),
      toggle: (id: string) => dispatch({ type: "toggle", id }),
      selectAll: (ids: string[]) => dispatch({ type: "selectAll", ids }),
    }),
    [],
  );
  return { ...selection, ...actions };
}
