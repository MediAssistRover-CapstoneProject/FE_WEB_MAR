import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { featureNames, presentationFeatureKind } from '../../../features/facility/mapPresentation.js';
import MapPresentationCanvas from './MapPresentationCanvas.jsx';
import MapRotationControls from './MapRotationControls.jsx';
import { isVisibleMapFeature } from '../../../features/facility/mapPresentationView.js';
import { roomColorsFor } from '../../../features/facility/roomAppearance.js';
import { groupMatchesRoom } from '../../../features/facility/roomEditing.js';
import RoomDepartmentSelect from '../facility/RoomDepartmentSelect.jsx';
import RoomTypeSelect from '../facility/RoomTypeSelect.jsx';
import RoomSosNotice from '../facility/RoomSosNotice.jsx';

const tools = [
  ['select', 'Chọn', 'V', 'Kéo tên phòng để đặt lại chữ. Kéo nền phòng để di chuyển cả phòng.'],
  ['pan', 'Kéo map', 'H', 'Kéo bản đồ'],
  ['ROOM', 'Phòng', 'R', 'Kéo chuột để vẽ phòng'],
  ['polygon', 'Đa giác', 'P', 'Bấm từng đỉnh, Enter để hoàn tất'],
  ['WALL', 'Tường', 'W', 'Bấm lần lượt các góc để nối tường, Enter kết thúc'],
  ['CHARGER', 'Trạm sạc', 'C', 'Bấm vào bản đồ để đặt trạm sạc'],
];
export const toolShortcuts = new Map(tools.map(([id, , key]) => [key.toLowerCase(), id]));
const paths = {
  select: 'M5 3 19 13l-7 1-3 7Z', pan: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  ROOM: 'M4 4h16v16H4ZM4 9h16', polygon: 'm12 3 9 7-4 11H7L3 10Z',
  WALL: 'm4 20 16-16M4 14l6 6M9 9l6 6M14 4l6 6',
  trace: 'M3 20V9h7v6h10M15 2l1.5 3.5L20 7l-3.5 1.5L15 12l-1.5-3.5L10 7l3.5-1.5Z',
  LABEL: 'M4 5h16M12 5v15M8 20h8',
  CHARGER: 'M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M3 21h18M13 6l-4 6h5l-3 5',
};
function ToolIcon({ name }) { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>; }

export default function MapPresentationWorkspace(props) {
  const { entry, document, selected, selectedId, setSelectedId, tool, setTool, points, setPoints,
    busy, saving, dirty, locked, preview, setPreview, opacity, setOpacity, endpoints, rooms, imageUrl, imageError,
    traceWalls, tracingWalls, hasScanImage, destinationGroups, groupsLoadFailed, retryGroups,
    zones, zoneLoadFailed, retryZones,
    error, notice, history, future, undo, redo, action, discardReload, update, change,
    finish, zoom, view, setView, svgRef, pointerDown, pointerMove, pointerUp, pointerLeave, featureDown, roomLabelKeyDown,
    pointerCancel, expanded, setExpanded, spacePanning, showEndpoints, setShowEndpoints, duplicateSelected,
    rotation, rotate, beginRotation, endRotation, fitBounds, contentRef, showGrid, setShowGrid, autoRotation,
    snapEnabled, setSnapEnabled, drawingAssist, drawingPreview, removeSelected,
  } = props;
  const [showZones, setShowZones] = useState(true);
  const roomFeature = selected?.type === 'ROOM';
  const canMoveLabel = tool === 'select' && !spacePanning && !locked && !preview;
  const selectedKind = selected && presentationFeatureKind(selected);
  const chargerFeature = selectedKind === 'CHARGER';
  const linkableEndpoints = endpoints.filter(endpoint => endpoint.active && endpoint.accessible
    && (!chargerFeature || endpoint.endpointType === 'CHARGER')
    && (!roomFeature || !endpoint.roomId || endpoint.roomId === selected.roomId));
  const linkableGroups = roomFeature ? destinationGroups.filter(group => groupMatchesRoom(group, selected.roomId)) : [];
  const selectedGroup = linkableGroups.find(group => group.endpointGroupId === selected?.endpointGroupId);
  const roomColors = roomColorsFor(document.features);
  const selectedRoomColor = roomFeature && roomColors[selected.id];
  const layers = document.features.filter(isVisibleMapFeature).reverse();
  const previewDrawing = preview && layers.some(feature => feature.type === 'WALL' || feature.type === 'ROOM');
  const scanOpacity = previewDrawing ? 0 : opacity;
  const activeTool = tool === 'align' ? ['align', 'Căn theo tường', '', points.length ? 'Chọn điểm thứ hai trên cùng đoạn tường để căn ngang/dọc.' : 'Bấm hai điểm cách xa nhau trên một đoạn tường thẳng.'] : tool === 'WALL' ? ['WALL', 'Tường liên tục', 'W', points.length ? 'Bấm góc tiếp theo để nối tường. Enter kết thúc, Esc thoát.' : 'Bấm điểm đầu, sau đó bấm lần lượt các góc. Giữ Shift để khóa ngang/dọc.'] : tools.find(t => t[0] === tool);
  const baseFont = Math.max(.05, Math.min(5, Math.min(entry.source.widthM, entry.source.heightM) / 35));
  const chooseTool = id => { setTool(id); setPoints([]); };
  const zoomPercent = Math.round(fitBounds.width / (view?.width || fitBounds.width) * 100);
  const chooseRoom = roomId => {
    const room = rooms.find(value => value.roomId === roomId);
    if (!room) { update({ roomId: null, endpointId: null, endpointName: null, endpointGroupId: null, bindRoomFallback: undefined }); return; }
    const endpoint = endpoints.find(value => value.roomId === room.roomId && value.active && value.accessible);
    const currentPoint = endpoints.find(value => value.endpointId === selected.endpointId && !value.roomId && value.active && value.accessible);
    const group = destinationGroups.find(value => value.endpointGroupId === room.defaultEndpointGroupId && groupMatchesRoom(value, room.roomId));
    update({ roomId: room.roomId, roomCode: room.roomCode, roomName: room.roomName, label: room.roomName,
      roomType: room.roomType, departmentCode: room.departmentCode || '', roomDescription: room.description || '',
      roomPublicVisible: room.publicVisible !== false, endpointId: group ? null : endpoint?.endpointId || currentPoint?.endpointId || null,
      endpointGroupId: group?.endpointGroupId || null, endpointName: null, bindRoomFallback: undefined });
  };
  const chooseDestination = value => {
    const groupId = value.startsWith('group:') ? value.slice('group:'.length) : null;
    const group = linkableGroups.find(group => group.endpointGroupId === groupId);
    update({ endpointId: groupId ? null : value || null, endpointGroupId: groupId, endpointName: null,
      bindRoomFallback: group?.fallbackPair || undefined });
  };
  const hasPublished = !!entry.published && !entry.sourceChanged;
  const applied = hasPublished && !dirty && entry.revision === entry.publishedRevision;
  return <div className={`mp-editor${expanded ? ' is-expanded' : ''}`}>
    <header className="mp-heading">
      <div><span className="mp-eyebrow">CHỈNH GIAO DIỆN BẢN ĐỒ</span><h3>Biến map đã quét thành sơ đồ dễ đọc</h3><p>{applied ? 'Vận hành dùng bản đã áp dụng khi bản đồ đang hoạt động.' : 'Bấm Áp dụng bản đồ để đưa bản vẽ này sang Vận hành.'}</p></div>
      <div className="mp-actions">
        <span className={'mp-badge ' + (applied ? 'is-published' : '')}><i />{dirty ? 'Có thay đổi chưa lưu' : applied ? 'Đã áp dụng' : 'Bản nháp chưa áp dụng'}</span>
        <button className="mp-button" disabled={busy} onClick={discardReload} title="Tải lại từ máy chủ">Tải lại</button>
        <button className="mp-button" disabled={locked || !dirty && !!entry.revision} onClick={() => action('save')} title="Ctrl + S">Lưu nháp</button>
        <button className="mp-button is-primary" disabled={locked || !layers.length && rotation === 0 && !entry.published} onClick={() => action('publish')}>{saving ? 'Đang lưu…' : 'Áp dụng bản đồ'}</button>
        {hasPublished && <Link className="mp-button" to={`/admin/live-operations?mapId=${encodeURIComponent(entry.source.mapId)}#live-map`} target="_blank" rel="noopener">{applied ? 'Xem ở Vận hành ↗' : 'Xem bản đã áp dụng ↗'}</Link>}
      </div>
    </header>
    {error && <p className="mp-error" role="alert">{error}</p>}{notice && <p className="mp-notice" role="status">{notice}</p>}
    {zoneLoadFailed && <div className="mp-error" role="alert">Không tải được các vùng của bản đồ. <button type="button" className="mp-button" onClick={retryZones}>Tải lại vùng</button></div>}
    {!!props.removedRooms?.length && <p className="mp-notice" role="note">Có {props.removedRooms.length} phòng bị xóa khỏi bản vẽ: {props.removedRooms.map(room => room.roomName || room.label || room.roomCode).join(', ')}. Khi Áp dụng bản đồ, các điểm đến của phòng trên map này sẽ ngừng sử dụng; phòng ngừng hoạt động nếu không còn dùng trên map khác. Lưu nháp chưa thay đổi trạng thái phòng.</p>}
    {entry.sourceChanged && <p className="mp-error" role="alert">Map gốc đã thay đổi. Chọn đúng phiên bản map trong thư viện để tiếp tục.</p>}
    <div className="mp-toolbar" role="toolbar" aria-label="Công cụ chỉnh bản đồ">
      <div className="mp-tool-list">{tools.map(([id, label, shortcut, hint], index) => <Fragment key={id}>
        <button className={index === 2 ? 'mp-tool-divider' : ''} type="button" aria-label={`${id === 'CHARGER' ? 'Đặt trạm sạc' : id === 'select' || id === 'pan' ? label : 'Vẽ ' + label.toLowerCase()} (${shortcut})`} title={`${hint} · ${shortcut}`} aria-pressed={tool === id} disabled={locked || preview} onClick={() => chooseTool(id)}><ToolIcon name={id} /><span>{label}</span><kbd>{shortcut}</kbd></button>
        {id === 'WALL' && <button type="button" disabled={locked || preview || !hasScanImage} onClick={traceWalls} aria-busy={tracingWalls} title="Vẽ tường theo các nét đen trên bản quét"><ToolIcon name="trace" /><span>{tracingWalls ? 'Đang vẽ tường…' : 'Tự vẽ tường'}</span></button>}
      </Fragment>)}</div>
      <button className={'mp-button mp-preview-button' + (preview ? ' is-active' : '')} role="checkbox" aria-checked={preview} aria-label="Xem bản đẹp" disabled={tracingWalls} onClick={() => { setPreview(!preview); setPoints([]); }}><span aria-hidden="true">◉</span>{preview ? 'Đang xem trước' : 'Xem trước'}</button>
    </div>
    <div className="mp-workspace">
      <section className={'mp-stage' + (tool === 'pan' || spacePanning ? ' is-panning' : '')}>
        <div className="mp-stage-bar">
          <div className="mp-history"><button aria-label="↶ Hoàn tác" title="Hoàn tác · Ctrl + Z" disabled={!history.length || locked || preview} onClick={undo}>↶ <span>Hoàn tác</span></button><button aria-label="↷ Làm lại" title="Làm lại · Ctrl + Shift + Z" disabled={!future.length || locked || preview} onClick={redo}>↷ <span>Làm lại</span></button></div>
          <div className="mp-zoom"><button aria-label="Thu nhỏ bản đồ" title="Thu nhỏ" onClick={() => zoom(1.3)}>−</button><span className="mp-zoom-value">{zoomPercent}%</span><button aria-label="Phóng to bản đồ" title="Phóng to" onClick={() => zoom(1 / 1.3)}>+</button><button onClick={() => setView(null)}>Vừa khung</button><button aria-label={expanded ? 'Thu gọn vùng vẽ' : 'Mở rộng vùng vẽ'} title={expanded ? 'Thu gọn' : 'Mở rộng vùng vẽ'} onClick={() => setExpanded(!expanded)}>{expanded ? '↙' : '⛶'}</button></div>
        </div>
        <MapRotationControls rotation={rotation} rotate={rotate} beginRotation={beginRotation} endRotation={endRotation} disabled={locked || preview} aligning={tool === 'align'} onAlign={() => chooseTool(tool === 'align' ? 'select' : 'align')} showGrid={showGrid} setShowGrid={setShowGrid} autoRotation={autoRotation}/>
        <div className="mp-tool-hint"><span className="mp-tool-dot" /><strong>{spacePanning ? 'Kéo bản đồ' : preview ? 'Xem trước bản đồ' : activeTool?.[1]}</strong><span>{spacePanning ? 'Thả Space để trở lại công cụ trước.' : preview ? 'Bỏ chọn Xem trước để tiếp tục chỉnh sửa.' : activeTool?.[3]}</span></div>
        {imageError && <p className="mp-error">Không tải được ảnh nền: {imageError}</p>}
        <div className="mp-scroll"><MapPresentationCanvas source={entry.source} document={document} imageUrl={imageUrl} opacity={scanOpacity} endpoints={showEndpoints ? endpoints : []} endpointSpan={Math.max(fitBounds.width, fitBounds.height)} labelsAboveOverlays
          zones={showZones ? zones : []} selectedId={selectedId} preview={preview} points={points} drawingTool={tool} drawingAssist={drawingAssist} drawingPreview={drawingPreview} svgRef={svgRef} contentRef={contentRef} showGrid={showGrid} viewBox={view ? `${view.x} ${view.y} ${view.width} ${view.height}` : undefined}
          onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerLeave={pointerLeave} onPointerCancel={pointerCancel}
          onFeatureDown={featureDown} onVertexDown={featureDown}
          onRoomLabelDown={canMoveLabel ? (event, feature) => featureDown(event, feature, 'label') : undefined}
          onRoomLabelFocus={canMoveLabel ? (event, feature) => setSelectedId(feature.id) : undefined}
          onRoomLabelKeyDown={canMoveLabel ? roomLabelKeyDown : undefined}/></div>
        {points.length > 0 && <div className="mp-drawing"><span>{tool === 'polygon' ? `${points.length} đỉnh đã chọn` : tool === 'WALL' ? 'Tiếp tục nối tường' : tool === 'align' ? 'Chọn điểm thứ hai trên tường' : 'Chọn điểm tiếp theo'}</span>{tool === 'polygon' && <button className="mp-button is-primary" disabled={points.length < 3} onClick={finish}>Hoàn tất vùng ↵</button>}{tool === 'WALL' && <button className="mp-button is-primary" aria-label="Kết thúc tường" onClick={finish}>Kết thúc tường ↵</button>}<button className="mp-button" onClick={pointerCancel}>Hủy <kbd>Esc</kbd></button></div>}
        <footer className="mp-map-controls">
          <label>Map gốc<input aria-label="Độ mờ map gốc" type="range" min="0" max="1" step=".05" value={scanOpacity} disabled={previewDrawing} onChange={e => setOpacity(Number(e.target.value))} /><span>{Math.round(scanOpacity * 100)}%</span></label>
          <label className="mp-toggle mp-snap-toggle" title="Bắt dính vào góc và cạnh đã vẽ; giữ Alt để kéo tự do"><input type="checkbox" aria-label="Bắt dính" checked={!!snapEnabled} disabled={locked || preview} onChange={e => setSnapEnabled(e.target.checked)} />Bắt dính</label>
          <label className="mp-toggle" title="Hiện các vùng đã lưu ở bước Vùng"><input type="checkbox" checked={showZones} onChange={e => setShowZones(e.target.checked)} />Vùng</label>
          <label className="mp-toggle" title="Hiện điểm đích để đối chiếu vị trí."><input type="checkbox" checked={showEndpoints} onChange={e => setShowEndpoints(e.target.checked)} />Điểm đích</label>
          <span className="mp-map-size">{entry.source.widthM.toFixed(2)} × {entry.source.heightM.toFixed(2)} m</span>
        </footer>
        <div className="mp-shortcut-hint"><span>Cuộn chuột để zoom</span><span><kbd>Space</kbd> + kéo map</span><span><kbd>Shift</kbd> khóa ngang/dọc</span><span><kbd>Alt</kbd> bỏ bắt dính</span><span><kbd>Esc</kbd> thoát nét vẽ</span></div>
      </section>
      <aside className="mp-inspector">
        <header className="mp-panel-heading"><strong>{selected ? 'Chỉnh đối tượng' : 'Thuộc tính'}</strong><span>{selected ? featureNames[selectedKind] : 'Chưa chọn'}</span></header>
        <div className="mp-properties">{selected ? <fieldset disabled={locked || preview}>
          {!roomFeature && <label className="mp-field">Tên hiển thị<input placeholder={chargerFeature ? 'Ví dụ: Trạm sạc tầng 1' : 'Ví dụ: Phòng khám 01'} maxLength={120} value={selected.label} onChange={e => update({ label: e.target.value })} /></label>}
          {roomFeature && <div className="mp-room-catalog">
            <p>Thông tin này được đồng bộ vào danh sách phòng khi bấm <strong>Áp dụng bản đồ</strong>.</p>
            <label className="mp-field">Phòng trong database<select value={selected.roomId || ''} onChange={e => chooseRoom(e.target.value)}><option value="">Tạo phòng mới khi áp dụng</option>{rooms.map(room => <option key={room.roomId} value={room.roomId}>{room.roomCode} — {room.roomName}</option>)}</select></label>
            <label className="mp-field">Mã phòng *<input maxLength={64} placeholder="ROOM_01" value={selected.roomCode || ''} onChange={e => update({ roomCode: e.target.value.toUpperCase() })} /></label>
            <label className="mp-field">Tên phòng *<input maxLength={160} placeholder="Phòng khám 01" value={selected.roomName ?? selected.label} onChange={e => update({ roomName: e.target.value, label: e.target.value })} /></label>
            <label className="mp-field">Loại phòng *<RoomTypeSelect required value={selected.roomType || ''} onChange={roomType => update({ roomType })} /></label>
            <RoomSosNotice type={selected.roomType} previousType={rooms.find(room => room.roomId === selected.roomId)?.roomType} map />
            <label className="mp-field">Mã khoa<RoomDepartmentSelect value={selected.departmentCode || ''} onChange={departmentCode => update({ departmentCode })} /></label>
            <label className="mp-field">Mô tả<textarea rows="3" value={selected.roomDescription || ''} onChange={e => update({ roomDescription: e.target.value })} /></label>
            <label className="mp-room-public"><input type="checkbox" checked={selected.roomPublicVisible !== false} onChange={e => update({ roomPublicVisible: e.target.checked })} />Hiển thị phòng trong thông tin bệnh viện</label>
          </div>}
          {roomFeature && <div className="mp-room-note"><span className="mp-room-sample" style={{ backgroundColor: `${selectedRoomColor}18`, borderColor: selectedRoomColor }} /><div><strong>Nền màu nhạt, viền mảnh</strong><p>Màu riêng giúp phân biệt các phòng cạnh nhau, vẫn thấy rõ map bên dưới.</p></div></div>}
          <label className="mp-field mp-color-field">{roomFeature ? 'Màu phòng' : 'Màu hiển thị'}<input type="color" value={roomFeature ? selectedRoomColor : selected.color} onChange={e => update({ color: e.target.value })} /></label>
          <div className="mp-field"><span>Cỡ nhãn</span><div className="mp-segmented">{[['Nhỏ', .7], ['Vừa', 1], ['Lớn', 1.5]].map(([name, factor]) => { const size = Math.min(5, Math.max(.05, Math.round(baseFont * factor * 100) / 100)); return <button key={name} aria-pressed={Math.abs(selected.fontSizeM - size) < .005} onClick={() => update({ fontSizeM: size })}>{name}</button>; })}</div></div>
          {roomFeature && selected.labelPosition && <button type="button" className="mp-button" onClick={() => update({ labelPosition: null })}>Đặt lại vị trí tên phòng</button>}
          {roomFeature ? <div className="mp-room-destination">
            <label className="mp-field">Điểm đến của phòng *
              <select value={selected.endpointGroupId ? `group:${selected.endpointGroupId}` : selected.endpointId || ''} onChange={e => chooseDestination(e.target.value)}>
                <option value="">Chọn điểm hoặc nhóm điểm</option>
                {selected.endpointGroupId && !selectedGroup && <option disabled value={`group:${selected.endpointGroupId}`}>Nhóm đã chọn hiện không khả dụng</option>}
                {linkableGroups.length > 0 && <optgroup label="Nhóm điểm đích">{linkableGroups.map(group =>
                  <option key={group.endpointGroupId} value={`group:${group.endpointGroupId}`}>{group.groupName} · {group.points.length} điểm</option>)}</optgroup>}
                {linkableEndpoints.length > 0 && <optgroup label="Điểm đích riêng lẻ">{linkableEndpoints.map(point =>
                  <option key={point.endpointId} value={point.endpointId}>{point.endpointName}</option>)}</optgroup>}
              </select>
            </label>
            {selectedGroup?.fallbackPair ? <>
              <dl className="mp-room-pair">
                <div><dt>Điểm chính</dt><dd>{selectedGroup.points[0].endpointName || selectedGroup.points[0].endpointCode}</dd></div>
                <div><dt>Điểm dự phòng</dt><dd>{selectedGroup.points[1].endpointName || selectedGroup.points[1].endpointCode}</dd></div>
              </dl>
              {selectedGroup.roomId ? <p className="mp-field-label">Nhóm đã gắn trực tiếp với phòng này.</p>
                : <label className="mp-room-public mp-bind-room-pair">
                  <input type="checkbox" checked={!!selected.bindRoomFallback} onChange={event => update({ bindRoomFallback: event.target.checked || undefined })}/>
                  Gắn nhóm và hai điểm vào phòng khi áp dụng
                </label>}
            </> : selectedGroup && <p className="mp-field-label">Điểm trong nhóm: {selectedGroup.points.map(point => point.endpointName || point.endpointCode).join(', ')}</p>}
            {groupsLoadFailed ? <button type="button" className="mp-button" onClick={retryGroups}>Tải lại nhóm điểm</button>
              : <Link to={`/admin/map?mapId=${encodeURIComponent(entry.source.mapId)}&stage=endpoint&endpointTab=group`} target="_blank" rel="noopener">Quản lý nhóm điểm của bản đồ ↗</Link>}
          </div> : <label className="mp-field">{chargerFeature ? 'Điểm sạc liên kết' : 'Gắn điểm đích thật'}<select value={selected.endpointId || ''} onChange={e => update({ endpointId: e.target.value || null })}><option value="">Không gắn điểm</option>{linkableEndpoints.map(e => <option key={e.endpointId} value={e.endpointId}>{e.endpointName}</option>)}</select></label>}
          <details className="mp-advanced"><summary>Tùy chỉnh nâng cao</summary><label className="mp-field">Cỡ chữ (m)<input type="number" min=".05" max="5" step=".01" value={selected.fontSizeM} onChange={e => update({ fontSizeM: Number(e.target.value) })} /></label>{!roomFeature && !chargerFeature && <label className="mp-field">Độ dày nét (m)<input type="number" min=".01" max="2" step=".01" value={selected.lineWidthM} onChange={e => update({ lineWidthM: Number(e.target.value) })} /></label>}<p className="mp-field-label">Tọa độ đỉnh (m)</p>{selected.points.map((point, index) => <div className="mp-coordinate" key={index}><small>{index + 1}</small>{['x', 'y'].map(axis => <label key={axis}><span>{axis.toUpperCase()}</span><input aria-label={`Đỉnh ${index + 1} ${axis}`} type="number" step=".01" min="0" max={axis === 'x' ? entry.source.widthM : entry.source.heightM} value={point[axis]} onChange={e => update({ points: selected.points.map((v, i) => i === index ? { ...v, [axis]: Number(e.target.value) } : v) })} /></label>)}</div>)}<div className="mp-layer-order"><button onClick={() => change({ ...document, features: [selected, ...document.features.filter(f => f.id !== selectedId)] })}>Đưa xuống dưới</button><button onClick={() => change({ ...document, features: [...document.features.filter(f => f.id !== selectedId), selected] })}>Đưa lên trên</button></div></details>
          <div className="mp-object-actions"><button onClick={duplicateSelected}>⧉ Nhân bản</button><button className="mp-delete" onClick={removeSelected}>Xóa <kbd>Del</kbd></button></div>
        </fieldset> : <div className="mp-empty-selection"><ToolIcon name="select" /><strong>Chọn đối tượng để chỉnh</strong><p>Bấm lên phòng, tường hoặc tên trong danh sách bên dưới.</p><button className="mp-button" disabled={locked || preview} onClick={() => chooseTool('ROOM')}>+ Vẽ phòng <kbd>R</kbd></button></div>}</div>
        <div className="mp-panel-heading mp-layers-heading"><strong>Đối tượng trên map</strong><span>{layers.length}</span></div>
        <div className="mp-layers">{layers.length ? layers.map(feature => {
          const kind = presentationFeatureKind(feature);
          return <button key={feature.id} aria-pressed={selectedId === feature.id} onClick={() => { setSelectedId(feature.id); chooseTool('select'); }}><ToolIcon name={kind} />{kind === 'ROOM' && <span className="mp-layer-swatch" aria-hidden="true" style={{ backgroundColor: roomColors[feature.id] }} />}<span>{feature.label || featureNames[kind]}</span><small>{featureNames[kind]}</small></button>;
        }) : <p>Chưa có đối tượng. Chọn công cụ để bắt đầu vẽ.</p>}</div>
        <details className="mp-map-options"><summary>Tùy chọn bản đồ</summary><label className="mp-field mp-color-field">Màu nền<input type="color" disabled={locked} value={document.backgroundColor} onChange={e => change({ ...document, backgroundColor: e.target.value })} /></label>{entry.published && <button className="mp-unpublish" disabled={busy} onClick={() => action('unpublish')}>Ngừng xuất bản</button>}</details>
      </aside>
    </div>
  </div>;
}
