export const VERSION = "0.1.0";

// Entry point. The agent loop is wired in later steps.
if (import.meta.main) {
  console.log(`my-agent v${VERSION}`);
}
