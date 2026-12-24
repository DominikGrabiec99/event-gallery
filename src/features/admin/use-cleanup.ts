"use client";

import { useRef, useState } from "react";
import { useSteppedAction } from "@/lib/hooks/use-stepped-action";
import { cleanupEventStepAction } from "./actions";
import { callAction } from "./call-action";

const NOTHING = {
  removed: 0,
  published: 0,
  wishesToApproval: 0,
  filesToApproval: 0,
};

/** Sprzątanie (albo z `recover` sam ratunek) porcjami, z sumą wyników. */
export function useCleanup(eventId: string, recover: boolean) {
  const [totals, setTotals] = useState(NOTHING);
  const [finished, setFinished] = useState(false);
  const after = useRef<string | undefined>(undefined);
  const stepped = useSteppedAction(async () => {
    const step = await callAction(() =>
      cleanupEventStepAction({ eventId, recover, after: after.current }),
    );
    after.current = step.after;
    setTotals((sum) => ({
      removed: sum.removed + step.removed,
      published: sum.published + step.published,
      wishesToApproval: sum.wishesToApproval + step.wishesToApproval,
      filesToApproval: sum.filesToApproval + step.filesToApproval,
    }));
    return step;
  });

  return {
    totals,
    finished,
    running: stepped.running,
    error: stepped.error,
    /** true, gdy doszło do końca. */
    async start(): Promise<boolean> {
      setFinished(false);
      setTotals(NOTHING);
      after.current = undefined;
      const done = await stepped.run();
      setFinished(done);
      return done;
    },
  };
}
