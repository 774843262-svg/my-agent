---
name: openspec
description: 规范驱动开发（SDD），用 OpenSpec 的格式先定需求再写代码。用户提到 OpenSpec、SDD、规范、先写规格，或消息以 /openspec 开头时使用；要做较大的新功能时也可以建议用它。
metadata:
  kind: workflow
---

# 规范驱动开发

先和用户说定“做成什么样”，再动手。文件都在项目的 `openspec/` 里，和官方的 openspec 命令行工具通用。

```
openspec/
├── specs/<能力>/spec.md          现在的系统是什么样，长期保留
└── changes/<改动>/               正在做的一项改动
    ├── proposal.md  design.md  tasks.md
    └── specs/<能力>/spec.md      这次改动哪些需求
```

## 看用户要哪一步

- `/openspec 要做的事`：从第 1 步开始。
- `/openspec` 后面没有内容：用 list_files 看 `openspec/changes/`，有没做完的就用 update_spec 报告进度并接着做；没有就问要做什么。
- “归档”“收尾”：直接到第 4 步。

## 1. 了解

读 `openspec/specs/` 里已有的规格，再读相关代码。需求里有会改变做法的疑问，用 ask_user 一次问完，最多三个；能从代码里看出来的不问。

## 2. 提案：调用 propose_spec

一次把下面几份都交上，用户看过批准以后才会存下来。正文用用户的语言，标题和 SHALL、WHEN、THEN 这些词保持英文，官方工具靠它们识别。

**change**：短横线连接的英文名，动词开头，例如 `add-dark-mode`。

**proposal**
```markdown
# Proposal
## Why
一两句：解决什么问题，为什么现在做。
## What Changes
- 具体改什么。不兼容的改动标 **BREAKING**
## Capabilities
### New Capabilities
- `ui-theme`: 这个能力管什么
### Modified Capabilities
## Impact
影响到的代码、接口和依赖
```

**specs**，每个能力一份。能力是长期存在的一块行为（`user-auth`），不是这次的任务（`add-login-button`）。已有的能力用原来的名字。
```markdown
# Spec Delta
## Purpose
只有新能力才写，至少 50 个字符，说明它是做什么用的。
## ADDED Requirements
### Requirement: 主题选择
系统 SHALL 让用户在浅色和深色之间选择。
#### Scenario: 手动切换
- **WHEN** 用户点击主题按钮
- **THEN** 界面立刻换成另一种主题
## MODIFIED Requirements
（照抄原来整条需求和全部场景，再改成新的样子；名字必须一字不差）
## REMOVED Requirements
### Requirement: 旧的名字
**Reason**: 为什么去掉
**Migration**: 用户改用什么
```
- 只写外面看得见的行为，不写类名、库和实现步骤。
- 每条需求只说一件事，描述不超过 500 字符，至少一个场景。出错和边界情况也要有场景。

**design**：只有跨模块、新依赖、数据结构变化或安全问题时才写。包括 Context、Goals / Non-Goals、Decisions（为什么选它、放弃了什么）、Risks / Trade-offs。

**tasks**
```markdown
# Tasks
## 1. 主题数据
- [ ] 1.1 保存用户的选择，并用单元测试确认重启后还在
- [ ] 1.2 …
```
按先后排，每条写明怎么确认做完了。测试跟着功能走，不堆到最后。

用户要求改的地方，改好后重新完整提交一次。

## 3. 动手

- 用 update_plan 把任务的几个大组列给用户看。
- 按 tasks.md 的顺序做。每做完一条并且确认过，马上用 update_spec 打勾。没确认的不打勾。
- 做的过程中发现需求要变，停下来，改好规格重新 propose_spec，不要悄悄改做法。

## 4. 收尾：调用 finish_spec

先跑全部测试，再逐个场景对照：每个 WHEN 和 THEN，代码是不是真的这样，由哪个测试或哪一行保证。有对不上的先修。
然后调用 finish_spec，它会把需求并入 `openspec/specs/`，把这次改动移到 `openspec/changes/archive/`。最后告诉用户：做了哪些需求、怎么验证的、还有什么没做。
