# 模型来源

基础模型为哈工大讯飞联合实验室发布的 `hfl/chinese-electra-180g-small-discriminator`，采用 Apache-2.0 许可证。

本项目使用自有合成数据、MSRA NER、Weibo NER（标注采用 CC BY-SA 3.0 许可证）和 CLUENER2020 的训练集进行微调，仅识别人名，并区分普通人（PER，脱敏）和名人本人（FIG，不脱敏）。模型采用 INT8 按通道量化，2026-12-15 版。
