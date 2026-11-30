import { useEffect, useRef, useState } from 'react';
import { request } from '../../features/robotOperations/api.js';
import { loadSavedMap } from '../../features/robotOperations/savedMap.js';
import { endpointHeading, mapGeometry, snapMapPoint } from '../../features/facility/mapCoordinates.js';
import EndpointMarker from './EndpointMarker.jsx';
import useMapDisplayRotation from '../../features/facility/useMapDisplayRotation.js';
import { geometryDisplay } from '../../features/facility/mapDisplayAlignment.js';
import { normalizeRotation } from '../../features/facility/mapPresentationView.js';
import './facilityGeometryPreview.css';

export function polygonPoints(value){try{const object=typeof value==='string'?JSON.parse(value):value;return Array.isArray(object?.points)?object.points.filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)):[];}catch{return [];}}
export default function FacilityGeometryPreview({map,zones,endpoints,zoneEdit,endpointEdit,onPoint,onZone,onEndpoint,drawing,onPlacementEnd,allowDraftMove=false,showInactiveEndpoints=false,showInactiveZones=false}){
  zones=zones.filter(zone=>zone.mapId===map.mapId&&(showInactiveZones||zone.active===true));
  endpoints=endpoints.filter(point=>point.mapId===map.mapId&&(showInactiveEndpoints||point.active===true));
  const [asset,setAsset]=useState(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
  const [zoom,setZoom]=useState(1);
  const [rotationOverride,setRotationOverride]=useState(null),[showNames,setShowNames]=useState(false);
  const svgRef=useRef(null),contentRef=useRef(null);
  const orientation=useMapDisplayRotation(asset);
  const rotation=rotationOverride??orientation.rotation;
  const [viewport,setViewport]=useState({width:800,height:500});
  useEffect(()=>{
    const svg=svgRef.current;if(!svg)return;
    const observer=new ResizeObserver(([entry])=>{const {width,height}=entry.contentRect;if(width&&height)setViewport({width,height});});
    observer.observe(svg);return()=>observer.disconnect();
  },[map.mapId,asset?.loaded]);
  const pointDrag=useRef(null),suppressClick=useRef(false);
  useEffect(()=>{pointDrag.current=null;suppressClick.current=false;},[map.mapId,drawing]);
  useEffect(()=>{if(pointDrag.current&&pointDrag.current.endpointId!==endpointEdit?.endpointId)pointDrag.current=null;},[endpointEdit?.endpointId]);
  const worldPoint=e=>{const matrix=contentRef.current?.getScreenCTM();if(!matrix)return null;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return {xM:p.x,yM:-p.y};};
  const endPlacement=()=>{if(pointDrag.current){pointDrag.current=null;onPlacementEnd?.();}};
  const startEndpointMove=(event,point,select=false)=>{
    if(!allowDraftMove||drawing||!currentAsset?.loaded||event.button!==0)return;
    const svg=event.currentTarget.ownerSVGElement,matrix=contentRef.current?.getScreenCTM();if(!matrix)return;
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    event.preventDefault();event.stopPropagation();suppressClick.current=false;
    if(select)onEndpoint?.(point);
    pointDrag.current={mode:'move',endpointId:point.endpointId,point:{xM:Number(point.xM),yM:Number(point.yM)},start:{xM:p.x,yM:-p.y},clientX:event.clientX,clientY:event.clientY,moved:false,yawRad:Number(point.yawRad)||0};
    svg.setPointerCapture(event.pointerId);
  };
  useEffect(()=>{
    const controller=new AbortController();let url;
    setAsset(null);setError('');
    setZoom(1);
    setRotationOverride(null);setShowNames(false);
    loadSavedMap(map.mapId,request,controller.signal).then(({metadata,blob})=>{
      const geometry=mapGeometry(metadata);
      if(controller.signal.aborted)return;
      url=URL.createObjectURL(blob);setAsset({mapId:map.mapId,url,metadata,geometry,loaded:false});
    }).catch(e=>{if(!controller.signal.aborted)setError('Không tải được ảnh bản đồ: '+e.message);});
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[map.mapId,revision]);
  const currentAsset=asset?.mapId===map.mapId?asset:null;
  map=currentAsset?{...map,...currentAsset.geometry}:map;
  const x=Number(map.originXM),y=Number(map.originYM),w=Number(map.widthM),h=Number(map.heightM),yaw=Number(map.originYawRad||0);
  if(![x,y,w,h,yaw].every(Number.isFinite)||w<=0||h<=0)return <p className="ls-error">Metadata kích thước bản đồ không hợp lệ; không thể xem tọa độ.</p>;
  const display=geometryDisplay(map,rotation);
  const minX=display.x,maxX=display.x+display.width,minY=-display.y-display.height,maxY=-display.y;
  const size=Math.max(maxX-minX,maxY-minY),pad=size*.05,scale=size/500;
  const markerUnit=Math.max((maxX-minX+pad*2)/viewport.width,(maxY-minY+pad*2)/viewport.height)/zoom;
  const visibleZoneEdit=zoneEdit&&(showInactiveZones||zoneEdit.active===true)?zoneEdit:null;
  const renderZone=(zone,editing=false)=>{
    const vertices=polygonPoints(zone.polygonJson);
    if(!vertices.length)return null;
    const inactive=zone.active===false;
    const color=inactive?'#64748b':editing?'#d97706':zone.zoneType==='KEEP_OUT'?'#e11d48':zone.zoneType==='NO_STOP'?'#d97706':'#2563eb';
    const fill=inactive?'#94a3b826':editing?'#fbbf2444':zone.zoneType==='KEEP_OUT'?'#fda4af55':zone.zoneType==='NO_STOP'?'#fbbf2444':'#60a5fa44';
    return <g key={zone.zoneId||'draft-zone'} data-zone-id={zone.zoneId} data-zone-state={inactive?'inactive':'active'} onClick={e=>{if(!drawing){e.stopPropagation();if(!editing)onZone?.(zone.zoneId);}}} style={{cursor:onZone&&!drawing&&!editing?'pointer':undefined}}>
      <polygon points={vertices.map(p=>`${p[0]},${-p[1]}`).join(' ')} fill={fill} stroke={color} strokeWidth={scale*(editing?1.5:1)} strokeDasharray={inactive?`${scale*5} ${scale*3}`:undefined}/>
      <title>{zone.zoneName}{inactive?' · Đã ngừng hoạt động':''}</title>
      {inactive&&vertices.length>=3&&<g transform={`translate(${Math.min(...vertices.map(p=>p[0]))} ${-Math.max(...vertices.map(p=>p[1]))}) rotate(${-display.angle})`}><text x={markerUnit*5} y={markerUnit*16} fill="#475569" stroke="#fff" strokeWidth={markerUnit*3} paintOrder="stroke" fontFamily="Inter,Arial,sans-serif" fontSize={markerUnit*11} fontWeight="600" pointerEvents="none">⏸ {zone.zoneName} · Đã ngừng</text></g>}
      {editing&&vertices.map((p,index)=><circle key={index} cx={p[0]} cy={-p[1]} r={markerUnit*3.5} fill={color} stroke="#fff" strokeWidth={markerUnit*1.3} pointerEvents="none"/>)}
    </g>;
  };
  return <div style={{margin:'16px 0',border:'1px solid #dce5f0',borderRadius:8,overflow:'hidden'}}>
    <div className="ls-actions fgp-toolbar"><button type="button" className="ls-btn" aria-label="Thu nhỏ map" onClick={()=>setZoom(z=>Math.max(1,z/1.4))}>−</button><button type="button" className="ls-btn" onClick={()=>{setZoom(1);}}>Vừa khung</button><button type="button" className="ls-btn" aria-label="Phóng to map" onClick={()=>setZoom(z=>Math.min(8,z*1.4))}>+</button><button type="button" className="ls-btn" aria-label="Xoay bản đồ trái 90 độ" onClick={()=>{setRotationOverride(normalizeRotation(rotation-90));setZoom(1);}}>↶ 90°</button><button type="button" className="ls-btn" disabled={!orientation.hasAlignment} onClick={()=>{setRotationOverride(orientation.alignment(rotation));setZoom(1);}}>Căn thẳng</button><span>{Math.round(zoom*100)}% · Giữ đúng tỷ lệ</span>{endpoints.length>0&&<label><input type="checkbox" checked={showNames} onChange={e=>setShowNames(e.target.checked)}/>Hiện tên điểm</label>}</div>
    <svg ref={svgRef} role="img" aria-label="Lớp vùng và điểm đích BE theo mét" viewBox={`${(minX+maxX)/2-(maxX-minX+pad*2)/zoom/2} ${-(minY+maxY)/2-(maxY-minY+pad*2)/zoom/2} ${(maxX-minX+pad*2)/zoom} ${(maxY-minY+pad*2)/zoom}`} style={{width:'100%',display:'block',aspectRatio:'16 / 10',background:'#f1f5f9',cursor:drawing?'crosshair':'default',touchAction:drawing?'none':'pan-y',userSelect:'none'}} onPointerDown={e=>{
      if(e.button!==0)return;
      if(drawing&&endpointEdit&&currentAsset?.loaded){const p=worldPoint(e),point=p&&snapMapPoint(map,p.xM,p.yM);if(!point)return;e.preventDefault();pointDrag.current={point,x:e.clientX,y:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);onPoint?.({...point,yawRad:Number(endpointEdit.yawRad)||0});return;}

    }} onPointerMove={e=>{
      const dpoint=pointDrag.current;if(dpoint){const end=worldPoint(e);if(!end)return;if(dpoint.mode==='move'){if(!dpoint.moved&&Math.hypot(e.clientX-dpoint.clientX,e.clientY-dpoint.clientY)<4)return;dpoint.moved=true;const point=snapMapPoint(map,dpoint.point.xM+end.xM-dpoint.start.xM,dpoint.point.yM+end.yM-dpoint.start.yM);if(point){suppressClick.current=true;onPoint?.({...point,yawRad:dpoint.yawRad});}}else if(Math.hypot(e.clientX-dpoint.x,e.clientY-dpoint.y)>=6){onPoint?.({...dpoint.point,yawRad:endpointHeading(dpoint.point,end)});}return;}
    }} onPointerUp={endPlacement} onPointerCancel={endPlacement} onLostPointerCapture={endPlacement} onDragStart={e=>e.preventDefault()} onClick={e=>{
      if(!drawing||endpointEdit||!currentAsset?.loaded)return;const p=worldPoint(e),point=p&&snapMapPoint(map,p.xM,p.yM);if(point)onPoint?.(point);
    }}>
      <g ref={contentRef} className="fgp-map-content" data-rotation={rotation} transform={`rotate(${display.angle} ${display.center[0]} ${display.center[1]})`}>
      {currentAsset&&orientation.imageUrl&&<image href={orientation.imageUrl} data-background="exterior-unknown-hidden" x="0" y={-h} width={w} height={h} preserveAspectRatio="none" transform={`translate(${x} ${-y}) rotate(${-yaw*180/Math.PI})`} style={{imageRendering:'pixelated'}} onLoad={()=>setAsset(a=>a?.url===currentAsset.url?{...a,loaded:true}:a)} onError={()=>{setError('Không đọc được ảnh bản đồ. Hãy tải lại ảnh.');setAsset(null);}}/>}
      {zones.filter(z=>z.zoneId!==visibleZoneEdit?.zoneId).map(z=>renderZone(z))}
      {visibleZoneEdit&&renderZone(visibleZoneEdit,true)}
      {endpoints.filter(p=>p.endpointId!==endpointEdit?.endpointId).map(p=><g key={p.endpointId} className="fgp-marker" tabIndex={0} aria-label={p.endpointName} transform={`translate(${p.xM},${-p.yM})`} opacity={p.active?1:.35} style={{cursor:allowDraftMove&&!drawing?'move':'default',touchAction:allowDraftMove?'none':undefined}} onPointerDown={e=>startEndpointMove(e,p,true)} onClick={e=>{if(!drawing&&!suppressClick.current){e.stopPropagation();onEndpoint?.(p);}}}><EndpointMarker point={p} unit={markerUnit} displayRotation={display.angle} showLabel={showNames||endpoints.length<=5}/><title>{p.endpointName} · ({p.xM}, {p.yM}) m</title></g>)}
      {endpointEdit&&endpointEdit.xM!==''&&endpointEdit.yM!==''&&<g data-draft-endpoint="true" aria-label="Điểm endpoint đang chỉnh" transform={`translate(${endpointEdit.xM},${-endpointEdit.yM})`} style={{cursor:allowDraftMove&&!drawing?'move':'default',touchAction:'none'}} onPointerDown={e=>startEndpointMove(e,endpointEdit)}><EndpointMarker point={endpointEdit} unit={markerUnit} draft displayRotation={display.angle}/><title>{allowDraftMove?'Kéo điểm cam để đổi vị trí, giữ nguyên hướng':'Điểm đang chỉnh'}</title></g>}
      </g>
    </svg>
    {error?<p className="ls-error" role="alert">{error}</p>:!currentAsset?.loaded?<p style={{padding:10}} role="status">Đang tải ảnh map đã lưu từ BE…</p>:<p style={{padding:10,fontSize:12}}>{drawing?endpointEdit?'Bấm trên sàn đã quét, kéo theo hướng robot cần quay rồi thả. Điểm cam là bản nháp, cần lưu để tạo endpoint.':'Bấm trên ảnh map để thêm đỉnh vùng.':'Bản đồ quét đã lưu · Bấm vùng hoặc điểm để chỉnh sửa.'} Tọa độ tính bằng mét trong hệ tọa độ của map.</p>}
    <button type="button" className="ls-btn" onClick={()=>setRevision(v=>v+1)}>Tải lại ảnh map</button>
  </div>;
}
