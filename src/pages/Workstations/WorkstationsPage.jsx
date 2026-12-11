import { useNavigate, useSearchParams } from 'react-router-dom';
import { injectStyles } from '../../shared/ui/injectStyles.js';
import DispatchWorkspace from './DispatchWorkspace.jsx';
import WorkstationLayout from './WorkstationLayout.jsx';
import useWorkstationCatalog from './useWorkstationCatalog.js';
import workstationStyles from './workstations.css?inline';

injectStyles('mediassist-style-pages-Workstations-WorkstationsPage-jsx', workstationStyles);

export default function WorkstationsPage({ sidebar }) {
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const catalog = useWorkstationCatalog();
  const selectWorkspaceTab = id => id === 'workflow' ? navigate('/workflow') : setParams({});

  return (
    <WorkstationLayout sidebar={sidebar} title="Điều phối" studio onSelectTab={selectWorkspaceTab}>
      <DispatchWorkspace definitions={catalog.workflows} loading={catalog.loading} error={catalog.error} />
    </WorkstationLayout>
  );
}
