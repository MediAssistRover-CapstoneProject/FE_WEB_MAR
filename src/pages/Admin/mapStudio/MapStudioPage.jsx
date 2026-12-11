import { confirmAction } from '../../../shared/ui/appDialog.js';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { vi } from '../../../shared/i18n/vi.js';
import WorkspaceTabs from '../../../shared/ui/WorkspaceTabs.jsx';
import LiveMapping from '../robotOperations/LiveMapping.jsx';
import FacilityCatalogEditor from './FacilityCatalogEditor.jsx';
import SavedMapLibrary from './SavedMapLibrary.jsx';
import MapPresentationEditor from './MapPresentationEditor.jsx';
import '../../../features/maps/components/mapWorkspace.css';

export const workflow=[['scan','Scan'],['zone','Zone'],['endpoint','Endpoint'],['presentation','Chỉnh giao diện']];

function Button({children,tone='',...props}) {
  return <button type="button" {...props} className={'ls-btn '+tone}>{children}</button>;
}

export default function MapStudioPage({initialStage='scan'}) {
  const navigate=useNavigate();
  const [params, setParams] = useSearchParams();
  const stageParam=params.get('stage');
  const requestedStage=stageParam||initialStage;
  const [mapId,setMapId]=useState(()=>new URLSearchParams(window.location.search).get('mapId')||'');
  const [stage,setStage]=useState(()=>mapId?(workflow.some(([id])=>id===stageParam)?stageParam:'endpoint'):workflow.some(([id])=>id===requestedStage)?requestedStage:'scan');
  const [showLibrary,setShowLibrary]=useState(()=>!mapId&&stage==='scan'&&new URLSearchParams(window.location.search).get('stage')!=='scan');
  const [copyNotice,setCopyNotice]=useState('');
  const [presentationDirty,setPresentationDirty]=useState(false);
  const selectEndpointTab = tab => {
    const next = new URLSearchParams(params);
    next.set('mapId', mapId);
    next.set('stage', 'endpoint');
    if (tab === 'group') next.set('endpointTab', 'group');
    else next.delete('endpointTab');
    setParams(next, { replace: true });
  };
  const canLeave=async()=>!presentationDirty||await confirmAction('Bản đồ còn chỉnh sửa chưa lưu. Bỏ thay đổi và rời trang chỉnh sửa?');
  const openLibrary=async()=>{if(await canLeave())setShowLibrary(true);};
  const switchStage=async target=>{if(target===stage||await canLeave()){setStage(target);navigate('/admin/map?'+new URLSearchParams({...(mapId?{mapId}:{}),stage:target}),{replace:true});}};
  const index=workflow.findIndex(([id])=>id===stage);
  const openMap=(id,target)=>{
    setMapId(id);
    setStage(target);
    setShowLibrary(false);
    navigate('/admin/map?'+new URLSearchParams({mapId:id,stage:target}),{replace:true});
  };
  const mapDeleted=ids=>{
    if(!ids.includes(mapId))return;
    setMapId('');
    setStage('scan');
    setPresentationDirty(false);
    setCopyNotice('');
    navigate('/admin/map',{replace:true});
  };

  if(showLibrary)return <section className="ls-studio">
    <header className="ls-heading">
      <div><h2>Thư viện bản đồ</h2><p>Quản lý bản đồ đã quét, thiết lập vùng và điểm đích cho robot.</p></div>
      <div className="ls-actions">
        {stage!=='scan'&&<Button onClick={()=>setShowLibrary(false)}>← Quay lại bản đồ đang chỉnh</Button>}
        <Button tone="primary" onClick={()=>{setStage('scan');setShowLibrary(false);navigate('/admin/map?stage=scan');}}>Quét map mới</Button>
      </div>
    </header>
    <SavedMapLibrary onOpen={openMap} onDeleted={mapDeleted} initialMapId={mapId}/>
  </section>;

  const stages = <WorkspaceTabs label={vi('Map Studio stages')} active={stage} onSelect={switchStage}
    items={workflow.map(([id,label],i)=>({id,label:`${i+1}. ${vi(label)}`}))}/>;
  if (stage === 'presentation') {
    const stageNavigation = <div className="mp-stage-navigation">
      {stages}
      <Button onClick={openLibrary}>← Thư viện bản đồ</Button>
    </div>;
    return <section className="ls-studio ls-presentation-studio">
      <MapPresentationEditor key={mapId} mapId={mapId} onOpenLibrary={openLibrary}
        onDirtyChange={setPresentationDirty} stageNavigation={stageNavigation}/>
    </section>;
  }

  return <section className={'ls-studio' + (stage === 'scan' ? ' ls-scan-studio' : '')}>
    <header className="ls-heading">
      <div>
        <h2>{stage==='scan'?'Quét bản đồ':vi(workflow[index][1])}</h2>
        <p>{stage==='scan'?'Quét không gian để tạo bản đồ cho robot.':stage==='zone'?'Thiết lập vùng di chuyển trên bản đồ đã chọn.':'Đặt vị trí và hướng đến của robot trên bản đồ.'}</p>
      </div>
      <div className="ls-actions">
        <Button onClick={openLibrary}>← Thư viện bản đồ</Button>
        {stage==='scan'&&<Button onClick={()=>navigate('/admin/system-settings')}>Kết nối robot ↗</Button>}
        {stage==='zone'&&<Button onClick={()=>switchStage('endpoint')}>Tiếp tục: Điểm đích →</Button>}
      </div>
    </header>
    <div className="ls-stage-nav">{stages}</div>
    {copyNotice&&<p className="ls-notice" role="status">{copyNotice}</p>}
    {stage==='scan'
      ? <LiveMapping embedded onMapSaved={id=>openMap(id,'zone')}/>
      : <FacilityCatalogEditor key={mapId||'catalog'} stage={stage} initialMapId={mapId} onMapChange={setMapId}
        endpointTab={params.get('endpointTab') === 'group' ? 'group' : 'point'} onEndpointTabChange={selectEndpointTab}
        onOpenLibrary={()=>setShowLibrary(true)} onMapCopied={id=>{setCopyNotice('Đã mở bản đồ tương thích dẫn đường. BE giữ nguyên bản gốc và sao chép điểm đích; kiểm tra lại vùng, nhóm điểm và liên kết phòng trên bản này trước khi kích hoạt.');openMap(id,'zone');}}/>}
  </section>;
}
