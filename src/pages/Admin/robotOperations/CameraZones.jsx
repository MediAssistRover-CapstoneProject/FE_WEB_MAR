import { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal } from 'lucide-react';
import { zoneColors, zoneFillOpacity } from '../../../features/facility/mapZones.js';
import { cameraFields, defaultCalibration, frameWidth, parseCalibration, projectCameraZones } from '../../../features/media/cameraZones.js';
import './cameraZones.css';

const zoneTypes = { KEEP_OUT: 'Vùng cấm', SPEED: 'Giới hạn tốc độ', NO_STOP: 'Không dừng' };

function readCalibration(key) {
  try { return parseCalibration(JSON.parse(localStorage.getItem(key))) || defaultCalibration; }
  catch { return defaultCalibration; }
}

function ZoneOverlay({ zones, frameHeight }) {
  const hatch = useId();
  // The SVG and video both centre and contain their intrinsic frame, including in fullscreen.
  return <svg className="rc-zone-overlay" viewBox={`0 0 ${frameWidth} ${frameHeight}`} preserveAspectRatio="xMidYMid meet">
    <defs>
      <pattern id={hatch} width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
        <rect width="24" height="24" fill={zoneColors.KEEP_OUT} opacity=".24" />
        <rect width="5" height="24" fill="#ff405a" opacity=".65" />
      </pattern>
    </defs>
    {zones.map(({ id, type, color, points }) => <polygon key={id} data-zone-type={type}
      points={points.map(p => p.x + ',' + p.y).join(' ')}
      fill={type === 'KEEP_OUT' ? `url(#${hatch})` : color} fillOpacity={type === 'KEEP_OUT' ? 1 : zoneFillOpacity}
      stroke={color} strokeWidth="2" strokeDasharray="7 4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
  </svg>;
}

export default function CameraZones({ robotId, source, video, layer, live }) {
  const key = 'mar.cameraZones.v1.' + robotId;
  const [saved, setSaved] = useState(() => readCalibration(key));
  const [draft, setDraft] = useState(null);
  const [saveError, setSaveError] = useState(false);
  const [enabled, setEnabled] = useState({ KEEP_OUT: true, SPEED: true, NO_STOP: true });
  const [frameHeight, setFrameHeight] = useState(0);
  const formId = useId();

  useEffect(() => {
    if (!live) return;
    const element = video.current;
    const measure = () => setFrameHeight(element.videoWidth ? frameWidth * element.videoHeight / element.videoWidth : 0);
    measure();
    element.addEventListener('resize', measure);
    return () => element.removeEventListener('resize', measure);
  }, [live, video]);

  const calibration = useMemo(() => draft ? parseCalibration(draft) : saved, [draft, saved]);
  const selected = useMemo(() => source.zones.filter(zone => enabled[zone.type] === true), [source.zones, enabled]);
  const visible = useMemo(() => live ? projectCameraZones(selected, source.pose, calibration, frameHeight) : [],
    [live, selected, source.pose, calibration, frameHeight]);
  const status = !Object.values(enabled).some(Boolean) ? 'Đã ẩn tất cả các vùng.'
    : !calibration ? 'Kiểm tra các thông số hiệu chỉnh.'
    : !live || !frameHeight ? 'Đang chờ hình ảnh trực tiếp.'
    : source.status || (!selected.length ? 'Bản đồ chưa có vùng thuộc loại đã chọn.'
    : !visible.length ? 'Không có vùng đã chọn trong góc nhìn hiện tại.'
    : 'Lớp phủ có thể hiện cả những vùng sau vật cản.');
  const save = event => {
    event.preventDefault();
    if (!calibration) return;
    try {
      localStorage.setItem(key, JSON.stringify(calibration));
      setSaved(calibration);
      setDraft(null);
      setSaveError(false);
    } catch { setSaveError(true); }
  };

  return <div className="rc-zones">
    {visible.length > 0 && createPortal(<ZoneOverlay zones={visible} frameHeight={frameHeight} />, layer)}
    <div className="rc-zone-heading">
      <strong>Vùng trên sàn</strong><span>Ước tính</span>
      <button type="button" aria-expanded={!!draft} aria-controls={formId}
        onClick={() => { setDraft(draft ? null : saved); setSaveError(false); }}>
        <SlidersHorizontal aria-hidden="true" size={14} />Hiệu chỉnh
      </button>
    </div>
    <div className="rc-zone-options" role="group" aria-label="Vùng hiển thị trên camera">
      {Object.entries(zoneTypes).map(([type, label]) => <label key={type}>
        <input type="checkbox" style={{ accentColor: zoneColors[type] }} checked={enabled[type]}
          onChange={event => setEnabled({ ...enabled, [type]: event.target.checked })} />{label}
      </label>)}
    </div>
    <small>{status}</small>
    {draft && <form className="rc-calibration" id={formId} onSubmit={save}>
      <small>Đo độ cao từ sàn đến tâm ống kính và độ lệch từ tâm robot. Dùng số âm nếu camera hướng lên, lệch trái hoặc lùi về sau.</small>
      <div className="rc-calibration-fields">
        {cameraFields.map(({ key, label, min, max }) => <label key={key}>{label}
          <input type="number" required step="any" min={min} max={max} value={draft[key]}
            onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
        </label>)}
      </div>
      <small>Thay đổi được xem trước trên video và chỉ lưu cho robot này trong trình duyệt.</small>
      {saveError && <small role="alert">Không thể lưu. Hãy kiểm tra quyền lưu dữ liệu của trình duyệt.</small>}
      <div className="rc-calibration-buttons">
        <button type="button" onClick={() => setDraft(defaultCalibration)}>Mặc định</button>
        <button type="button" onClick={() => setDraft(null)}>Hủy</button>
        <button type="submit">Lưu hiệu chỉnh</button>
      </div>
    </form>}
  </div>;
}
