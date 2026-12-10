import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '../../../shared/notifications/toast.js';
import { facilityApi as api, allFacilityPages } from '../../../features/facility/facilityApi.js';
import { zonePayload, groupFromApi, groupPayload } from '../../../features/facility/facilityContract.js';
import EndpointGroupEditor from './EndpointGroupEditor.jsx';
import WorkspaceTabs from '../../../shared/ui/WorkspaceTabs.jsx';
import EndpointMapEditor from './EndpointMapEditor.jsx';
import ZoneMapEditor from './ZoneMapEditor.jsx';
import { useNavigate } from 'react-router-dom';
import { dispatchEndpoints, endpointDraftDirty } from '../../../features/facility/mapPublishing.js';
import { saveValidatedEndpoint } from '../../../features/facility/navigationPoint.js';
import { getSession } from '../../../shared/session/session.js';

const zoneDefault={zoneCode:'',zoneName:'',zoneType:'KEEP_OUT',polygonJson:JSON.stringify({points:[]},null,2),speedLimitMps:'',capacityLimit:'',calibratedAreaM2:'',cameraSourceRef:'',cameraRoiJson:'',active:true,publicVisible:false,description:''};
const endpointDefault={endpointCode:'',endpointName:'',endpointType:'WAYPOINT',xM:'',yM:'',yawRad:0,zoneId:'',roomId:'',active:true,accessible:true,publicVisible:false,description:''};
const emptyCatalog={maps:[],zones:[],endpoints:[],groups:[],members:[],rooms:[]};
const jsonString=value=>value==null?'':JSON.stringify(value,null,2);
const zoneForm=value=>({...value,polygonJson:typeof value.polygonJson==='string'?value.polygonJson:jsonString(value.polygonJson),cameraRoiJson:jsonString(value.cameraRoiJson)});

function verifyGroup(group, mapId, id) {
  if (!group?.endpointGroupId || group.mapId !== mapId || (id && group.endpointGroupId !== id)) {
    throw Object.assign(Error('Dữ liệu nhóm điểm trả về không khớp với bản đồ hoặc nhóm đã chọn.'), { uncertain: true });
  }
}

function verifyGroupRoom(group, roomId) {
  if ((group.roomId ?? null) !== roomId) {
    throw Object.assign(Error('Máy chủ trả về nhóm với phòng khác yêu cầu. Tải lại danh sách để kiểm tra.'), { uncertain: true });
  }
}

function groupCreationRouteMissing(error) {
  return error.status === 405 || (error.status === 404 && error.message === 'API endpoint not found');
}

export default function FacilityCatalogEditor({stage, initialMapId = '', onMapChange, onMapCopied, onOpenLibrary, endpointTab: selectedTab, onEndpointTabChange}) {
  const navigate=useNavigate();
  const canManageCatalog=getSession()?.account?.role==='ADMIN';
  const [catalog,setCatalog]=useState(emptyCatalog),[mapId,setMapId]=useState(''),[loadError,setLoadError]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false);
  const [zone,setZone]=useState(null),[endpoint,setEndpoint]=useState(null);
  const [localTab, setLocalTab] = useState('point');
  const endpointTab = selectedTab ?? localTab;
  const [drawing,setDrawing]=useState(false);
  const [mapCheck,setMapCheck]=useState({mapId:'',loading:false,data:null,error:''}),[checkRevision,setCheckRevision]=useState(0),[copyState,setCopyState]=useState(null);
  const writeLock=useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  // Preserve the library selection across scan/editor mounts without refetching.
  const mapSelection=useRef({initialMapId,onMapChange});
  mapSelection.current={initialMapId,onMapChange};
  useEffect(()=>{if(ready)mapSelection.current.onMapChange?.(mapId);},[mapId,ready]);
  useEffect(()=>setDrawing(false),[stage,mapId]);
  useEffect(()=>{setZone(null);setEndpoint(null);},[mapId]);
  useEffect(()=>{
    if(!mapId)return;
    const abort=new AbortController();
    setMapCheck({mapId,loading:true,data:null,error:''});
    api.getMapImageMetadata(mapId,{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(8000)])}).then(data=>{
      if(data?.map_id!==mapId)throw Error('Metadata không thuộc bản đồ đang chọn.');
      if(!abort.signal.aborted)setMapCheck({mapId,loading:false,data,error:''});
    }).catch(error=>{if(!abort.signal.aborted)setMapCheck({mapId,loading:false,data:null,error:error.message});});
    return()=>abort.abort();
  },[mapId,checkRevision]);
  const map=catalog.maps.find(m=>m.mapId===mapId),zones=catalog.zones.filter(z=>z.mapId===mapId),endpoints=catalog.endpoints.filter(e=>e.mapId===mapId),rooms=catalog.rooms.filter(r=>r.floorId===map?.floorId);
  const groups=catalog.groups.filter(g=>g.mapId===mapId).map(g=>groupFromApi(g,catalog.members));
  const localEndpoints=endpoints.map(e=>({id:e.endpointId,name:e.endpointName,code:e.endpointCode,type:e.endpointType,roomId:e.roomId,mapId:e.mapId,enabled:e.active,accessible:e.accessible}));
  const fetchCatalog=async()=>{
    const includeInactive = list => params => list(canManageCatalog ? { ...params, includeDeleted: true } : params);
    const [maps,zones,endpoints,groups,members,rooms]=await Promise.all([
      api.listMaps, includeInactive(api.listZones), includeInactive(api.listEndpoints),
      includeInactive(api.listEndpointGroups), api.listEndpointGroupMembers, includeInactive(api.listRooms),
    ].map(allFacilityPages));
    return {maps,zones,endpoints,groups,members,rooms};
  };
  useEffect(()=>{let mounted=true;fetchCatalog().then(data=>{if(mounted){setCatalog(data);setMapId(data.maps.find(m=>m.mapId===mapSelection.current.initialMapId)?.mapId||data.maps.find(m=>m.status==='ACTIVE')?.mapId||data.maps[0]?.mapId||'');setReady(true);setLoadError('');}}).catch(e=>{if(mounted)setLoadError('Không tải được dữ liệu bản đồ: '+e.message);});return()=>{mounted=false;};},[]);
  const reload=async()=>{setBusy(true);setLoadError('');try{const data=await fetchCatalog();setCatalog(data);setReady(true);setCheckRevision(v=>v+1);if(!data.maps.some(m=>m.mapId===mapId))setMapId(data.maps.find(m=>m.mapId===mapSelection.current.initialMapId)?.mapId||data.maps.find(m=>m.status==='ACTIVE')?.mapId||data.maps[0]?.mapId||'');}catch(e){setLoadError('Không tải được: '+e.message);}finally{setBusy(false);}};
  const write=async (action,successMessage='Đã lưu thay đổi.')=>{
    if(writeLock.current)throw Error('Đang lưu, vui lòng chờ.');writeLock.current=true;setBusy(true);
    try{
      const result=await action();
      if(mounted.current)toast.success(successMessage);
      window.dispatchEvent(new Event('mediassist-facility-updated'));
      return result;
    }catch(e){
      if(mounted.current){
        if(e.uncertain || e.retryInPlace)toast.warning('Chưa hoàn tất lưu thay đổi', e.message);
        else toast.error(`Không lưu được${e.status?' (HTTP '+e.status+')':''}`, e.message);
      }
      throw e;
    }
    finally{writeLock.current=false;setBusy(false);}
  };
  const upsert=(key,id,value)=>setCatalog(c=>({...c,[key]:[...c[key].filter(item=>item[id]!==value[id]),value]}));
  const loadGroupDetail = useCallback(async (id, { signal } = {}) => {
    const result = await api.getEndpointGroup(id, canManageCatalog ? { includeDeleted: true } : {}, { signal });
    signal?.throwIfAborted();
    verifyGroup(result, mapId, id);
    setCatalog(current => signal?.aborted ? current : {
      ...current, groups: current.groups.map(group => group.endpointGroupId === id ? result : group),
    });
  }, [mapId, canManageCatalog]);

  const readOnlyGroups = !canManageCatalog || !map || map.status === 'ARCHIVED';
  const writeGroup = (id, action, message) => write(async () => {
    if (readOnlyGroups) throw Error('Chỉ có thể xem nhóm điểm trên bản đồ này.');
    const saved = id && groups.find(group => group.id === id);
    if (id && !saved) throw Error('Nhóm điểm không thuộc bản đồ đang chọn.');
    return action(saved);
  }, message);
  const storeMember = (groupId, endpointId, member) => {
    if (member?.endpointGroupId !== groupId || member.endpointId !== endpointId || member.mapId !== mapId) {
      throw Error('Máy chủ chưa xác nhận thành viên của đúng nhóm trên bản đồ.');
    }
    setCatalog(current => ({
      ...current, members: [...current.members.filter(row => row.endpointGroupId !== groupId || row.endpointId !== endpointId), member],
    }));
  };

  const refreshGroupMembers = async groupId => {
    const members = (await allFacilityPages(api.listEndpointGroupMembers))
      .filter(member => member.endpointGroupId === groupId && member.mapId === mapId);
    setCatalog(current => ({ ...current, members: [...current.members.filter(member => member.endpointGroupId !== groupId), ...members] }));
    return members;
  };

  const completeGroupCreation = async (groupId, endpointIds, { initialGroup, activate, onProgress }) => {
    try {
      let result = initialGroup ?? await api.getEndpointGroup(groupId, { includeDeleted: true });
      verifyGroup(result, mapId, groupId);
      verifyGroupRoom(result, null);
      const members = initialGroup ? [] : await refreshGroupMembers(groupId);
      if (members.some(member => !member.active || endpointIds[member.sequenceNo - 1] !== member.endpointId)) {
        throw Error('Thành viên của nhóm đã thay đổi. Mở chi tiết nhóm để kiểm tra thứ tự các điểm.');
      }
      const savedIds = new Set(members.map(member => member.endpointId));
      let completed = savedIds.size;
      onProgress?.({ groupId, completed });
      for (const [index, endpointId] of endpointIds.entries()) {
        if (savedIds.has(endpointId)) continue;
        const sequenceNo = index + 1;
        const member = await api.createEndpointGroupMember({ endpointGroupId: groupId, endpointId, sequenceNo, active: true });
        if (member?.sequenceNo !== sequenceNo || member.active !== true) {
          throw Error('Máy chủ chưa xác nhận thứ tự của điểm vừa thêm.');
        }
        storeMember(groupId, endpointId, member);
        members.push(member);
        completed += 1;
        onProgress?.({ groupId, completed });
      }
      if (activate && !result.active) {
        result = await api.activateEndpointGroup(groupId, 'Đã lưu đủ điểm đích khi tạo nhóm.');
        verifyGroup(result, mapId, groupId);
        verifyGroupRoom(result, null);
        if (result.active !== true) throw Error('Máy chủ chưa xác nhận bật nhóm điểm đích.');
      }
      upsert('groups', 'endpointGroupId', result);
      return groupFromApi(result, members);
    } catch (error) {
      // A retry reads memberships from the server before sending more writes.
      throw Object.assign(new Error(`Chưa hoàn tất lưu nhóm và các điểm đích. ${error.message}`, { cause: error }), { retryInPlace: true });
    }
  };

  const saveGroup = (group, endpointIds = [], { createdGroupId, onProgress } = {}) => writeGroup(group.id, async saved => {
    const payload = groupPayload(group, mapId);
    if (saved) payload.active = saved.active;
    if (createdGroupId) {
      return completeGroupCreation(createdGroupId, endpointIds, { activate: payload.active, onProgress });
    }
    if (!saved && endpointIds.length) {
      const usableIds = new Set(endpoints.filter(point => point.active && point.accessible).map(point => point.endpointId));
      if (new Set(endpointIds).size !== endpointIds.length || endpointIds.some(id => !usableIds.has(id))) {
        throw Error('Kiểm tra lại các điểm đang bật và có thể tiếp cận trên bản đồ này.');
      }
    }
    let result;
    if (saved) result = await api.updateEndpointGroup(saved.id, payload);
    else if (!endpointIds.length) result = await api.createEndpointGroup(payload);
    else {
      try {
        result = await api.createEndpointGroupWithMembers({ ...payload, endpointIds });
      } catch (error) {
        if (!groupCreationRouteMissing(error)) throw error;
        result = await api.createEndpointGroup({ ...payload, active: false });
        verifyGroup(result, mapId);
        verifyGroupRoom(result, payload.roomId);
        if (result.active !== false) {
          throw Object.assign(Error('Máy chủ chưa xác nhận đúng trạng thái nhóm vừa tạo. Tải lại danh sách để kiểm tra.'), { uncertain: true });
        }
        upsert('groups', 'endpointGroupId', result);
        return completeGroupCreation(result.endpointGroupId, endpointIds, { initialGroup: result, activate: payload.active, onProgress });
      }
    }
    verifyGroup(result, mapId, group.id);
    verifyGroupRoom(result, payload.roomId);
    upsert('groups', 'endpointGroupId', result);
    if (saved || !endpointIds.length) return groupFromApi(result, catalog.members);
    let members;
    try {
      members = await refreshGroupMembers(result.endpointGroupId);
    } catch (error) {
      throw Object.assign(new Error('Nhóm đã được tạo. Tải lại danh sách để kiểm tra thành viên.', { cause: error }), { uncertain: true });
    }
    const created = groupFromApi(result, members);
    if (created.members.length !== endpointIds.length || created.members.some((member, index) =>
      !member.active || member.sequenceNo !== index + 1 || member.endpointId !== endpointIds[index])) {
      throw Object.assign(Error('Nhóm đã được tạo. Tải lại danh sách để kiểm tra các điểm theo thứ tự đã chọn.'), { uncertain: true });
    }
    return created;
  }, group.id ? 'Đã lưu thay đổi nhóm điểm đích.' : 'Đã tạo nhóm điểm đích.');

  const setGroupActive = (group, active, reason) => writeGroup(group.id, async () => {
    const trimmed = reason?.trim() || '';
    if (trimmed.length < 5 || trimmed.length > 500) throw Error('Lý do cần từ 5 đến 500 ký tự.');
    const result = await (active ? api.activateEndpointGroup : api.deactivateEndpointGroup)(group.id, trimmed);
    verifyGroup(result, mapId, group.id);
    if (result.active !== active) throw Error('Máy chủ chưa xác nhận thay đổi trạng thái nhóm.');
    upsert('groups', 'endpointGroupId', result);
    return groupFromApi(result, catalog.members);
  }, active ? 'Đã bật nhóm điểm đích.' : 'Đã tắt nhóm điểm đích.');

  const deleteGroup = (group, reason) => writeGroup(group.id, async () => {
    await api.deleteEndpointGroup(group.id, reason);
    setCatalog(current => ({
      ...current,
      groups: current.groups.filter(item => item.endpointGroupId !== group.id),
      members: current.members.filter(item => item.endpointGroupId !== group.id),
    }));
  }, 'Đã xóa vĩnh viễn nhóm điểm đích.');

  const saveMember = (group, member, existing) => writeGroup(group.id, async () => {
    const body = { endpointGroupId: group.id, endpointId: member.endpointId, sequenceNo: member.sequenceNo, active: member.active };
    const result = await (existing ? api.updateEndpointGroupMember(group.id, member.endpointId, body) : api.createEndpointGroupMember(body));
    storeMember(group.id, member.endpointId, result);
  });
  const removeMember = (group, member, reason) => writeGroup(group.id, async () => {
    const result = await api.removeEndpointGroupMember(group.id, member.endpointId, reason);
    // A successful HTTP 204 has no member representation.
    const updated = result ?? { ...member, endpointGroupId: group.id, mapId, active: false };
    if (updated.active !== false) throw Error('Máy chủ chưa xác nhận tắt thành viên.');
    storeMember(group.id, member.endpointId, updated);
  }, 'Đã tắt thành viên trong nhóm.');
  const zoneReadOnly = !canManageCatalog || !map || map.status === 'ARCHIVED';
  const savedZone = zone?.zoneId && zones.find(item => item.zoneId === zone.zoneId);
  const originalZone = savedZone ? zoneForm(savedZone) : zoneDefault;
  const zoneStateDirty = !!zone && Object.keys(zoneDefault).some(key =>
    String(zone[key] ?? '') !== String(originalZone[key] ?? ''));
  const newZone = () => {
    if (zoneReadOnly || busy) return;
    setZone({ ...zoneDefault, mapId });
    setDrawing(true);
  };
  const browseZones = () => {
    if (busy) return;
    setZone(null);
    setDrawing(false);
  };
  const editZone = id => {
    const selected = zones.find(item => item.zoneId === id);
    if (!selected || busy) return;
    setZone(zoneForm(selected));
    setDrawing(false);
  };
  const saveZone = draft => {
    if (zoneReadOnly || busy || writeLock.current || !zone || draft.mapId !== mapId || draft.zoneId !== zone.zoneId) return;
    if (draft.zoneId && !savedZone) {
      toast.error('Không thể lưu vùng', 'Vùng này không còn trong bản đồ đang chọn.');
      return;
    }
    let payload;
    try {
      payload = zonePayload(draft, mapId);
    } catch (error) {
      toast.error('Kiểm tra dữ liệu của vùng', error.message);
      return;
    }
    write(async () => {
      const result = draft.zoneId ? await api.updateZone(draft.zoneId, payload) : await api.createZone(payload);
      if (!result?.zoneId || result.mapId !== mapId || (draft.zoneId && result.zoneId !== draft.zoneId)) {
        throw Error('Máy chủ chưa xác nhận đúng vùng trên bản đồ đang chọn.');
      }
      if (!mounted.current) return;
      upsert('zones', 'zoneId', result);
      setZone(current => current?.mapId === mapId && current.zoneId === draft.zoneId ? zoneForm(result) : current);
      setDrawing(false);
    }).catch(() => {});
  };
  const toggleZoneActive=async reason=>{
    if(zoneReadOnly||!savedZone||busy||writeLock.current||zoneStateDirty)return;
    const target=savedZone,active=!target.active,trimmed=reason.trim();
    if(trimmed.length<5||trimmed.length>500){toast.error('Kiểm tra lý do', 'Lý do cần từ 5 đến 500 ký tự.');return;}
    await write(async()=>{
      const result=await(active?api.activateZone(target.zoneId,trimmed):api.deactivateZone(target.zoneId,trimmed));
      if(result?.zoneId!==target.zoneId||result.mapId!==target.mapId||result.active!==active)throw Error('Máy chủ chưa xác nhận trạng thái của đúng vùng.');
      if(!mounted.current)return;
      upsert('zones','zoneId',result);
      setZone(current=>current?.mapId===target.mapId&&current.zoneId===target.zoneId?zoneForm(result):current);
      setDrawing(false);
    },active?'Đã kích hoạt lại vùng '+target.zoneCode+'.':'Đã ngừng hoạt động vùng '+target.zoneCode+'.').catch(()=>{});
  };
  const dirty=map&&endpoint&&endpointDraftDirty(endpoint,map,endpoints,zones,rooms);
  const savedEndpoint=endpoints.find(p=>p.endpointId===endpoint?.endpointId);
  const endpointStateDirty=!!dirty&&JSON.stringify(endpoint)!==JSON.stringify(savedEndpoint);
  const toggleEndpointActive=async()=>{
    if(!savedEndpoint||busy||writeLock.current||endpointStateDirty||map?.status==='ARCHIVED')return;
    const point=savedEndpoint,active=!point.active;
    await write(async()=>{
      const result=await(active?api.activateEndpoint(point.endpointId):api.deactivateEndpoint(point.endpointId));
      if(result?.endpointId!==point.endpointId||result.mapId!==point.mapId||result.active!==active)throw Error('Máy chủ chưa xác nhận trạng thái của đúng điểm đích.');
      if(!mounted.current)return;
      upsert('endpoints','endpointId',result);
      setEndpoint(current=>current?.endpointId===point.endpointId?{...result}:current);
      setDrawing(false);
    },active?'Đã kích hoạt lại điểm '+point.endpointCode+'.':'Đã ngừng sử dụng điểm '+point.endpointCode+'.').catch(()=>{});
  };
  const usable=dispatchEndpoints(endpoints,mapId);
  const privatePoints=usable.filter(p=>!p.publicVisible);
  const mapVerified=mapCheck.mapId===mapId&&!mapCheck.loading&&!mapCheck.error&&mapCheck.data?.navigation_reload_safe===true;
  const mapUnsafe=mapCheck.mapId===mapId&&mapCheck.data?.navigation_reload_safe===false;
  const copyPending=copyState?.sourceId===mapId;
  const normalize=async()=>{
    if(writeLock.current||!mapUnsafe||dirty||zoneStateDirty||map?.status==='ARCHIVED'||copyPending)return;
    writeLock.current=true;setBusy(true);
    const sourceId=mapId;let created;
    try{
      created=await api.navigationCopy(sourceId);
      if(!mounted.current)return;
      if(!created?.mapId)throw Error('Máy chủ chưa trả mã bản đồ.');
      setCopyState({sourceId,mapId:created.mapId,state:'created'});
      try{
        const data=await fetchCatalog();
        if(!mounted.current)return;
        setCatalog(data);setMapId(created.mapId);
        setZone(null);setEndpoint(null);
        toast.success('Đã mở bản đồ tương thích.', 'Kiểm tra vùng và nhóm điểm trước khi kích hoạt.');
      }catch{
        if(!mounted.current)return;
        toast.warning('Đã tạo bản đồ, chưa tải được danh mục', 'Kiểm tra thư viện để mở bản sao vừa tạo.');
      }
      setCheckRevision(v=>v+1);
      window.dispatchEvent(new Event('mediassist-facility-updated'));
      onMapCopied?.(created.mapId);
    }catch(error){
      if(!mounted.current)return;
      const uncertain=!error.status||error.status>=500||error.status===408||error.status===429;
      if(uncertain)setCopyState({sourceId,state:'uncertain'});
      if(uncertain)toast.warning('Chưa xác nhận được kết quả tạo bản sao', 'Kiểm tra thư viện bản đồ trước khi gửi yêu cầu khác.');
      else toast.error('Không tạo được bản sao', error.message);
    }finally{writeLock.current=false;if(mounted.current)setBusy(false);}
  };
  const activate=()=>write(async()=>{
    if(dirty)throw Error('Lưu hoặc bỏ thay đổi điểm đích trước khi kích hoạt.');
    if(!mapVerified)throw Error('Kiểm tra và xử lý khả năng nạp map dẫn đường trước khi kích hoạt.');
    const result=await api.activateMap(mapId);
    setCatalog(c=>({...c,maps:c.maps.map(m=>m.mapId===result.mapId?result:m.floorId===result.floorId&&m.status==='ACTIVE'?{...m,status:'INACTIVE'}:m)}));
    window.dispatchEvent(new Event('mediassist-facility-updated'));
  },'Đã kích hoạt bản đồ.').catch(()=>{});
  const publishPoints=()=>write(async()=>{
    for(const point of privatePoints){
      const result=await saveValidatedEndpoint(api,{...point,publicVisible:true},map,zones,rooms);
      upsert('endpoints','endpointId',result);
      if(endpoint?.endpointId===result.endpointId)setEndpoint({...result});
    }
    window.dispatchEvent(new Event('mediassist-facility-updated'));
  },'Đã công khai điểm đích.').catch(()=>{});
  const navigationCheck=map&&<section className="ls-panel" aria-label="Khả năng nạp map dẫn đường">
        <div className="ls-actions"><strong>{mapCheck.mapId!==mapId||mapCheck.loading?'Đang kiểm tra map dẫn đường…':mapVerified?'Map tương thích để nạp dẫn đường':mapUnsafe?'Map cần bản sao tương thích dẫn đường':'Chưa xác minh được khả năng dẫn đường'}</strong><button type="button" className="ls-btn small" disabled={busy||mapCheck.loading} onClick={()=>setCheckRevision(v=>v+1)}>Kiểm tra lại khả năng dẫn đường</button></div>
        {mapCheck.mapId===mapId&&mapCheck.error&&<p className="ls-error" role="alert">Không đọc được metadata: {mapCheck.error}</p>}
        {mapUnsafe&&<><p>Ngưỡng ô trống của map này không phù hợp khi nạp lại. BE có thể tạo một map nháp mới tương thích, giữ nguyên map gốc và sao chép điểm đích. Vùng, nhóm điểm và liên kết phòng không được sao chép; cần thiết lập lại trên bản mới.</p>{zoneStateDirty&&<p>Lưu hoặc bỏ thay đổi của vùng trước khi tạo bản sao.</p>}<button type="button" className="ls-btn primary" disabled={busy||dirty||zoneStateDirty||map.status==='ARCHIVED'||!!copyPending} onClick={normalize}>Tạo bản đồ tương thích dẫn đường</button></>}
        {copyPending&&<p role="status">{copyState.state==='created'?'Đã nhận kết quả bản sao '+copyState.mapId+'. Không tạo lại bản sao này.':'Kết quả yêu cầu tạo bản sao chưa rõ. Kiểm tra danh sách map trước khi thao tác tiếp.'} {onOpenLibrary&&<button type="button" className="ls-btn small" disabled={busy} onClick={onOpenLibrary}>Về thư viện kiểm tra</button>}</p>}
        {mapVerified&&<p>Kiểm tra này chỉ xác nhận map có thể nạp lại. Robot vẫn cần phiên dẫn đường, vị trí đã xác minh và cấu hình đã đồng bộ trước khi chạy.</p>}
      </section>;
  return <div className="facility-catalog">
    {!ready&&!loadError&&<p className="ls-hint" role="status">Đang tải bản đồ…</p>}
    {loadError&&<div className="ls-notice facility-feedback" role="alert"><span>{loadError}</span><button type="button" className="ls-btn small" disabled={busy} onClick={reload}>Tải lại dữ liệu</button></div>}
    {ready&&!map&&<div className="ls-empty"><strong>Chưa có bản đồ để chỉnh sửa</strong><p>Quay lại thư viện để chọn bản đồ hoặc tạo bản đồ mới.</p></div>}
    {map&&<>
      {stage==='scan'&&<div className="facility-map-context" data-map-id={mapId}><strong>{map.mapName}</strong><span>v{map.versionNo} · {map.widthM} × {map.heightM} m · {Number(map.resolutionMPerPixel)*100} cm/ô</span></div>}
      {(stage==='scan'||(stage==='endpoint'&&endpointTab==='group'))&&navigationCheck}
      {stage==='scan'&&<section className="ls-panel"><h3>Bản đồ đã có trên BE</h3><p>Quét thật cần robot, phiên mapping và artifact được BE xác minh. Trang này quản lý danh mục vùng/điểm trên bản đồ đã tồn tại.</p><p>Chuyển sang Vùng hoặc Điểm đích để cấu hình trên đúng mapId.</p><p><strong>Không có nhãn phòng trong dữ liệu quét gốc.</strong> Vùng, phòng và điểm đích là các lớp cấu hình thêm sau khi có hình học.</p></section>}
      {stage==='zone'&&<>
        <ZoneMapEditor key={mapId} map={map} zones={zones} endpoints={endpoints} zone={zone} setZone={setZone}
          drawing={drawing} setDrawing={setDrawing} busy={busy} canManage={canManageCatalog}
          hasUnsavedChanges={zoneStateDirty} onToggleActive={toggleZoneActive}
          onNew={newZone} onBrowse={browseZones} onSelect={editZone} onSave={saveZone}/>
        {navigationCheck}
      </>}
      {stage==='endpoint'&&<><WorkspaceTabs label="Quản lý điểm đích" active={endpointTab} onSelect={onEndpointTabChange ?? setLocalTab} items={[{id:'point',label:'Điểm đích'},{id:'group',label:'Nhóm điểm đích'}]}/>
        {endpointTab==='group'?<EndpointGroupEditor key={mapId} busy={busy} readOnly={readOnlyGroups}
          groups={groups} endpoints={localEndpoints} rooms={rooms} mapId={mapId} mapName={map.mapName}
          onLoadDetail={loadGroupDetail} onSave={saveGroup} onLoadDeletionImpact={api.getEndpointGroupDeletionImpact} onDelete={deleteGroup}
          onSetActive={setGroupActive} onMember={saveMember} onRemove={removeMember}/>
        :<EndpointMapEditor map={map} zones={zones} rooms={rooms} endpoints={endpoints} endpoint={endpoint} setEndpoint={setEndpoint} onNew={()=>setEndpoint({...endpointDefault})} drawing={drawing} setDrawing={setDrawing} busy={busy} hasUnsavedChanges={endpointStateDirty} onToggleActive={toggleEndpointActive} onSave={()=>write(async()=>{const result=await saveValidatedEndpoint(api,endpoint,map,zones,rooms);upsert('endpoints','endpointId',result);setEndpoint({...result});setDrawing(false);}).catch(()=>{})}/>}
        {endpointTab==='point'&&navigationCheck}
      </>}
      {stage==='endpoint'&&<section className="ls-panel ep-publish" aria-label="Hoàn tất bản đồ">
        <div><h3>{map.status==='ACTIVE'?'Bản đồ đã kích hoạt':'Đưa bản đồ vào sử dụng'} <span className={'ep-mode '+(map.status==='ACTIVE'?'ep-live':'')}>{({DRAFT:'Nháp',ACTIVE:'Đang hoạt động',INACTIVE:'Không hoạt động',ARCHIVED:'Lưu trữ'})[map.status]||map.status}</span></h3><p>{usable.length} điểm có thể chọn · {usable.filter(p=>p.publicVisible).length} điểm công khai</p>
          <p>Kích hoạt map chưa có nghĩa robot sẵn sàng chạy. Sang Điều phối để kiểm tra kết nối Pi, mở phiên, xác nhận vị trí và đồng bộ cấu hình.</p>
          {map.status!=='ACTIVE'&&map.status!=='ARCHIVED'&&<p>Kích hoạt để sử dụng trong Điều phối. Bản đồ đang hoạt động cùng tầng sẽ được thay thế.</p>}
          {dirty&&<p className="ls-error">Lưu hoặc bỏ thay đổi điểm đích trước khi hoàn tất.</p>}
        </div>
        <div className="ls-actions">
          {map.status!=='ACTIVE'&&<button type="button" className="ls-btn primary" disabled={busy||dirty||!usable.length||map.status==='ARCHIVED'||!mapVerified} onClick={activate}>Kích hoạt bản đồ</button>}
          {privatePoints.length>0&&<button type="button" className="ls-btn" disabled={busy||dirty||map.status==='ARCHIVED'} onClick={publishPoints}>Công khai {privatePoints.length} điểm đích</button>}
          <button type="button" className={'ls-btn '+(map.status==='ACTIVE'?'primary':'')} disabled={busy||dirty||map.status!=='ACTIVE'||!usable.length||!mapVerified} onClick={()=>navigate('/workstations?mapId='+encodeURIComponent(mapId))}>Mở Điều phối →</button>
        </div>
      </section>}
    </>}
  </div>;
}
