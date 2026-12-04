import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import './catalogMapWorkspace.css';

const measure = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

export default function CatalogMapHeading({ map, createLabel, onCreate, disabled, primary }) {
  return <header className="catalog-map-heading">
    <span className="catalog-map-symbol"><Icon name="map"/></span>
    <div className="catalog-map-title">
      <h3>{map.mapName}</h3>
      <p>Phiên bản {map.versionNo} · {measure.format(map.widthM)} × {measure.format(map.heightM)} m · {measure.format(map.resolutionMPerPixel * 100)} cm/ô</p>
    </div>
    {onCreate && <button type="button" className={'ls-btn catalog-map-create' + (primary ? ' primary' : '')}
      disabled={disabled} onClick={onCreate}><Icon name="plus"/>{createLabel}</button>}
  </header>;
}
