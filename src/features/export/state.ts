import type {
  ExportFile,
  OutsideExport,
  SavedPack,
} from "@/lib/validation/export";
import type { ExportPack } from "./packs";

export type ExportState = {
  status: "loading" | "ready" | "error";
  loadError: string | null;
  /** Ponowne pobranie listy przy widocznej starej. */
  refreshing: boolean;
  /** Kiedy lista została sprawdzona; null = od tego czasu coś się działo. */
  checkedAt: number | null;
  files: ExportFile[];
  /** Niedokończone rzeczy, których nie obejmuje żadna paczka. */
  outside: OutsideExport;
  saved: SavedPack[];
  /** Skrót obecnego spisu wpisów i skróty spisów już pobranych. */
  wishes: { current: string; downloaded: string[] };
  /** Pobierana paczka (z chwili startu) i bajty plików pobranych do tej pory. */
  active: { pack: ExportPack; bytes: number } | null;
  problem: { number: number; message: string; canSkip: boolean } | null;
  /** Ile plików zniknęło między listą a pobraniem. */
  skipped: number;
  /** Uwaga po ostatniej paczce, np. o uboższym archiwum. */
  notice: string | null;
};

export type ExportAction =
  /** `reset` = inny zakres eksportu, stara lista nie ma sensu. */
  | { type: "load"; reset: boolean }
  | {
      type: "loaded";
      files: ExportFile[];
      outside: OutsideExport;
      saved: SavedPack[];
      wishes: ExportState["wishes"];
      checkedAt: number;
    }
  | { type: "load-failed"; message: string }
  | { type: "start"; pack: ExportPack }
  | { type: "progress"; bytes: number }
  | {
      type: "finished";
      saved: SavedPack[];
      downloaded: string[];
      skippedIds: string[];
      notice: string | null;
    }
  /** Bez `message` = anulowane przez admina. */
  | { type: "stopped"; message?: string; canSkip?: boolean }
  /** Zapis zmieniony poza pobieraniem paczki (druga karta, sam TXT). */
  | { type: "synced"; saved: SavedPack[]; downloaded: string[] };

export const INITIAL_EXPORT: ExportState = {
  status: "loading",
  loadError: null,
  refreshing: false,
  checkedAt: null,
  files: [],
  outside: { files: 0, drafts: 0 },
  saved: [],
  wishes: { current: "", downloaded: [] },
  active: null,
  problem: null,
  skipped: 0,
  notice: null,
};

export function exportReducer(
  state: ExportState,
  action: ExportAction,
): ExportState {
  switch (action.type) {
    case "load":
      // Trwające pobieranie i jego błąd przetrwają każde wczytanie listy.
      return action.reset || state.status !== "ready"
        ? {
            ...INITIAL_EXPORT,
            saved: state.saved,
            active: state.active,
            problem: state.problem,
          }
        : { ...state, refreshing: true, checkedAt: null, loadError: null };
    case "loaded":
      return {
        ...state,
        status: "ready",
        loadError: null,
        refreshing: false,
        files: action.files,
        outside: action.outside,
        saved: action.saved,
        wishes: action.wishes,
        checkedAt: action.checkedAt,
      };
    case "load-failed":
      return {
        ...state,
        status: state.status === "ready" ? "ready" : "error",
        refreshing: false,
        loadError: action.message,
      };
    case "start":
      return {
        ...state,
        active: { pack: action.pack, bytes: 0 },
        problem: null,
        notice: null,
      };
    case "progress":
      return state.active
        ? { ...state, active: { ...state.active, bytes: action.bytes } }
        : state;
    case "finished": {
      const gone = new Set(action.skippedIds);
      return {
        ...state,
        active: null,
        checkedAt: null,
        saved: action.saved,
        wishes: { ...state.wishes, downloaded: action.downloaded },
        files: state.files.filter((file) => !gone.has(file.id)),
        skipped: state.skipped + gone.size,
        notice: action.notice,
      };
    }
    case "stopped":
      return {
        ...state,
        active: null,
        problem:
          action.message && state.active
            ? {
                number: state.active.pack.number,
                message: action.message,
                canSkip: action.canSkip ?? false,
              }
            : null,
      };
    case "synced":
      return {
        ...state,
        saved: action.saved,
        wishes: { ...state.wishes, downloaded: action.downloaded },
      };
  }
}
