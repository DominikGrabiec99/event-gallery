import { z } from "zod";

/** Identyfikator rekordu (UUID): wydarzenia, pliku, gościa. */
export const idSchema = z.uuid();
