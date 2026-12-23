import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  App as AntApp,
  Button,
  Input,
  Modal,
  Select,
  Switch,
  Tabs,
  Tooltip,
} from 'antd';
import {
  ApiOutlined,
  CodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  HistoryOutlined,
  PlusOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
  StarFilled,
  StarOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import {
  AddButton,
  DataTable,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
  RelativeTime,
} from '../components/index.jsx';
import JsonEditor from '../components/JsonEditor.jsx';

const SKILL_ICONS = {
  api: <ApiOutlined />,
  thunderbolt: <ThunderboltOutlined />,
  code: <CodeOutlined />,
  safety: <SafetyCertificateOutlined />,
  star: <StarFilled />,
  skill: <ExperimentOutlined />,
};

const SOURCE_LABEL = {
  agent: 'Agent Loop',
  'agent-partial': 'Agent Loop（中断）',
  llm: '大模型',
  builtin: '内置技能',
  'builtin-fallback': '内置技能（回退）',
};

function AgentSteps({ steps }) {
  const list = Array.isArray(steps) ? steps : [];
  const calls = list.reduce((acc, step) => acc.concat(step.calls || []), []);
  const failed = calls.filter((call) => !call.ok).length;
  if (!list.length) return null;

  return (
    <details className="agent-steps">
      <summary>
        Agent 步骤 · {list.length} 步 · {calls.length} 次工具调用
        {failed ? ` · ${failed} 次失败` : ''}
      </summary>
      <div className="agent-steps-body">
        {list.map((step) => (
          <div className="agent-step" key={step.index}>
            <div className="agent-step-head">
              Step {step.index}
              {step.text ? <span className="agent-step-text"> · {step.text.slice(0, 100)}</span> : null}
            </div>
            {(step.calls || []).map((call, index) => (
              <div className="agent-call" key={index}>
                <div className="row-between">
                  <span className="mono" style={{ fontSize: 11.5 }}>{call.name}</span>
                  <span className={call.ok ? 'chip ok' : 'chip danger'}>{call.ok ? '成功' : '失败'}</span>
                </div>
                <pre className="agent-pre">{JSON.stringify(call.args || {}, null, 2).slice(0, 1200)}</pre>
                {call.ok ? (
                  <div className="agent-result">
                    {call.result?.name && <span>{call.result.name}</span>}
                    {call.result?.endpoint && <span className="mono">{call.result.endpoint}</span>}
                    {call.result?.summary && <span>{call.result.summary}</span>}
                    {call.result?.records !== undefined && <span>{call.result.records} 条数据</span>}
                    {call.result?.activeVersion !== undefined && <span>v{call.result.activeVersion}</span>}
                    {call.result?.apis && <span>{call.result.apis.length} 个 API</span>}
                    {call.result?.connectors && <span>{call.result.connectors.length} 个连接器</span>}
                    {call.result?.authPlugins && <span>{call.result.authPlugins.length} 个认证插件</span>}
                    {call.result?.mcpServers && <span>{call.result.mcpServers.length} 个 MCP Server</span>}
                  </div>
                ) : (
                  <div className="hint" style={{ marginTop: 5, color: 'var(--err)' }}>
                    {call.result?.error || '执行失败'}
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}

function resultLink(result) {
  if (!result?.id) return null;
  switch (result.type) {
    case 'create_api':
    case 'update_api':
      return `/apis/${result.id}`;
    case 'create_connector':
      return `/connectors/${result.id}`;
    case 'create_auth_plugin':
      return `/auth/${result.id}`;
    case 'create_mcp_server':
      return `/servers/${result.id}`;
    case 'create_doc':
      return `/docs/${result.id}`;
    case 'create_skill':
    case 'update_skill':
      return '/skills';
    default:
      return null;
  }
}

const RESULT_LABEL = {
  create_api: 'API',
  update_api: 'API',
  create_connector: '连接器',
  create_auth_plugin: '认证',
  create_mcp_server: 'MCP',
  create_doc: '文档',
  create_skill: '技能',
  update_skill: '技能',
};

export default function Studio() {
  const [tab, setTab] = useState('sessions');
  return (
    <div className="page">
      <PageHeader
        title="资源生成"
        description="用技能驱动资源生成：会话持久保存，技能支持内置/预置标记与版本历史。未配置大模型时自动使用内置技能。"
        actions={
          <span className="chip signal">
            <ExperimentOutlined /> 技能驱动
          </span>
        }
      />
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'sessions', label: '生成会话', children: <SessionsTab /> },
          { key: 'skills', label: '技能库', children: <SkillsTab /> },
        ]}
      />
    </div>
  );
}

/* ------------------------------- sessions ------------------------------- */

function SessionsTab() {
  const { message, modal } = AntApp.useApp();
  const skillsState = useApi(() => api.get('/platform/v1/skills'), []);
  const sessionsState = useApi(() => api.get('/platform/v1/studio/sessions'), []);
  const settingsState = useApi(() => api.get('/platform/v1/settings'), []);
  const docsState = useApi(() => api.get('/platform/v1/docs'), []);
  const [selectedId, setSelectedId] = useState(null);
  const [input, setInput] = useState('');
  const [contextDocIds, setContextDocIds] = useState([]);
  const [sending, setSending] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSkillId, setNewSkillId] = useState(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const messagesRef = useRef(null);

  const session = useApi(
    () => (selectedId ? api.get(`/platform/v1/studio/sessions/${selectedId}`) : Promise.resolve(null)),
    [selectedId]
  );

  const skills = useMemo(() => skillsState.data || [], [skillsState.data]);
  const sessions = sessionsState.data || [];
  const llmReady = Boolean(settingsState.data?.llm?.baseUrl && settingsState.data?.llm?.model);
  const agentMaxSteps = settingsState.data?.agent?.maxSteps || 10;
  const activeSkill = skills.find((s) => s.id === newSkillId) || skills.find((s) => s.enabled);

  useEffect(() => {
    if (!skillsState.data?.length) return;
    const first = skillsState.data.find((s) => s.enabled) || skillsState.data[0];
    if (!newSkillId) setNewSkillId(first.id);
  }, [skillsState.data, newSkillId]);

  useEffect(() => {
    if (!selectedId && sessionsState.data?.length) {
      setSelectedId(sessionsState.data[0].id);
    }
  }, [sessionsState.data, selectedId]);

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [session.data?.messages?.length, sending]);

  const createSession = async () => {
    try {
      if (!newSkillId) throw new Error('请选择一个技能');
      const created = await api.post('/platform/v1/studio/sessions', {
        skillId: newSkillId,
        title: newTitle.trim() || undefined,
      });
      setNewOpen(false);
      setNewTitle('');
      await sessionsState.reload(true).catch(() => {});
      setSelectedId(created.id);
      message.success('会话已创建');
    } catch (err) {
      message.error(err.message);
    }
  };

  const send = async () => {
    const content = input.trim();
    if (!content || !selectedId || sending) return;
    setSending(true);
    try {
      const updated = await api.post(`/platform/v1/studio/sessions/${selectedId}/messages`, {
        content,
        contextDocIds,
      });
      session.setData(updated);
      setInput('');
      sessionsState.reload(true).catch(() => {});
    } catch (err) {
      message.error(err.message);
    } finally {
      setSending(false);
    }
  };

  const rename = async () => {
    try {
      const updated = await api.put(`/platform/v1/studio/sessions/${selectedId}`, { title: renameValue });
      session.setData(updated);
      sessionsState.reload(true).catch(() => {});
      setRenameOpen(false);
      message.success('已重命名');
    } catch (err) {
      message.error(err.message);
    }
  };

  const remove = (id) => {
    modal.confirm({
      title: '删除这个生成会话？',
      content: '会话消息与资源引用会被删除，已创建的资源本身不受影响。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del(`/platform/v1/studio/sessions/${id}`);
        if (selectedId === id) setSelectedId(null);
        sessionsState.reload(true).catch(() => {});
        message.success('已删除');
      },
    });
  };

  const current = session.data;
  const messages = current?.messages || [];

  return (
    <>
      <div className="studio-layout">
        <Panel
          title="会话"
          sub={`${sessions.length} 个`}
          extra={
            <AddButton size="small" onClick={() => setNewOpen(true)}>
              新建
            </AddButton>
          }
          flush
        >
          <div className="session-list">
            {sessionsState.loading ? (
              <div style={{ padding: 20, textAlign: 'center' }}>
                <LoadingBlock text="加载会话…" />
              </div>
            ) : !sessions.length ? (
              <div style={{ padding: 18 }}>
                <div className="hint">还没有生成会话。</div>
                <Button type="primary" size="small" icon={<PlusOutlined />} style={{ marginTop: 10 }} onClick={() => setNewOpen(true)}>
                  新建会话
                </Button>
              </div>
            ) : (
              sessions.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  className={`session-item ${selectedId === s.id ? 'active' : ''}`}
                  onClick={() => { setSelectedId(s.id); setVersionView(null); }}
                >
                  <div className="row-between" style={{ gap: 8 }}>
                    <span className="session-title">{s.title}</span>
                    <span className="faint" style={{ fontSize: 10.5 }}>
                      v{s.skillVersion}
                    </span>
                  </div>
                  <div className="session-sub">
                    {s.skillName} · {s.resourceCount} 个资源
                  </div>
                  <div className="session-preview">{s.preview || '等待第一条消息'}</div>
                  <div className="session-foot">
                    <span>{SOURCE_LABEL[s.lastSource] || '未生成'}</span>
                    <RelativeTime value={s.updatedAt} />
                  </div>
                </button>
              ))
            )}
          </div>
        </Panel>

        <div className="stack">
          {!selectedId ? (
            <div className="panel">
              <EmptyState
                icon={<RobotOutlined style={{ fontSize: 26, color: 'var(--faint)' }} />}
                title="选择一个会话开始"
                desc="把业务描述交给技能，平台会创建 API、连接器、认证、MCP 或文档，并保留完整会话。"
                action={
                <div className="row" style={{ justifyContent: 'center' }}>
                  <AddButton onClick={() => setNewOpen(true)}>新建生成会话</AddButton>
                  <Button href="/skills">查看内置技能库</Button>
                </div>
              }
              />
            </div>
          ) : session.loading ? (
            <LoadingBlock text="加载会话…" />
          ) : session.error ? (
            <EmptyState title="无法加载会话" desc={session.error} action={<Button onClick={() => session.reload()}>重试</Button>} />
          ) : (
            <Panel
              title={
                <span className="row" style={{ gap: 10 }}>
                  {current?.title}
                  <button
                    type="button"
                    className="icon-text-btn"
                    onClick={() => {
                      setRenameValue(current?.title || '');
                      setRenameOpen(true);
                    }}
                  >
                    <EditOutlined />
                  </button>
                </span>
              }
              sub={
                current
                  ? `${current.skillName} · v${current.skillVersion} · ${messages.length} 条消息`
                  : ''
              }
              extra={
                <>
                  <span className="chip">{SOURCE_LABEL[current?.lastSource] || '待生成'}</span>
                  <Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => remove(selectedId)} />
                </>
              }
              flush
            >
              <div className="chat-body">
                <div className="chat-messages" ref={messagesRef}>
                  {!messages.length && (
                    <div className="chat-welcome">
                      <div className="chat-welcome-icon">
                        {SKILL_ICONS[skills.find((s) => s.id === current?.skillId)?.icon] || <RobotOutlined />}
                      </div>
                      <div className="chat-welcome-title">{current?.skillName}</div>
                      <div className="hint" style={{ maxWidth: 520 }}>
                        {skills.find((s) => s.id === current?.skillId)?.description ||
                          '描述你想生成的资源，平台会调用技能并执行动作。'}
                      </div>
                      <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
                        <span className={`chip ${llmReady ? 'ok' : ''}`}>
                          <span className={`status-dot ${llmReady ? 'ok' : 'warn'}`} />
                          {llmReady ? '大模型优先' : '内置技能'}
                        </span>
                        <span className="chip mono">v{current?.skillVersion}</span>
                        <span className="chip mono">最多 {agentMaxSteps} 步</span>
                      </div>
                    </div>
                  )}

                  {messages.map((msg) =>
                    msg.role === 'user' ? (
                      <div className="msg-user" key={msg.id}>
                        {msg.content}
                      </div>
                    ) : (
                      <div className="msg-assistant" key={msg.id}>
                        <div className="msg-head">
                          <span className="row" style={{ gap: 8 }}>
                            <RobotOutlined />
                            <span style={{ fontWeight: 600 }}>{SOURCE_LABEL[msg.source] || '技能输出'}</span>
                          </span>
                          <span className="row" style={{ gap: 8 }}>
                            {msg.meta?.protocol && <span className="chip mono">{msg.meta.protocol}</span>}
                            {msg.meta?.ms !== undefined && <span className="faint small">{msg.meta.ms}ms</span>}
                            <span className="faint small">{dayjs(msg.at).format('HH:mm:ss')}</span>
                          </span>
                        </div>
                        {msg.notice && (
                          <Alert
                            type={msg.source === 'llm' ? 'info' : 'warning'}
                            showIcon
                            message={msg.notice}
                            style={{ margin: '10px 0' }}
                          />
                        )}
                        <div className="msg-content">{msg.content}</div>
                        {msg.context?.docs?.length > 0 && (
                          <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                            <span className="faint small">参考文档</span>
                            {msg.context.docs.map((doc) => (
                              <span className="chip" key={doc.id}>
                                <FileTextOutlined /> {doc.title}
                              </span>
                            ))}
                          </div>
                        )}
                        <AgentSteps steps={msg.steps} />
                        {msg.results?.length > 0 && (
                          <div className="result-grid">
                            {msg.results.map((r, i) =>
                              r.ok ? (
                                <div className="result-item" key={i}>
                                  <div className="row-between" style={{ gap: 8 }}>
                                    <span className="chip mono">{RESULT_LABEL[r.type] || r.type}</span>
                                    {r.endpoint && <span className="mono faint" style={{ fontSize: 10.5 }}>{r.endpoint}</span>}
                                  </div>
                                  <div className="result-name">{r.name || r.id}</div>
                                  <div className="row" style={{ marginTop: 6, gap: 10 }}>
                                    <a className="link-arrow" href={resultLink(r)}>
                                      打开
                                    </a>
                                    {r.records !== undefined && <span className="faint small">{r.records} 条数据</span>}
                                    {r.tools !== undefined && <span className="faint small">{r.tools} 个工具</span>}
                                    {r.publicUrl && <span className="faint small">{r.publicUrl}</span>}
                                  </div>
                                </div>
                              ) : (
                                <div className="result-item error" key={i}>
                                  <div className="row-between">
                                    <span className="chip mono">{RESULT_LABEL[r.type] || r.type}</span>
                                    <span className="faint small">失败</span>
                                  </div>
                                  <div className="result-name">{r.name || '动作未执行'}</div>
                                  <div className="hint" style={{ marginTop: 5, color: 'var(--err)' }}>{r.error}</div>
                                </div>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    )
                  )}

                  {sending && (
                    <div className="msg-assistant">
                      <div className="msg-head">
                        <span className="row" style={{ gap: 8 }}>
                          <RobotOutlined /> 正在生成并执行动作…
                        </span>
                      </div>
                      <div className="typing-dots">
                        <span />
                        <span />
                        <span />
                      </div>
                    </div>
                  )}
                </div>

                <div className="chat-input">
                  <Select
                    mode="multiple"
                    allowClear
                    value={contextDocIds}
                    onChange={setContextDocIds}
                    placeholder="选择要作为 AI 上下文的文档（可选）"
                    style={{ width: '100%', marginBottom: 9 }}
                    options={(docsState.data || []).map((doc) => ({
                      value: doc.id,
                      label: `${doc.title} · ${String(doc.format || 'md').toUpperCase()}`,
                    }))}
                  />
                  <Input.TextArea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="描述你想生成的资源，例如：生成一个发票查询接口，包含 8 条数据，并开放为 MCP"
                    autoSize={{ minRows: 2, maxRows: 5 }}
                    disabled={sending}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <div className="row-between" style={{ marginTop: 9 }}>
                    <span className="hint">
                      Ctrl/⌘ + Enter 发送 · {llmReady ? '大模型优先，失败自动回退' : '未配置大模型，使用内置技能'} · Agent 最多 {agentMaxSteps} 步
                    </span>
                    <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={send} disabled={!input.trim()}>
                      发送并生成
                    </Button>
                  </div>
                </div>
              </div>
            </Panel>
          )}
        </div>
      </div>

      <Modal
        title="新建生成会话"
        open={newOpen}
        onCancel={() => setNewOpen(false)}
        onOk={createSession}
        okText="创建会话"
        width={620}
        destroyOnHidden
      >
        <div className="hint" style={{ marginBottom: 14 }}>
          会话会固定当前技能版本，之后修改技能不会影响已有会话。
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          <div>
            <div className="section-label">标题（可选）</div>
            <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="例如：生成一套发票查询 Demo" />
          </div>
          <div>
            <div className="section-label">技能</div>
            <Select
              value={newSkillId}
              onChange={setNewSkillId}
              style={{ width: '100%' }}
              options={skills.map((s) => ({
                value: s.id,
                label: `${s.name} · v${s.activeVersion}${s.builtin ? ' · 内置' : ''}`,
                disabled: !s.enabled,
              }))}
            />
          </div>
          {activeSkill && (
            <div className="tool-card">
              <div className="row" style={{ gap: 8 }}>
                {SKILL_ICONS[activeSkill.icon] || <StarOutlined />}
                <span style={{ fontWeight: 600 }}>{activeSkill.name}</span>
                {activeSkill.builtin && <span className="chip">内置</span>}
                {activeSkill.activePreset && <span className="chip signal">预置</span>}
              </div>
              <div className="hint" style={{ marginTop: 8 }}>{activeSkill.description}</div>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        title="重命名会话"
        open={renameOpen}
        onCancel={() => setRenameOpen(false)}
        onOk={rename}
        okText="保存"
        destroyOnHidden
      >
        <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={60} />
      </Modal>
    </>
  );
}

/* -------------------------------- skills -------------------------------- */

export function SkillsTab() {
  const { message, modal } = AntApp.useApp();
  const list = useApi(() => api.get('/platform/v1/skills'), []);
  const [selectedId, setSelectedId] = useState(null);
  const detail = useApi(
    () => (selectedId ? api.get(`/platform/v1/skills/${selectedId}`) : Promise.resolve(null)),
    [selectedId]
  );

  const [draft, setDraft] = useState({
    name: '',
    description: '',
    tags: [],
    enabled: true,
    content: '',
    note: '',
    preset: false,
  });
  const [saving, setSaving] = useState(false);
  const [versionView, setVersionView] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState({
    name: '',
    description: '',
    content: '',
    tags: [],
    preset: false,
  });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!list.data?.length) return;
    if (!selectedId) setSelectedId(list.data[0].id);
  }, [list.data, selectedId]);

  useEffect(() => {
    const skill = detail.data;
    if (!skill) return;
    const active = skill.versions.find((v) => v.version === skill.activeVersion) || skill.versions.at(-1);
    setDraft({
      name: skill.name || '',
      description: skill.description || '',
      tags: skill.tags || [],
      enabled: skill.enabled !== false,
      content: active?.content || '',
      note: '',
      preset: Boolean(active?.preset),
    });
    setVersionView(null);
  }, [detail.data]);

  const reloadAll = async () => {
    await list.reload(true).catch(() => {});
    await detail.reload(true).catch(() => {});
  };

  const saveDraft = async () => {
    if (!selectedId) return;
    setSaving(true);
    try {
      const before = detail.data?.activeVersion;
      await api.put(`/platform/v1/skills/${selectedId}`, {
        name: draft.name,
        description: draft.description,
        tags: draft.tags,
        enabled: draft.enabled,
        content: draft.content,
        note: draft.note || '手动更新',
        preset: draft.preset,
      });
      const fresh = await detail.reload(true).catch(() => null);
      await list.reload(true).catch(() => {});
      message.success(
        fresh && before && fresh.latestVersion > before
          ? `已保存为新版本 v${fresh.latestVersion}`
          : '已保存'
      );
    } catch (err) {
      message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const activate = async (version) => {
    try {
      await api.post(`/platform/v1/skills/${selectedId}/activate`, { version });
      await reloadAll();
      setVersionView(null);
      message.success(`已启用 v${version}`);
    } catch (err) {
      message.error(err.message);
    }
  };

  const togglePreset = async (version, preset) => {
    try {
      await api.post(`/platform/v1/skills/${selectedId}/versions/${version}/preset`, { preset });
      await reloadAll();
      setVersionView((v) => (v ? { ...v, preset } : v));
      message.success(preset ? '已标记为预置' : '已取消预置');
    } catch (err) {
      message.error(err.message);
    }
  };

  const duplicate = async () => {
    try {
      const created = await api.post(`/platform/v1/skills/${selectedId}/duplicate`);
      await list.reload(true).catch(() => {});
      setSelectedId(created.id);
      message.success('已复制为自定义技能');
    } catch (err) {
      message.error(err.message);
    }
  };

  const remove = () => {
    modal.confirm({
      title: '删除这个技能？',
      content: '内置技能不可删除。自定义技能被会话引用时也会阻止删除。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await api.del(`/platform/v1/skills/${selectedId}`);
          setSelectedId(null);
          await list.reload(true).catch(() => {});
          message.success('已删除');
        } catch (err) {
          message.error(err.message);
          throw err;
        }
      },
    });
  };

  const createSkill = async () => {
    setCreating(true);
    try {
      if (!createDraft.name.trim() || !createDraft.content.trim()) {
        throw new Error('请填写名称与技能内容');
      }
      const created = await api.post('/platform/v1/skills', {
        ...createDraft,
        preset: Boolean(createDraft.preset),
      });
      setCreateOpen(false);
      setCreateDraft({ name: '', description: '', content: '', tags: [], preset: false });
      await list.reload(true).catch(() => {});
      setSelectedId(created.id);
      message.success('技能已创建');
    } catch (err) {
      message.error(err.message);
    } finally {
      setCreating(false);
    }
  };

  const skill = detail.data;
  const active = skill?.versions?.find((v) => v.version === skill.activeVersion);
  const contentChanged = active && draft.content !== active.content;

  const versionColumns = [
    {
      title: '版本',
      dataIndex: 'version',
      width: 170,
      render: (v, row) => (
        <span className="row" style={{ gap: 6 }}>
          <span className="mono">v{v}</span>
          {row.builtin && <span className="chip">内置</span>}
          {row.preset && <span className="chip signal">预置</span>}
          {skill?.activeVersion === v && <span className="chip ok">当前</span>}
        </span>
      ),
    },
    {
      title: '说明',
      dataIndex: 'note',
      ellipsis: true,
      render: (v) => <span className="small muted">{v || '—'}</span>,
    },
    {
      title: '时间',
      dataIndex: 'createdAt',
      width: 120,
      render: (v) => <span className="small faint">{dayjs(v).format('MM-DD HH:mm')}</span>,
    },
    {
      title: '',
      key: 'actions',
      width: 160,
      render: (_, row) => (
        <div className="row" style={{ gap: 4 }}>
          <Button size="small" type="text" icon={<HistoryOutlined />} onClick={() => setVersionView(row)}>
            查看
          </Button>
          <Button
            size="small"
            type="text"
            disabled={skill?.activeVersion === row.version}
            onClick={() => activate(row.version)}
          >
            启用
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="studio-layout">
        <Panel
          title="技能"
          sub={`${list.data?.length || 0} 个`}
          extra={
            <AddButton size="small" onClick={() => setCreateOpen(true)}>
              新建
            </AddButton>
          }
          flush
        >
          <div className="session-list">
            {list.loading ? (
              <LoadingBlock text="加载技能…" />
            ) : (
              (list.data || []).map((s) => (
                <button
                  type="button"
                  key={s.id}
                  className={`session-item skill-item ${selectedId === s.id ? 'active' : ''}`}
                  onClick={() => setSelectedId(s.id)}
                >
                  <div className="row-between" style={{ gap: 8 }}>
                    <span className="row" style={{ gap: 7, minWidth: 0 }}>
                      <span className="skill-icon">{SKILL_ICONS[s.icon] || <StarOutlined />}</span>
                      <span className="session-title">{s.name}</span>
                    </span>
                    <span className="mono faint" style={{ fontSize: 10.5 }}>
                      v{s.activeVersion}
                    </span>
                  </div>
                  <div className="session-sub">
                    {s.builtin ? '内置技能' : '自定义技能'}
                    {s.activePreset ? ' · 预置' : ''}
                    {s.enabled === false ? ' · 停用' : ''}
                  </div>
                  <div className="session-preview">{s.description || '未填写描述'}</div>
                  <div className="session-foot">
                    <span>{s.versionCount} 个版本</span>
                    <RelativeTime value={s.updatedAt} />
                  </div>
                </button>
              ))
            )}
          </div>
        </Panel>

        {!selectedId ? (
          <div className="panel">
            <EmptyState
              title="选择一个技能"
              desc="内置技能可编辑，保存时生成新版本，历史版本随时启用。"
              action={<AddButton onClick={() => setCreateOpen(true)}>新建技能</AddButton>}
            />
          </div>
        ) : detail.error ? (
          <EmptyState title="无法加载技能" desc={detail.error} action={<Button onClick={() => detail.reload()}>重试</Button>} />
        ) : !detail.data ? (
          <LoadingBlock text="加载技能…" />
        ) : (
          <div className="stack">
            <Panel
              title={
                <span className="row" style={{ gap: 8 }}>
                  {skill.name}
                  {skill.builtin && <span className="chip">内置</span>}
                  {active?.preset && <span className="chip signal">预置</span>}
                  {skill.enabled === false && <span className="chip">已停用</span>}
                </span>
              }
              sub={`当前 v${skill.activeVersion} · 共 ${skill.versions.length} 个版本`}
              extra={
                <>
                  <Button size="small" icon={<CopyOutlined />} onClick={duplicate}>
                    复制
                  </Button>
                  {!skill.builtin && (
                    <Button size="small" danger icon={<DeleteOutlined />} onClick={remove}>
                      删除
                    </Button>
                  )}
                </>
              }
            >
              <div className="row" style={{ alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div className="section-label">名称</div>
                  <Input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
                </div>
                <div style={{ width: 110 }}>
                  <div className="section-label">启用</div>
                  <Switch checked={draft.enabled} onChange={(v) => setDraft((d) => ({ ...d, enabled: v }))} />
                </div>
              </div>
              <div className="section-label">描述</div>
              <Input
                value={draft.description}
                onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                placeholder="一句话说明这个技能生成什么"
                style={{ marginBottom: 14 }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 190px', gap: 12, marginBottom: 14 }}>
                <div>
                  <div className="section-label">标签</div>
                  <Select
                    mode="tags"
                    value={draft.tags}
                    onChange={(v) => setDraft((d) => ({ ...d, tags: v }))}
                    placeholder="回车添加"
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <div className="section-label">新版本说明</div>
                  <Input
                    value={draft.note}
                    onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
                    placeholder="例如：增加分页约定"
                  />
                </div>
              </div>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <div className="section-label" style={{ marginBottom: 0 }}>
                  技能内容（系统提示词）
                </div>
                <span className={`chip ${contentChanged ? 'signal' : ''}`}>
                  {contentChanged ? '保存将生成新版本' : '内容未变化'}
                </span>
              </div>
              <JsonEditor
                value={draft.content}
                onChange={(v) => setDraft((d) => ({ ...d, content: v }))}
                language="markdown"
                height={330}
                filename={`${skill.key}.md`}
              />
              <div className="row-between" style={{ marginTop: 14 }}>
                <span className="row" style={{ gap: 8 }}>
                  <Switch
                    size="small"
                    checked={draft.preset}
                    onChange={(v) => setDraft((d) => ({ ...d, preset: v }))}
                  />
                  <span className="hint">标记为预置（推荐基线）</span>
                </span>
                <Button type="primary" loading={saving} onClick={saveDraft}>
                  保存
                </Button>
              </div>
            </Panel>

            <Panel title="版本记录" sub="内置版本与修改版本都保留，可随时启用" flush>
              <DataTable
                dataSource={[...skill.versions].reverse()}
                columns={versionColumns}
                rowKey="version"
                size="middle"
              />
            </Panel>
          </div>
        )}
      </div>

      <Modal
        title={versionView ? `v${versionView.version} · 技能内容` : '版本内容'}
        open={Boolean(versionView)}
        onCancel={() => setVersionView(null)}
        width={820}
        footer={
          versionView ? (
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button
                icon={versionView.preset ? <StarFilled /> : <StarOutlined />}
                onClick={() => togglePreset(versionView.version, !versionView.preset)}
              >
                {versionView.preset ? '取消预置' : '标记为预置'}
              </Button>
              <Button
                type="primary"
                disabled={skill?.activeVersion === versionView.version}
                onClick={() => activate(versionView.version)}
              >
                {skill?.activeVersion === versionView.version ? '当前已启用' : '启用此版本'}
              </Button>
            </div>
          ) : null
        }
        destroyOnHidden
      >
        {versionView && (
          <>
            <div className="row" style={{ marginBottom: 10 }}>
              {versionView.builtin && <span className="chip">内置版本</span>}
              {versionView.preset && <span className="chip signal">预置</span>}
              <span className="faint small">{dayjs(versionView.createdAt).format('YYYY-MM-DD HH:mm')}</span>
              {versionView.note && <span className="faint small">· {versionView.note}</span>}
            </div>
            <JsonEditor value={versionView.content} language="markdown" height={420} readOnly filename={`v${versionView.version}.md`} />
          </>
        )}
      </Modal>

      <Modal
        title="新建技能"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={createSkill}
        okText="创建"
        confirmLoading={creating}
        width={760}
        destroyOnHidden
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div>
            <div className="section-label">名称</div>
            <Input
              value={createDraft.name}
              onChange={(e) => setCreateDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="例如：OpenAPI 转 Mock"
            />
          </div>
          <div>
            <div className="section-label">描述</div>
            <Input
              value={createDraft.description}
              onChange={(e) => setCreateDraft((d) => ({ ...d, description: e.target.value }))}
              placeholder="一句话说明适用场景"
            />
          </div>
          <div>
            <div className="section-label">技能内容（系统提示词）</div>
            <JsonEditor
              value={createDraft.content}
              onChange={(v) => setCreateDraft((d) => ({ ...d, content: v }))}
              language="markdown"
              height={260}
              filename="new-skill.md"
            />
          </div>
          <div className="row">
            <Switch
              size="small"
              checked={createDraft.preset}
              onChange={(v) => setCreateDraft((d) => ({ ...d, preset: v }))}
            />
            <span className="hint">标记为预置</span>
          </div>
        </div>
      </Modal>
    </>
  );
}
