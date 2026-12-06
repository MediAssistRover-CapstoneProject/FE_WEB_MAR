import { useEffect, useState } from 'react';
import { readCatalog } from '../../../shared/api/contractRequest.js';

export default function PatrolRobotField({ originalIds, selectedIds, onChange }) {
  const [robots, setRobots] = useState(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    readCatalog('GET /api/v1/robots', { signal: controller.signal }).then(rows => {
      if (!controller.signal.aborted) setRobots(rows);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [revision]);

  const choices = (robots || []).filter(robot => robot.robotId && robot.status !== 'RETIRED' && robot.model?.toUpperCase() !== 'VIRTUAL_AI');
  const unavailableIds = originalIds.filter(id => !choices.some(robot => robot.robotId === id));
  function option(id, label) {
    return <label key={id}>
      <input type="checkbox" checked={selectedIds.includes(id)}
        onChange={event => onChange(event.target.checked ? [...selectedIds, id] : selectedIds.filter(value => value !== id))} />
      <span>{label}</span>
    </label>;
  }

  return <fieldset className="um-patrol-robots um-wide">
    <legend>Robot được phép tuần tra</legend>
    {failed ? <div role="alert">Chưa tải được danh sách robot. <button type="button" onClick={() => setRevision(n => n + 1)}>Thử lại</button></div>
      : robots === null ? <p role="status">Đang tải danh sách robot…</p>
      : choices.length || unavailableIds.length ? <div className="um-patrol-options">
        {choices.map(robot => option(robot.robotId, [robot.robotName, robot.robotCode !== robot.robotName && robot.robotCode].filter(Boolean).join(' · ') || robot.robotId))}
        {unavailableIds.map(id => option(id, `Robot ngoài danh sách tuần tra · ${id}`))}
      </div> : <p>Chưa có robot tuần tra.</p>}
  </fieldset>;
}
