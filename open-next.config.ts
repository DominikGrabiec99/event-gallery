import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Aplikacja jest w pełni dynamiczna (dane wydarzeń i galerii), więc nie
// konfigurujemy cache inkrementalnego. Wrócimy do tego w Fazie 8, jeśli
// pomiary pokażą taką potrzebę.
export default defineCloudflareConfig({});
