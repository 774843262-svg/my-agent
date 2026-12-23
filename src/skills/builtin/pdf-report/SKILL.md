---
name: pdf-report
description: 生成一份 PDF 文件。用户明确要 PDF、要打印或要定稿时使用。
---

# 写 PDF 文档

写法和 Word 文档一样，用 create_document，文件名以 .pdf 结尾。

- PDF 不好改，用户还要继续编辑时建议 Word，或者两种各出一份。
- 表格不要超过六列，太宽就拆成两张表。
- 工具说不支持 .pdf 时，改出 .docx 并告诉用户原因。
- 生成后用 read_document 读一遍，确认没有缺内容。
