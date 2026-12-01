import { useEffect, useMemo, useRef, useState } from 'react';
import { request } from '../../features/robotOperations/api.js';
import { loadSavedMap } from '../../features/robotOperations/savedMap.js';
import { endpointHeading, mapGeometry, snapMapPoint } from '../../features/facility/mapCoordinates.js';
import { polygonPoints } from '../../features/facility/mapZones.js';
import { endpointFloorIssue, floorUnavailable, onMapFloor, pathOnFloor, pointFloorWarning, readMapFloor, zoneEdgeWarning } from '../../features/facility/mapFloor.js';
import EndpointMarker from './EndpointMarker.jsx';
import { Icon } from './patrol/PatrolUi.jsx';
import useMapDisplayRotation from '../../features/facility/useMapDisplayRotation.js';
import { geometryDisplay } from '../../features/facility/mapDisplayAlignment.js';
import { endpointRadius } from '../../features/facility/mapMarkerSize.js';
import { contentBounds, normalizeRotation } from '../../features/facility/mapPresentationView.js';
import './facilityGeometryPreview.css';

export { polygonPoints };

function overlayWorldPoints(zones, endpoints) {
  return endpoints.concat(zones.flatMap(zone => polygonPoints(zone.polygonJson).map(([xM, yM]) => ({ xM, yM }))));
}
export default function FacilityGeometryPreview({map,zones:allZones,endpoints:allEndpoints,zoneEdit,endpointEdit,onPoint,onZone,onEndpoint,drawing,onPlacementEnd,onFloorChange,zoneCanClose=true,allowDraftMove=false,showInactiveEndpoints=false,showInactiveZones=false,editorWorkspace=false}){
  const mapId=map.mapId;
  const zones=useMemo(()=>allZones.filter(zone=>zone.mapId===mapId&&(showInactiveZones||zone.active===true)),[allZones,mapId,showInactiveZones]);
  const endpoints=useMemo(()=>allEndpoints.filter(point=>point.mapId===mapId&&(showInactiveEndpoints||point.active===true)),[allEndpoints,mapId,showInactiveEndpoints]);
  const [asset,setAsset]=useState(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
  const [placementWarning,setPlacementWarning]=useState('');
  const needsFloor=!!onPoint||!!onFloorChange;
  const currentAsset=asset&&asset.mapId===mapId&&asset.revision===revision?asset:null;
  const floor=currentAsset?.loaded?currentAsset.floor:null;
  useEffect(()=>{onFloorChange?.(floor);},[floor,onFloorChange]);
  const [zoom,setZoom]=useState(1);
  const [rotationOverride,setRotationOverride]=useState(null),[showNames,setShowNames]=useState(null);
  const svgRef=useRef(null),contentRef=useRef(null);
  const orientation=useMapDisplayRotation(currentAsset);
  const rotation=rotationOverride??orientation.rotation;
  const [viewport,setViewport]=useState({width:800,height:500});
  const namesVisible=showNames??(endpoints.length<=5&&(!editorWorkspace||viewport.width>=500));
  useEffect(()=>{
    const svg=svgRef.current;if(!svg)return;
    const observer=new ResizeObserver(([entry])=>{const {width,height}=entry.contentRect;if(width&&height)setViewport({width,height});});
    observer.observe(svg);return()=>observer.disconnect();
  },[map.mapId,asset?.loaded]);
  const pointDrag=useRef(null),suppressClick=useRef(false);
  useEffect(()=>{pointDrag.current=null;suppressClick.current=false;},[map.mapId,drawing]);
  useEffect(()=>setPlacementWarning(''),[mapId,drawing,endpointEdit?.endpointId,endpointEdit?.xM,endpointEdit?.yM,zoneEdit?.zoneId,zoneEdit?.polygonJson]);
  useEffect(()=>{if(pointDrag.current&&pointDrag.current.endpointId!==endpointEdit?.endpointId)pointDrag.current=null;},[endpointEdit?.endpointId]);
  const worldPoint=e=>{const matrix=contentRef.current?.getScreenCTM();if(!matrix)return null;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return {xM:p.x,yM:-p.y};};
  const endPlacement=event=>{
    if(pointDrag.current?.pointerId!==event.pointerId)return;
    pointDrag.current=null;
    onPlacementEnd?.();
  };
  const startEndpointMove=(event,point,select=false)=>{
    if(!allowDraftMove||drawing||!floor||event.button!==0||!event.isPrimary||pointDrag.current)return;
    const svg=event.currentTarget.ownerSVGElement,matrix=contentRef.current?.getScreenCTM();if(!matrix)return;
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    event.preventDefault();event.stopPropagation();suppressClick.current=false;
    if(select&&onEndpoint?.(point)===false)return;
    pointDrag.current={mode:'move',pointerId:event.pointerId,endpointId:point.endpointId,point:{xM:Number(point.xM),yM:Number(point.yM)},start:{xM:p.x,yM:-p.y},clientX:event.clientX,clientY:event.clientY,moved:false,yawRad:Number(point.yawRad)||0};
    svg.setPointerCapture(event.pointerId);
  };
  useEffect(()=>{
    const controller=new AbortController();let url;
    setAsset(null);setError('');setPlacementWarning('');setZoom(1);
    setRotationOverride(null);setShowNames(null);
    pointDrag.current=null;
    loadSavedMap(mapId,request,controller.signal).then(async({metadata,blob})=>{
      if(controller.signal.aborted)return;
      const geometry=mapGeometry(metadata);
      url=URL.createObjectURL(blob);
      setAsset({mapId,revision,url,metadata,geometry,floor:null,loaded:false});
      if(needsFloor){
        try{
          const decodedFloor=await readMapFloor(metadata,blob);
          if(!controller.signal.aborted)setAsset(a=>a?.url===url?{...a,floor:decodedFloor}:a);
        }catch{
          if(!controller.signal.aborted)setError(floorUnavailable+' Hãy tải lại ảnh bản đồ.');
        }
      }
    }).catch(e=>{if(!controller.signal.aborted)setError('Không tải được ảnh bản đồ. '+e.message);});
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[mapId,revision,needsFloor]);
  map=currentAsset?{...map,...currentAsset.geometry}:map;
  const x=Number(map.originXM),y=Number(map.originYM),w=Number(map.widthM),h=Number(map.heightM),yaw=Number(map.originYawRad||0);
  const fit=useMemo(()=>{
    if(![x,y,w,h,yaw].every(Number.isFinite)||w<=0||h<=0)return null;
    const source={originXM:x,originYM:y,widthM:w,heightM:h,originYawRad:yaw};
    return contentBounds(source,[],overlayWorldPoints(zones,endpoints),rotation,{outline:orientation.outline});
  },[x,y,w,h,yaw,zones,endpoints,rotation,orientation.outline]);
  if(!fit)return <p className="ls-error">Metadata kích thước bản đồ không hợp lệ; không thể xem tọa độ.</p>;
  const display=geometryDisplay(map,rotation,fit);
  const centerX=display.x+display.width/2,centerY=display.y+display.height/2;
  const size=Math.max(display.width,display.height),pad=size*.05,scale=size/500;
  const viewWidth=(display.width+pad*2)/zoom,viewHeight=(display.height+pad*2)/zoom;
  const markerUnit=Math.max(viewWidth/viewport.width,viewHeight/viewport.height);
  const pinRadius=endpointRadius(Math.min(Math.max(w,h),size))/markerUnit;
  const radians=display.angle*Math.PI/180,cos=Math.cos(radians),sin=Math.sin(radians);
  function markerSpace(point) {
    const dx=point.xM-display.center[0],dy=-point.yM-display.center[1];
    const left=viewport.width/2+(display.center[0]+cos*dx-sin*dy-centerX)/markerUnit;
    const top=viewport.height/2+(display.center[1]+sin*dx+cos*dy-centerY)/markerUnit;
    return {left,right:viewport.width-left,top,bottom:viewport.height-top};
  }
  const visibleZoneEdit=zoneEdit&&(showInactiveZones||zoneEdit.active===true)?zoneEdit:null;
  const placementPoint=(position,warning)=>{
    const point=position&&snapMapPoint(map,position.xM,position.yM);
    const valid=point&&onMapFloor(floor,position.xM,position.yM)
      &&(endpointEdit?!endpointFloorIssue(floor,mapId,point):onMapFloor(floor,point.xM,point.yM));
    if(!valid){setPlacementWarning(warning);return null;}
    setPlacementWarning('');return point;
  };
  const startPlacement=event=>{
    if(event.button!==0||!event.isPrimary||!drawing||!endpointEdit||!floor||pointDrag.current)return;
    const point=placementPoint(worldPoint(event),pointFloorWarning);
    if(!point)return;
    event.preventDefault();
    pointDrag.current={mode:'heading',pointerId:event.pointerId,endpointId:endpointEdit.endpointId,point,clientX:event.clientX,clientY:event.clientY};
    event.currentTarget.setPointerCapture(event.pointerId);
    onPoint?.({...point,yawRad:Number(endpointEdit.yawRad)||0});
  };
  const moveEndpoint=event=>{
    const drag=pointDrag.current;
    if(!drag||drag.pointerId!==event.pointerId||!floor)return;
    const position=worldPoint(event);
    if(!position)return;
    const distance=Math.hypot(event.clientX-drag.clientX,event.clientY-drag.clientY);
    if(drag.mode==='heading'){
      if(distance>=6)onPoint?.({...drag.point,yawRad:endpointHeading(drag.point,position)});
      return;
    }
    if(!drag.moved&&distance<4)return;
    drag.moved=true;
    suppressClick.current=true;
    const point=placementPoint({
      xM:drag.point.xM+position.xM-drag.start.xM,
      yM:drag.point.yM+position.yM-drag.start.yM,
    },pointFloorWarning);
    if(point)onPoint?.({...point,yawRad:drag.yawRad});
  };
  const appendZoneVertex=event=>{
    if(!drawing||endpointEdit||!floor)return;
    const point=placementPoint(worldPoint(event),zoneEdgeWarning);
    if(!point)return;
    const vertices=polygonPoints(zoneEdit?.polygonJson);
    if(vertices.length>=256){setPlacementWarning('Một vùng có tối đa 256 đỉnh.');return;}
    if(vertices.length&&!pathOnFloor(floor,[vertices.at(-1),[point.xM,point.yM]])){
      setPlacementWarning(zoneEdgeWarning);return;
    }
    onPoint?.(point);
  };
  const showDraftEndpoint=endpointEdit&&endpointEdit.xM!==''&&endpointEdit.yM!==''&&(!needsFloor||!endpointFloorIssue(floor,mapId,endpointEdit));
  const renderZone=(zone,editing=false)=>{
    const vertices=polygonPoints(zone.polygonJson);
    if(!vertices.length)return null;
    const open=editing&&!zoneCanClose;
    if(open&&!pathOnFloor(floor,vertices))return null;
    const Shape=open?'polyline':'polygon';
    const inactive=zone.active===false;
    const color=inactive?'#64748b':editing?'#d97706':zone.zoneType==='KEEP_OUT'?'#e11d48':zone.zoneType==='NO_STOP'?'#d97706':'#2563eb';
    const fill=inactive?'#94a3b826':editing?'#fbbf2444':zone.zoneType==='KEEP_OUT'?'#fda4af55':zone.zoneType==='NO_STOP'?'#fbbf2444':'#60a5fa44';
    const labelAt = inactive && vertices.length >= 3 && {
      xM: Math.min(...vertices.map(p => p[0])), yM: Math.max(...vertices.map(p => p[1])),
    };
    const label = '⏸ ' + (zone.zoneName?.length > 23 ? zone.zoneName.slice(0, 22) + '…' : zone.zoneName || zone.zoneCode || 'Vùng') + ' · Đã ngừng';
    const labelWidth = label.length * 7;
    const space = labelAt && markerSpace(labelAt);
    const labelOffset = space ? Math.min(5, Math.max(5 - space.left, space.right - labelWidth - 5)) : 0;
    return <g key={zone.zoneId||'draft-zone'} data-zone-id={zone.zoneId} data-zone-state={inactive?'inactive':'active'} onClick={e=>{if(!drawing){e.stopPropagation();if(!editing)onZone?.(zone.zoneId);}}} style={{cursor:onZone&&!drawing&&!editing?'pointer':undefined}}>
      <Shape points={vertices.map(p=>`${p[0]},${-p[1]}`).join(' ')} fill={open?'none':fill} stroke={color} strokeWidth={scale*(editing?1.5:1)} strokeDasharray={inactive?`${scale*5} ${scale*3}`:undefined}/>
      <title>{zone.zoneName}{inactive?' · Đã ngừng hoạt động':''}</title>
      {labelAt && <g transform={`translate(${labelAt.xM} ${-labelAt.yM}) rotate(${-display.angle})`}><text x={markerUnit*labelOffset} y={markerUnit*16} fill="#475569" stroke="#fff" strokeWidth={markerUnit*3} paintOrder="stroke" fontFamily="Inter,Arial,sans-serif" fontSize={markerUnit*11} fontWeight="600" pointerEvents="none">{label}</text></g>}
      {editing&&vertices.map((p,index)=><circle key={index} cx={p[0]} cy={-p[1]} r={markerUnit*3.5} fill={color} stroke="#fff" strokeWidth={markerUnit*1.3} pointerEvents="none"/>)}
    </g>;
  };
  const draftZoneShape=visibleZoneEdit&&renderZone(visibleZoneEdit,true);
  const readingMap=!currentAsset?.loaded||(needsFloor&&!floor);
  return <div className="fgp-preview" aria-busy={!error&&readingMap} style={{margin:'16px 0',border:'1px solid #dce5f0',borderRadius:8,overflow:'hidden'}}>
    <div className="ls-actions fgp-toolbar">
      <button type="button" className="ls-btn" aria-label="Thu nhỏ map" onClick={()=>setZoom(z=>Math.max(1,z/1.4))}>−</button>
      <button type="button" className="ls-btn" onClick={()=>setZoom(1)}>Vừa khung</button>
      <button type="button" className="ls-btn" aria-label="Phóng to map" onClick={()=>setZoom(z=>Math.min(8,z*1.4))}>+</button>
      <button type="button" className="ls-btn" aria-label="Xoay bản đồ trái 90 độ" onClick={()=>{setRotationOverride(normalizeRotation(rotation-90));setZoom(1);}}>↶ 90°</button>
      <button type="button" className="ls-btn" disabled={!orientation.hasAlignment} onClick={()=>{setRotationOverride(orientation.alignment(rotation));setZoom(1);}}>Căn thẳng</button>
      <span>{Math.round(zoom*100)}%{!editorWorkspace&&' · Giữ đúng tỷ lệ'}</span>
      {endpoints.length>0&&<label><input type="checkbox" checked={namesVisible} onChange={e=>setShowNames(e.target.checked)}/>Hiện tên điểm</label>}
      {editorWorkspace&&!error&&<button type="button" className="ls-btn" aria-label="Tải lại ảnh map" title="Tải lại ảnh map" onClick={()=>setRevision(v=>v+1)}><Icon name="refresh"/></button>}
    </div>
    <svg ref={svgRef} role="img" aria-label="Lớp vùng và điểm đích BE theo mét" viewBox={`${centerX-viewWidth/2} ${centerY-viewHeight/2} ${viewWidth} ${viewHeight}`} style={{width:'100%',display:'block',aspectRatio:'16 / 10',background:'#f1f5f9',cursor:drawing?'crosshair':'default',touchAction:drawing?'none':'pan-y',userSelect:'none'}}
      onPointerDown={startPlacement} onPointerMove={moveEndpoint} onPointerUp={endPlacement} onPointerCancel={endPlacement}
      onLostPointerCapture={endPlacement} onDragStart={e=>e.preventDefault()} onClick={appendZoneVertex}>
      <g ref={contentRef} className="fgp-map-content" data-rotation={rotation} transform={`rotate(${display.angle} ${display.center[0]} ${display.center[1]})`}>
      {currentAsset&&orientation.imageUrl&&<image key={currentAsset.url} href={orientation.imageUrl} data-background="exterior-unknown-hidden" x="0" y={-h} width={w} height={h} preserveAspectRatio="none" transform={`translate(${x} ${-y}) rotate(${-yaw*180/Math.PI})`} style={{imageRendering:'pixelated'}} onLoad={()=>setAsset(a=>a?.url===currentAsset.url?{...a,loaded:true}:a)} onError={()=>{setError('Không đọc được ảnh bản đồ. Hãy tải lại ảnh.');setAsset(null);}}/>}
      {zones.filter(z=>!draftZoneShape||z.zoneId!==visibleZoneEdit?.zoneId).map(z=>renderZone(z))}
      {draftZoneShape}
      {endpoints.filter(p=>!showDraftEndpoint||p.endpointId!==endpointEdit?.endpointId).map(p=><g key={p.endpointId} className="fgp-marker" tabIndex={onEndpoint ? 0 : undefined} pointerEvents={onZone && !onEndpoint ? 'none' : undefined} aria-label={p.endpointName} transform={`translate(${p.xM},${-p.yM})`} opacity={p.active?1:.35} style={{cursor:allowDraftMove&&!drawing?'move':'default',touchAction:allowDraftMove?'none':undefined}} onPointerDown={e=>startEndpointMove(e,p,true)} onClick={e=>{if(!drawing&&!suppressClick.current){e.stopPropagation();onEndpoint?.(p);}}}><EndpointMarker point={p} space={markerSpace(p)} unit={markerUnit} radius={pinRadius} displayRotation={display.angle} showLabel={namesVisible}/><title>{p.endpointName} · ({p.xM}, {p.yM}) m</title></g>)}
      {showDraftEndpoint&&<g data-draft-endpoint="true" aria-label="Điểm endpoint đang chỉnh" transform={`translate(${endpointEdit.xM},${-endpointEdit.yM})`} style={{cursor:allowDraftMove&&!drawing?'move':'default',touchAction:'none'}} onPointerDown={e=>startEndpointMove(e,endpointEdit)}><EndpointMarker point={endpointEdit} space={markerSpace(endpointEdit)} unit={markerUnit} radius={pinRadius} draft displayRotation={display.angle}/><title>{allowDraftMove?'Kéo điểm cam để đổi vị trí, giữ nguyên hướng':'Điểm đang chỉnh'}</title></g>}
      </g>
    </svg>
    {placementWarning&&<p className="ls-error" role="alert">{placementWarning}</p>}
    {error?<p className="ls-error" role="alert">{error}</p>:readingMap?<p style={{padding:10}} role="status">Đang đọc bản đồ quét…</p>:!editorWorkspace&&<p style={{padding:10,fontSize:12}}>{drawing?endpointEdit?'Bấm trên sàn trắng, kéo để chọn hướng robot rồi thả.':'Bấm trên sàn trắng để thêm từng đỉnh vùng.':'Bản đồ quét đã lưu · Bấm vùng hoặc điểm để chỉnh sửa.'} Tọa độ tính bằng mét trong hệ tọa độ của map.</p>}
    {(!editorWorkspace||error)&&<button type="button" className="ls-btn" onClick={()=>setRevision(v=>v+1)}>Tải lại ảnh map</button>}
  </div>;
}
