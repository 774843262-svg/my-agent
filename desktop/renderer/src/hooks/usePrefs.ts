import { createContext, useContext, useLayoutEffect } from "react";
import { DEFAULTS, type Prefs } from "../lib/prefs";

export const PrefsContext = createContext<Prefs>(DEFAULTS);
export const usePrefs = () => useContext(PrefsContext);

/** 把字号、宽度和动画写到页面上，样式里用这些变量。 */
export function useLook({ uiSize, replySize, codeSize, wrapCode, wide, calm }: Prefs = DEFAULTS): void {
  useLayoutEffect(() => {
    const { style, dataset } = document.documentElement;
    style.setProperty("--ui", String(uiSize / DEFAULTS.uiSize));
    style.setProperty("--reply", String(replySize / DEFAULTS.replySize));
    style.setProperty("--code", String(codeSize / DEFAULTS.codeSize));
    const mark = (name: string, on: boolean, value: string) => { if (on) dataset[name] = value; else delete dataset[name]; };
    mark("wrap", wrapCode, "on");
    mark("width", wide, "wide");
    mark("motion", calm, "less");
  }, [uiSize, replySize, codeSize, wrapCode, wide, calm]);
}
