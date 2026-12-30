/** 出错时给用户看的那句话。 */
export const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
