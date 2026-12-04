import { useSearchParams } from 'react-router-dom';
import WorkspaceTabs from '../../../shared/ui/WorkspaceTabs.jsx';
import BatteryPolicyPanel from './BatteryPolicyPanel.jsx';
import ResourceWorkspace from '../resources/ResourceWorkspace.jsx';

export default function RobotStatusPage({ section }) {
  const [batteryParams, setBatteryParams] = useSearchParams();
  return <section className="robot-status-workspace">
    <div className="robot-status-tabs"><WorkspaceTabs label="Quản lý robot"
      items={[{ id: 'list', label: 'Danh sách robot' }, { id: 'battery', label: 'Pin & về sạc' }]}
      active={batteryParams.get('tab') === 'battery' ? 'battery' : 'list'}
      onSelect={tab => setBatteryParams(previous => { const next = new URLSearchParams(previous); if (tab === 'battery') next.set('tab', 'battery'); else next.delete('tab'); return next; })} /></div>
    {batteryParams.get('tab') === 'battery' ? <BatteryPolicyPanel /> : <ResourceWorkspace section={section} />}
  </section>;
}
