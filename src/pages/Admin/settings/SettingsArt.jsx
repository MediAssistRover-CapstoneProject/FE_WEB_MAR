import operations from './artwork/operations.png';
import mqtt from './artwork/mqtt.png';
import retention from './artwork/retention.png';

// Illustration bounds in the approved artwork. Only these non-text regions are painted.
// A tab requests its own sheet, regardless of how many illustrations it contains.
const illustrations = {
  hospital: [operations, 1586, 700, 178, 860, 275],
  reception: [operations, 1586, 1238, 543, 307, 174],
  server: [mqtt, 1585, 438, 236, 241, 164],
  cloud: [mqtt, 1585, 789, 236, 250, 164],
  rover: [mqtt, 1585, 1152, 236, 256, 164],
  database: [retention, 1585, 1106, 183, 449, 222],
};

export default function SettingsArt({ name, children }) {
  const [src, sheetWidth, x, y, width, height] = illustrations[name];
  const sheetHeight = 992;
  return <span aria-hidden="true" className={'sys-art sys-art-' + name} style={{
    aspectRatio: width + ' / ' + height,
    backgroundImage: 'url("' + src + '")',
    backgroundSize: (sheetWidth / width * 100) + '% ' + (sheetHeight / height * 100) + '%',
    backgroundPosition: (x / (sheetWidth - width) * 100) + '% ' + (y / (sheetHeight - height) * 100) + '%',
  }}>{children}</span>;
}
