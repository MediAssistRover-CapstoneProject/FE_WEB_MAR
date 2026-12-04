import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { confirmAction } from '../../../shared/ui/appDialog.js';
import { getSession } from '../../../shared/session/session.js';
import { vi } from '../../../shared/i18n/vi.js';
import WorkflowSpeechPanel from '../../../features/voice/WorkflowSpeechPanel.jsx';
import RobotSpeechPanel from '../../../features/voice/RobotSpeechPanel.jsx';
import KnowledgeWorkspace from './knowledge/KnowledgeWorkspace.jsx';
import { WorkspaceIntro } from '../resources/WorkspaceOverview.jsx';

const tabs = [
  { id: 'robot-voice', title: 'Giọng robot' },
  { id: 'workflow-speech', title: 'Lời nói workflow' },
  { id: 'ai-knowledge', title: 'Dữ liệu AI' },
];

export default function VoiceScriptsPage({ section }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [speechDirty, setSpeechDirty] = useState(false);
  const session = getSession();
  const role = session?.account?.role;
  const requested = searchParams.get('tab');
  const tab = tabs.find(item => item.id === requested)?.id || 'robot-voice';

  useEffect(() => {
    if (!requested || requested === 'ai-voice' || requested === tab) return;
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('tab', tab);
      return next;
    }, { replace: true });
  }, [requested, tab, setSearchParams]);

  async function selectTab(id) {
    if (id !== tab && speechDirty && !await confirmAction('Bỏ các thay đổi giọng nói chưa lưu để chuyển tab?')) return;
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('tab', id);
      return next;
    }, { replace: true });
  }

  return <section className="be-workspace" aria-label={vi(section)}>
    <WorkspaceIntro section={section} role={role} />
    <nav className="be-tabs" aria-label="Danh mục chức năng">
      {tabs.map(item => <button type="button" key={item.id} className={item.id === tab ? 'selected' : ''}
        aria-pressed={item.id === tab} onClick={() => selectTab(item.id)}>{item.title}</button>)}
    </nav>
    {tab === 'robot-voice' && (role === 'ADMIN' && session?.mode !== 'demo'
      ? <RobotSpeechPanel onDirtyChange={setSpeechDirty} />
      : <p role="alert">Chức năng này yêu cầu tài khoản ADMIN đang đăng nhập.</p>)}
    {tab === 'workflow-speech' && <WorkflowSpeechPanel onDirtyChange={setSpeechDirty} />}
    {tab === 'ai-knowledge' && <KnowledgeWorkspace />}
  </section>;
}
