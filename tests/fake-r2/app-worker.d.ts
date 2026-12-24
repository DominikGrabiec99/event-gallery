/** Zbudowana aplikacja (`.open-next/worker.js`), podpięta przez `alias`. */
declare module "app-worker" {
  const app: ExportedHandler<CloudflareEnv>;
  export default app;
}
