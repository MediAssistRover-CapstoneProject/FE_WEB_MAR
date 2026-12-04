import { useEffect, useId, useRef } from 'react';
import { parseJson, ZONE_CATEGORIES } from '../../../features/facility/facilityContract.js';
import { zoneColors } from '../../../features/facility/mapZones.js';
import './zoneFields.css';

const typeHelp = {
  KEEP_OUT: 'Vùng cấm có hiệu lực khi bộ điều hướng trên robot hỗ trợ quy tắc này.',
  SPEED: 'Robot áp dụng giới hạn tốc độ khi bộ điều hướng hỗ trợ quy tắc này.',
  NO_STOP: 'Bản đồ lưu quy tắc này. Bộ điều hướng hiện tại chưa hỗ trợ vùng không dừng.',
};
const areaFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

function Field({ label, children, ...props }) {
  return <label className="ls-field zf-field">
    <span>{label}</span>
    {children || <input aria-label={label} {...props} />}
  </label>;
}

function incompletePolygonIssue(value) {
  if (!value?.trim()) return '';
  try {
    const polygon = parseJson(value, 'Tọa độ vùng');
    if (Array.isArray(polygon?.points) && polygon.points.length === 0) return '';
    return 'Nhập thuộc tính "points" gồm các cặp số [x, y] theo mét.';
  } catch (error) {
    return error.message;
  }
}

function cameraJsonIssue(value) {
  try {
    parseJson(value, 'ROI camera');
    return '';
  } catch (error) {
    return error.message;
  }
}

export default function ZoneFields({ zone, setZone, code, points, area, ready, floorIssue, coordinatesRef, onManualFocus, boundaryAction }) {
  const id = useId();
  const roiRef = useRef(null);
  const roiIssue = cameraJsonIssue(zone.cameraRoiJson);
  useEffect(() => { roiRef.current?.setCustomValidity(roiIssue); }, [roiIssue]);

  const set = (key, value) => setZone(current => ({ ...current, [key]: value }));
  const issue = floorIssue || (!points.length && incompletePolygonIssue(zone.polygonJson));
  let boundaryText = 'Chọn ít nhất 3 góc trên phần sàn trắng của bản đồ.';
  if (ready) boundaryText = `${points.length} đỉnh · ${areaFormat.format(area)} m²`;
  else if (points.length === 1 || points.length === 2) boundaryText = `Đã chọn ${points.length} đỉnh · Cần thêm ít nhất ${3 - points.length} đỉnh.`;

  return <div className="zf-fields">
    <Field label="Tên vùng" required maxLength={160} placeholder="VD: Sảnh thang máy"
      value={zone.zoneName} onChange={event => set('zoneName', event.target.value)} />
    <div className="zf-field-group">
      <Field label="Loại vùng">
        <select aria-label="Loại vùng" aria-describedby={id + '-type'} value={zone.zoneType} onChange={event => set('zoneType', event.target.value)}>
          {Object.entries(ZONE_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
      <p className="zf-help zf-type-help" id={id + '-type'}><i style={{ background: zoneColors[zone.zoneType] }} />{typeHelp[zone.zoneType]}</p>
    </div>
    {zone.zoneType === 'SPEED' && <div className="zf-field-group">
      <Field label="Giới hạn tốc độ (m/s)" required type="number" min="0.000001" max="0.8" step="any"
        aria-describedby={id + '-speed'} value={zone.speedLimitMps ?? ''} placeholder="0.3"
        onChange={event => set('speedLimitMps', event.target.value)} />
      <small className="zf-help" id={id + '-speed'}>Lớn hơn 0 và tối đa 0,8 m/s, tùy giới hạn của robot.</small>
    </div>}

    <div className={'zf-boundary' + (issue ? ' has-issue' : ready ? ' is-ready' : '')}>
      <div className="zf-boundary-heading"><strong>Ranh giới vùng</strong>{boundaryAction}</div>
      <p id={id + '-boundary'} aria-live="polite">{issue || boundaryText}</p>
      <details ref={coordinatesRef} className="zf-manual">
        <summary>Nhập tọa độ thủ công</summary>
        <div className="zf-detail-body">
          <Field label="Tọa độ vùng (mét)">
            <textarea aria-label="Tọa độ vùng (mét)" rows={4} spellCheck={false} aria-invalid={!!issue} aria-describedby={id + '-boundary ' + id + '-format'}
              value={zone.polygonJson} onFocus={onManualFocus} onChange={event => set('polygonJson', event.target.value)} />
          </Field>
          <small className="zf-help" id={id + '-format'}>Ví dụ <code>{'{"points":[[0,0],[2,0],[2,2]]}'}</code></small>
        </div>
      </details>
    </div>

    <details className="zf-options">
      <summary>Cài đặt nâng cao</summary>
      <div className="zf-detail-body">
        <div className="zf-field-group">
          <Field label="Mã vùng" maxLength={64} placeholder={code} aria-describedby={id + '-code'}
            value={zone.zoneCode || ''} onChange={event => set('zoneCode', event.target.value)} />
          <small className="zf-help" id={id + '-code'}>Để trống để tạo mã tự động.</small>
        </div>
        <Field label="Mô tả" value={zone.description || ''} onChange={event => set('description', event.target.value)} />
        <div className="zf-checks">
          {!zone.zoneId && <label><input type="checkbox" checked={!!zone.active} onChange={event => set('active', event.target.checked)} /> Vùng hoạt động</label>}
          <label><input type="checkbox" checked={!!zone.publicVisible} onChange={event => set('publicVisible', event.target.checked)} /> Hiển thị công khai</label>
        </div>
        <details className="zf-options">
          <summary>Camera và thông số bổ sung</summary>
          <div className="zf-detail-body">
            {zone.zoneType !== 'SPEED' && zone.speedLimitMps !== '' && zone.speedLimitMps != null &&
              <Field label="Giới hạn tốc độ đã lưu (m/s)" type="number" min="0.000001" step="any"
                value={zone.speedLimitMps} onChange={event => set('speedLimitMps', event.target.value)} />}
            <div className="zf-number-pair">
              <Field label="Sức chứa (người)" type="number" min="0" step="1" value={zone.capacityLimit ?? ''}
                onChange={event => set('capacityLimit', event.target.value)} />
              <Field label="Diện tích hiệu chuẩn (m²)" type="number" min="0.000001" step="any" value={zone.calibratedAreaM2 ?? ''}
                onChange={event => set('calibratedAreaM2', event.target.value)} />
            </div>
            <Field label="Nguồn camera" maxLength={255} value={zone.cameraSourceRef || ''}
              onChange={event => set('cameraSourceRef', event.target.value)} />
            <div className="zf-field-group">
              <Field label="ROI camera (JSON tùy chọn)">
                <textarea aria-label="ROI camera (JSON tùy chọn)" rows={3} spellCheck={false} ref={roiRef} aria-invalid={!!roiIssue}
                  aria-describedby={roiIssue ? id + '-roi' : undefined} value={zone.cameraRoiJson || ''}
                  onChange={event => set('cameraRoiJson', event.target.value)} />
              </Field>
              {roiIssue && <small id={id + '-roi'} className="zf-error">{roiIssue}</small>}
            </div>
          </div>
        </details>
      </div>
    </details>
  </div>;
}
