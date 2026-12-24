import { describe, expect, it } from "vitest";
import type { ExportPack } from "@/features/export/packs";
import {
  exportReducer,
  INITIAL_EXPORT,
  type ExportAction,
  type ExportState,
} from "@/features/export/state";

const file = (id: string) => ({ id, sizeBytes: 10 });
const pack: ExportPack = {
  number: 2,
  ids: ["b"],
  bytes: 10,
  missing: false,
  saved: null,
};

const loaded: ExportAction = {
  type: "loaded",
  outside: { files: 0, drafts: 0 },
  files: [file("a"), file("b")],
  saved: [],
  wishes: { current: "s1", downloaded: [] },
  checkedAt: 100,
};

const run = (...actions: ExportAction[]) =>
  actions.reduce<ExportState>(exportReducer, INITIAL_EXPORT);

const downloading: ExportAction[] = [
  loaded,
  { type: "start", pack },
  { type: "progress", bytes: 5 },
];

describe("exportReducer", () => {
  it.each<[string, ExportAction[]]>([
    ["udane", [{ type: "load", reset: false }, loaded]],
    [
      "nieudane",
      [
        { type: "load", reset: false },
        { type: "load-failed", message: "x" },
      ],
    ],
    ["ze zmianą zakresu", [{ type: "load", reset: true }, loaded]],
  ])("%s wczytanie listy nie kasuje pobierania", (_name, actions) => {
    expect(run(...downloading, ...actions).active).toEqual({
      pack,
      bytes: 5,
    });
  });

  it("wczytanie listy zachowuje błąd paczki, a start go czyści", () => {
    const failed: ExportAction[] = [
      ...downloading,
      { type: "stopped", message: "Błąd" },
      { type: "load", reset: false },
      loaded,
    ];
    expect(run(...failed).problem).toEqual({
      number: 2,
      message: "Błąd",
      canSkip: false,
    });
    expect(run(...failed, { type: "start", pack }).problem).toBeNull();
  });

  it("anulowanie nie zostawia błędu", () => {
    const state = run(...downloading, { type: "stopped" });
    expect(state).toMatchObject({ active: null, problem: null });
  });

  it("komplet wymaga sprawdzenia listy po paczce", () => {
    const finished: ExportAction = {
      type: "finished",
      saved: [],
      downloaded: ["s1"],
      skippedIds: ["b"],
      notice: "uboższe",
    };
    const after = run(...downloading, finished);
    expect(after).toMatchObject({
      active: null,
      checkedAt: null,
      files: [file("a")],
      skipped: 1,
      notice: "uboższe",
      wishes: { current: "s1", downloaded: ["s1"] },
    });

    const refreshing = exportReducer(after, { type: "load", reset: false });
    expect(refreshing).toMatchObject({ refreshing: true, checkedAt: null });
    expect(exportReducer(refreshing, loaded)).toMatchObject({
      refreshing: false,
      checkedAt: 100,
      skipped: 1,
      notice: "uboższe",
    });
    expect(
      exportReducer(refreshing, { type: "load-failed", message: "x" }),
    ).toMatchObject({ status: "ready", checkedAt: null, loadError: "x" });
  });

  it("zapis z drugiej karty zmienia paczki i spisy, nie pobieranie", () => {
    const state = run(...downloading, {
      type: "synced",
      saved: [],
      downloaded: ["s2"],
    });
    expect(state.wishes).toEqual({ current: "s1", downloaded: ["s2"] });
    expect(state.active).not.toBeNull();
  });
});
