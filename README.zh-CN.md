<div align="center">

# Auto Profile（默认配置）

新建会话自动注入默认或上次主动选择的配置文件，并在输入框工具栏显示当前生效配置。

[English](README.md) | **简体中文**

[![版本：v0.1.0](https://img.shields.io/badge/version-v0.1.0-2563eb?style=flat-square)](https://github.com/YatsukiRenka/auto-profile/tags)
[![Paseo：>=0.20.3](https://img.shields.io/badge/Paseo-%3E%3D0.20.3-2563eb?style=flat-square)](https://paseo.sh/)
[![许可证：MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-64748b?style=flat-square)](LICENSE)

</div>

> [!NOTE]
> 如果需要更完整的多功能套件，可以查看 [Paseo Plus](https://github.com/YatsukiRenka/paseo-plus)——它已内置 Auto Profile 的全部功能，并包含多主机会话树、团队看板、会话用量统计、项目内 Git Worktree 放置与模型指纹检测。Paseo Plus 会自动读取原有 `plugin-data/auto-profile/state.json` 的记忆状态；启用 `paseo-plus` 前请先禁用或卸载 `auto-profile`，避免输入框控件与创建钩子重复生效。

## 截图

**输入框工具栏配置选择器（英文界面）**

![输入框工具栏配置选择器](assets/composer-en.png)

**插件设置（英文界面）**

![插件设置](assets/settings-en.png)

## 功能

- 为新建会话应用指定的默认配置，或上次主动选择的配置，并在创建时注入其系统提示词。
- 在输入框工具栏查看当前配置，发送前可切换到主机上的任意配置或“无配置”。
- 手机和窄窗口在运行中会话的输入框上方显示只读配置 pill，点击可查看来源与配置摘要。
- `create_agent` 创建的子代理、CLI 运行和定时任务创建的代理与界面默认配置严格隔离。
- 内置英文与简体中文界面，跟随 Paseo 的语言设置。
- 仅使用宿主提供的库，零运行时依赖，无需外部构建步骤。

## 规格概览

| 项目 | 内容 |
| --- | --- |
| 版本 | `0.1.0` |
| Paseo 要求 | `>=0.20.3` |
| 支持的客户端 | 桌面端、Web、iOS、Android |
| 运行时依赖 | 无（仅使用宿主提供的库） |
| 构建步骤 | 无（由 Paseo 直接编译） |
| 许可证 | [MITNC-1.0](LICENSE) |

## 安装

需要 Paseo `>=0.20.3`，在主机的“设置 → 插件”中启用插件，并在同一主机配置至少一个代理配置文件（Agent Profile）。

从 Git 安装：

```bash
paseo plugin add git:YatsukiRenka/auto-profile
```

更新已安装的插件：

```bash
paseo plugin update auto-profile
```

## 配置

在“设置 → 插件”中打开 Auto Profile 的“自动配置”页面。可选配置来自当前主机已有的代理配置文件。

| 设置项 | 默认值 | 行为 |
| --- | --- | --- |
| 新建会话默认注入配置文件 | 开启 | 自动为界面中新建的会话选择配置。关闭后仍可通过工具栏手动选择。 |
| 默认配置文件 | 上次主动选择的配置文件 | 第一个选项为“上次主动选择的配置文件”，其后为主机上的配置。所选项用于新建会话。 |
| 上次主动选择的配置文件 | 暂无记录 | 只读显示通过插件工具栏主动选择，或在创建时识别出的内置选择器配置。 |

尚无记忆记录或目标配置已删除时，不应用默认配置。在输入框选择“无配置”，该草稿会跳过配置提示词注入。

## 工作原理与隐私

1. 输入框控件为交互式界面草稿写入 `auto-profile.draft` 标记，并应用所选配置的提供方、模型、模式、思考选项和提供方选项。
2. 服务端的 `agent.create.before` 钩子只处理带标记的草稿，应用配置的 `systemPrompt`，并在元数据中记录配置 ID、名称与选择来源。已有的非空提示词保持不变；能够唯一匹配时，仅记录对应配置。
3. `create_agent` 创建的子代理、CLI 运行和定时任务创建的代理没有此界面草稿标记，因此钩子不修改它们。

主机插件设置通过 Paseo 保存 `enabled` 和 `defaultProfileId`。运行状态仅将上次选择的配置 ID 保存在 `<PASEO_HOME>/plugin-data/auto-profile/state.json`；未设置 `PASEO_HOME` 时，根目录为 `~/.paseo`。

插件读取主机上的配置定义和设置，不向外部服务发起网络请求。配置的系统提示词通过 Paseo 正常的代理创建流程发送给所选代理提供方。

## 已知限制

- **内置选择器的发送前可见性：** Paseo 的输入框 API 不暴露草稿的 `systemPrompt`，也不暴露内置选择器选中的配置。改用与当前配置不匹配的提供方、模型、模式或思考选项时，会显示“无配置”并停用自动注入。通过内置选择器选择的配置在首条消息发送后显示；插件工具栏中的选择会立即显示。
- **手机和窄窗口中的草稿：** 输入框控件仅在打开模型菜单时挂载。首条消息发送前打开菜单，才能初始化所设默认配置。未打开菜单而直接发送时，草稿不会被标记，也不会注入默认配置，从而保持子代理隔离。
- **创建时提示词：** 配置的 `systemPrompt` 仅在创建代理时生效。选择其他配置不会改写运行中代理的提示词；运行中的会话仅展示只读配置信息。

## 开发

在项目目录执行：

```bash
npm install
npm run typecheck
npm test
```

首次安装本地目录，修改后重新加载：

```bash
paseo plugin install <absolute-path>
paseo plugin reload auto-profile
```

Paseo 直接编译插件并提供运行时库。开发依赖用于本地检查和测试，测试临时数据存放在 `.temp/`。

```text
client/   输入框控件、配置 pill、设置与翻译
server/   代理创建钩子与本地状态存储
shared/   配置辅助函数、设置与 RPC 契约
test/     回归与行为测试
assets/   文档截图
```

## 许可证

MIT + NO CLAUDE (MITNC-1.0) © 2026 YatsukiRenka。详见 [LICENSE](LICENSE)。
