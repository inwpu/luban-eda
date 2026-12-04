# 模型矩阵

鲁班的 Agent 循环由 Pi 1.7.0 驱动，模型层与工具层解耦：换模型只换 provider 配置，不改 EDA/ECO 工具。

## 已实测

| 厂商 | Provider | 模型 | 验证方式 | 结果 |
| --- | --- | --- | --- | --- |
| DeepSeek | `deepseek` | `deepseek-flash` | 真实 ECO（传感器/输出、MCU 替换、连接器降本、工业输入）+ 只读巡检 + 中断回滚 | ✅ 全部通过 |

DeepSeek 是默认主模型：

```bash
LUBAN_PI_PROVIDER=deepseek
LUBAN_PI_MODEL=deepseek-flash
DEEPSEEK_API_KEY=...
```

## 接口已就绪（待用各自 Key 实测）

Web 的 **模型设置** 与 `POST /api/runs` 的 `modelConfig` 支持任意 Pi provider；自定义 OpenAI-compatible 端点在 Web 里填写 `baseUrl` 即可。

| 厂商 | Provider 写法 | 典型模型 |
| --- | --- | --- |
| OpenAI | `openai` | `gpt-4.1` / `gpt-5` 系 |
| Anthropic | `anthropic` | `claude-sonnet-5-5` |
| Google | `gemini` | `gemini-2.5-pro` |
| 阿里云 | `openai` + 自定义 `baseUrl` | `qwen-max` |
| 智谱 | `openai` + 自定义 `baseUrl` | `glm-4.5` |

配置示例（Web 自定义 provider）：

```json
{
  "provider": "openai",
  "model": "qwen-max",
  "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1",
  "apiKey": "<评审自己的 Key>"
}
```

## 为什么只展示 DeepSeek 结果

本仓库**不包含任何 API Key**，也不替评审猜测第三方端点与模型名。评审在 Web 里填自己的 Key 即可复现同一条 Agent 流水线；换模型后工具调用、验证阶梯、回滚语义完全一致。

## 复用同一套工具

MCP 模式下模型由宿主提供（Claude Code、Codex、Trae 等），鲁班只暴露 `luban_*` 工具，因此模型矩阵不设上限。
