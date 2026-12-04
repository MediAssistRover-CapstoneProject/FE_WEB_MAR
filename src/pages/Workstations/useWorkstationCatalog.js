import { useEffect, useState } from 'react';
import { facilityApi } from '../../features/facility/facilityApi.js';
import { latestWorkflowVersions, workflowApi } from '../../features/workflows/workflowApi.js';

const emptyCatalog = { endpoints: [], rooms: [], workflows: [], loading: true, error: '' };

export default function useWorkstationCatalog() {
  const [catalog, setCatalog] = useState(emptyCatalog);

  useEffect(() => {
    let active = true;
    const page = { page: 0, size: 100 };

    async function loadCatalog() {
      try {
        const [endpoints, rooms, workflows] = await Promise.all([
          facilityApi.listEndpoints(page),
          facilityApi.listRooms(page),
          workflowApi.listPublished(page),
        ]);
        if (active) {
          setCatalog({
            endpoints: endpoints.content ?? [],
            rooms: rooms.content ?? [],
            workflows: latestWorkflowVersions(Array.isArray(workflows) ? workflows : workflows.content ?? []),
            loading: false,
            error: '',
          });
        }
      } catch (error) {
        if (active) setCatalog({ ...emptyCatalog, loading: false, error: error.message || 'Dispatch catalog is unavailable.' });
      }
    }

    loadCatalog();
    return () => { active = false; };
  }, []);

  return catalog;
}
