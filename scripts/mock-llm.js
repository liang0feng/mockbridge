/**
 * 本地模拟大模型：用于无 API Key 时演示 Agent Loop 工具调用。
 *   node scripts/mock-llm.js [port]
 * 同时支持：
 *   OpenAI:    POST /v1/chat/completions
 *   Anthropic: POST /v1/messages
 * 在设置中把接口地址设为 http://127.0.0.1:8901/v1（OpenAI）或 http://127.0.0.1:8901（Anthropic）。
 */
import http from 'node:http';

const port = Number(process.argv[2]) || 8901;
const suffix = Math.random().toString(36).slice(2, 5);
const apiPath = `/mock-agent-${suffix}`;
const toolArgs = {
  name: `本地模拟设备 ${suffix}`,
  path: apiPath,
  method: 'GET',
  description: '由本地模拟大模型通过 Agent Loop 创建',
  prompt: '生成 5 条设备数据，字段：deviceNo,name,status,workshop,onlineAt',
  toolName: `list_mock_agent_${suffix}`,
  wrapper: 'standard',
};

function reply(res, status, data) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
  });
  req.on('end', () => {
    let body = {};
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      /* ignore */
    }

    if (req.url.endsWith('/messages')) {
      const hasToolResult = (body.messages || []).some(
        (m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result')
      );
      if (!hasToolResult) {
        return reply(res, 200, {
          content: [{ type: 'tool_use', id: 'tool_mock_1', name: 'platform_create_api', input: toolArgs }],
          stop_reason: 'tool_use',
          usage: { input_tokens: 1, output_tokens: 1 },
        });
      }
      return reply(res, 200, {
        content: [{ type: 'text', text: `本地模拟 Agent Loop 完成：${apiPath}` }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    }

    const hasToolResult = (body.messages || []).some((m) => m.role === 'tool');
    if (!hasToolResult) {
      return reply(res, 200, {
        choices: [
          {
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [
                {
                  id: 'call_mock_1',
                  type: 'function',
                  function: { name: 'platform_create_api', arguments: JSON.stringify(toolArgs) },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    }
    return reply(res, 200, {
      choices: [
        {
          message: { role: 'assistant', content: `本地模拟 Agent Loop 完成：${apiPath}` },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    });
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Mock LLM 已启动: http://127.0.0.1:${port}`);
  console.log(`OpenAI baseUrl: http://127.0.0.1:${port}/v1`);
  console.log(`Anthropic baseUrl: http://127.0.0.1:${port}`);
  console.log(`将创建接口: ${apiPath}`);
});