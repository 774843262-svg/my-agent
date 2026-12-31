/**
 * Text from a conversation on its way into the terminal. Control characters could press Return or end the paste early,
 * and invisible or reordering characters could hide what is really there.
 */
export function pasteable(text: string) {
  return text.replaceAll("\r\n", "\n").replace(/[^\P{C}\n\t]/gu, "").replace(/[\u2028\u2029]/g, "\n").replace(/\s+$/, "");
}
