import type { DownloadFile } from "@/lib/validation/download";
import { splitIntoPacks, type PackLimits } from "./packs";

export type FileState = "pending" | "loading" | "ready" | "failed" | "saved";

export type DownloadJob = {
  /** `error` = nie ma czego pobierać (błąd listy, pliki usunięte, pobieranie wyłączone). */
  stage: "requesting" | "idle" | "working" | "done" | "error";
  files: DownloadFile[];
  states: Record<string, FileState>;
  /** Id plików w kolejnych paczkach. */
  packs: string[][];
  packIndex: number;
  /** Ile zaznaczonych plików zniknęło z galerii. */
  missing: number;
  /** Bajty pobrane w bieżącej paczce ZIP. */
  bytes: number;
  error: string | null;
  retryable: boolean;
  notice: string | null;
  /** Paczki powstały z części plików (ponowne pobranie brakujących). */
  requeued: boolean;
};

export type DownloadJobAction =
  | { type: "request" }
  | {
      type: "listed";
      files: DownloadFile[];
      missing: number;
      limits: PackLimits;
    }
  /** Świeże linki dla części plików (ponowienie). */
  | { type: "refreshed"; files: DownloadFile[]; missingIds: string[] }
  | { type: "mark"; ids: string[]; state: FileState }
  | { type: "progress"; bytes: number }
  | { type: "work" }
  | { type: "pause"; error?: string; notice?: string }
  | { type: "advance" }
  /** Nowe paczki tylko z podanych plików (brakujące w ZIP, zmiana sposobu zapisu). */
  | { type: "requeue"; ids: string[]; limits: PackLimits }
  | { type: "fail"; message: string; retryable: boolean };

export const INITIAL_JOB: DownloadJob = {
  stage: "requesting",
  files: [],
  states: {},
  packs: [],
  packIndex: 0,
  missing: 0,
  bytes: 0,
  error: null,
  retryable: true,
  notice: null,
  requeued: false,
};

const REMOVED_MESSAGE = "Zaznaczone pliki zostały usunięte.";

function removed(job: DownloadJob): DownloadJob {
  return { ...job, stage: "error", error: REMOVED_MESSAGE, retryable: false };
}

function setStates(ids: string[], state: FileState) {
  return Object.fromEntries(ids.map((id) => [id, state]));
}

export function packFiles(
  files: readonly DownloadFile[],
  ids: readonly string[],
): DownloadFile[] {
  const byId = new Map(files.map((file) => [file.id, file]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export function packIds(
  files: readonly DownloadFile[],
  limits: PackLimits,
): string[][] {
  return splitIntoPacks(files, limits).map((pack) =>
    pack.map((file) => file.id),
  );
}

export function downloadJobReducer(
  job: DownloadJob,
  action: DownloadJobAction,
): DownloadJob {
  switch (action.type) {
    case "request":
      return INITIAL_JOB;
    case "listed": {
      const next: DownloadJob = {
        ...INITIAL_JOB,
        stage: "idle",
        files: action.files,
        states: setStates(
          action.files.map((file) => file.id),
          "pending",
        ),
        packs: packIds(action.files, action.limits),
        missing: action.missing,
      };
      return action.files.length ? next : removed(next);
    }
    case "refreshed": {
      const fresh = new Map(action.files.map((file) => [file.id, file]));
      const gone = new Set(action.missingIds);
      const files = job.files
        .filter((file) => !gone.has(file.id))
        .map((file) => fresh.get(file.id) ?? file);
      const kept = job.packs.map((pack) => pack.filter((id) => !gone.has(id)));
      const packs = kept.filter((pack) => pack.length > 0);
      if (!files.length) return removed({ ...job, files, packs });
      // Ta sama paczka po usunięciu pustych, a gdy zniknęła — następna.
      let packIndex = kept
        .slice(0, job.packIndex)
        .filter((pack) => pack.length > 0).length;
      // Zapisanych w całości paczek nie pobieramy drugi raz.
      while (packs[packIndex]?.every((id) => job.states[id] === "saved")) {
        packIndex++;
      }
      const finished = packIndex >= packs.length;
      return {
        ...job,
        stage: finished ? "done" : job.stage,
        files,
        packs,
        packIndex: finished ? packs.length - 1 : packIndex,
        missing: job.missing + gone.size,
      };
    }
    case "mark":
      return {
        ...job,
        states: { ...job.states, ...setStates(action.ids, action.state) },
      };
    case "progress":
      return { ...job, bytes: job.bytes + action.bytes };
    case "work":
      return {
        ...job,
        stage: "working",
        bytes: 0,
        error: null,
        notice: null,
      };
    case "pause":
      // Stan końcowy (błąd albo wszystko zapisane) zostaje na ekranie.
      if (job.stage === "error" || job.stage === "done") return job;
      return {
        ...job,
        stage: "idle",
        error: action.error ?? null,
        notice: action.notice ?? null,
      };
    case "advance": {
      const last = job.packIndex >= job.packs.length - 1;
      return {
        ...job,
        stage: last ? "done" : "idle",
        packIndex: last ? job.packIndex : job.packIndex + 1,
        bytes: 0,
        notice: null,
      };
    }
    case "requeue":
      return {
        ...job,
        stage: "idle",
        states: { ...job.states, ...setStates(action.ids, "pending") },
        packs: packIds(packFiles(job.files, action.ids), action.limits),
        packIndex: 0,
        error: null,
        requeued: true,
      };
    case "fail":
      return {
        ...job,
        stage: "error",
        error: action.message,
        retryable: action.retryable,
      };
  }
}

export function summarizeJob(job: DownloadJob) {
  const withState = (ids: string[], ...states: FileState[]) =>
    ids.filter((id) => states.includes(job.states[id]));
  const all = job.files.map((file) => file.id);
  const pack = job.packs[job.packIndex] ?? [];
  return {
    total: all.length,
    saved: withState(all, "saved").length,
    failedIds: withState(all, "failed"),
    pack: {
      files: packFiles(job.files, pack),
      unsaved: packFiles(job.files, pack).filter(
        (file) => job.states[file.id] !== "saved",
      ),
      readyIds: withState(pack, "ready"),
      failedIds: withState(pack, "failed"),
      /** Pliki, których pobieranie się zakończyło (dobrze albo źle). */
      finished: withState(pack, "ready", "saved", "failed").length,
      sizeBytes: packFiles(job.files, pack).reduce(
        (sum, file) => sum + file.sizeBytes,
        0,
      ),
    },
  };
}
