export const sensitive = [".env*", "*.pem", "*.key", "id_rsa*", "id_ed25519*", ".git/config"];
function pattern(glob: string) {
  return glob.replaceAll(".", "[.]").replaceAll("*", "[^/]*");
}
const names = sensitive.map(pattern).join("|");
export const protectedPath = new RegExp("/(" + names + ")(/|$)", "i");

// Seatbelt regexes do not support JS flags.
export function seatbeltPattern(write: boolean) {
  // Git itself must read .git/config inside the sandbox. Its output still goes through redaction.
  const alternatives = write ? names + "|[.]git/hooks" : names.replace("|" + pattern(".git/config"), "");
  return "/(" + alternatives.replace(/[a-z]/g, c => "[" + c + c.toUpperCase() + "]") + ")(/|$)";
}
