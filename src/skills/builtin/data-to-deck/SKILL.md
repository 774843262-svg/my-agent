---
name: data-to-deck
description: 从原始数据一路做到 Excel 和 PPT 汇报。用户给出数据并要汇报材料时使用。
metadata:
  kind: workflow
---

# 从数据到汇报

先用 update_plan 列出下面的步骤，做完一步更新一步。

1. **看数据**：读表，说清每列含义、行数和问题。
2. **定问题**：列出这份汇报要回答的两三个问题，用 ask_user 让用户确认。
3. **计算**：用 run_code 算，结果都打印出来核对。
4. **出表**：用 create_spreadsheet 做结果表，合计和占比用公式。
5. **出 PPT**：用 create_slides。封面、结论页、每个问题一页带图表、下一步。
6. **核对**：用 read_document 读回两个文件，确认 PPT 里的每个数字都和表里一致。

结尾列出两个文件的位置和三句话的结论。
