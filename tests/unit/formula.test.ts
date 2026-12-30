import { expect, it } from "vitest";
import { evaluate } from "../../src/documents/formula.ts";

it("works out the formulas people use in reports", () => {
  const rows = [["地区", "销量"], ["华东", 320], ["华南", 210], ["合计", "=SUM(B2:B3)"], ["占比", "=B2/$B$4"]];
  const at = evaluate([{ name: "数据", rows }, { name: "My Sheet", rows: [
    ["='数据'!B4*2", "=ROUND(数据!B5,3)", '=IF(数据!B4>500,"高","低")', "=IFERROR(1/0,0)", "=-2^2", "=10%+1", '=SUMIF(数据!A2:A3,"华东",数据!B2:B3)', '="共"&数据!B4', "=ROUND(1.005,2)"],
    ["=1/0", "=VLOOKUP(1,A1:B2,2)", "=A2", "=D2+1", "=D2", '=IF(数据!B4<0,1/0,"好")', "=AVERAGE(数据!B2:B3)", "=COUNTIF(数据!B2:B3,\">250\")"],
  ] }]);
  expect([3, 4].map(row => at("数据", row, 1))).toEqual([530, 320 / 530]);
  expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => at("My Sheet", 0, n))).toEqual([1060, 0.604, "高", 0, 4, 1.1, 320, "共530", 1.01]);
  // Errors, unknown functions and loops are left for the spreadsheet app.
  expect([0, 1, 2, 3].map(n => at("My Sheet", 1, n))).toEqual([{ error: "#DIV/0!" }, undefined, { error: "#DIV/0!" }, undefined]);
  expect([5, 6, 7].map(n => at("My Sheet", 1, n))).toEqual(["好", 265, 1]);
});
