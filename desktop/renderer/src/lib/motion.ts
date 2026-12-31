/** 系统或设置里要求少一些动画。 */
export const calm = () => document.documentElement.dataset["motion"] === "less" || matchMedia("(prefers-reduced-motion: reduce)").matches;
