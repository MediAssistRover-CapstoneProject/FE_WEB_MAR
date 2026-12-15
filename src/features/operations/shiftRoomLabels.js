// Keep room IDs and machine codes for selection. The floor plan uses the human name.
const capitalize = value => value.charAt(0).toLocaleUpperCase('vi') + value.slice(1);

export function shiftRoomTitle(room, feature) {
  const code = room.roomCode?.trim();
  const values = [room.roomName, feature?.roomName, feature?.label].map(name => name?.trim());
  const name = values.find(value => value && value !== code && !/^ROOM_/i.test(value));
  if (name) return capitalize(name.replace(/\s+/g, ' '));
  if (room.roomType === 'SOS') return 'SOS';
  return (code || values.find(Boolean) || 'Phòng').replace(/^ROOM_/i, '').replace(/_/g, ' ');
}

// Widths are measured once per word at 1em, independently of map zoom.
export function fitRoomName(name, width, height, measure) {
  const available = width - (width > 90 ? 14 : 8);
  const largest = width >= 125 && height >= 80 ? 15 : width >= 95 ? 14 : width >= 85 ? 13 : 12;
  const variants = [name];
  if (/^Phòng\s+/iu.test(name)) variants.push(capitalize(name.slice(6)));
  for (const title of variants) {
    const words = title.split(' ');
    const sizes = words.map(measure);
    const space = measure(' ');
    for (let fontSize = largest; fontSize >= 11; fontSize--) {
      if (sizes.some(em => em * fontSize > available)) continue;
      const lines = [];
      let lineWidth = 0;
      words.forEach((word, index) => {
        if (!index || (lineWidth + space + sizes[index]) * fontSize > available) {
          lines.push(word);
          lineWidth = sizes[index];
        } else {
          lines[lines.length - 1] += ' ' + word;
          lineWidth += space + sizes[index];
        }
      });
      if (lines.length === 2 && /^Phòng\s/iu.test(lines[0])) {
        // Keep the specialty together, e.g. "Phòng" / "tiêm chủng".
        const specialty = title.slice(6);
        if (measure(specialty) * fontSize <= available) lines.splice(0, 2, title.slice(0, 5), specialty);
      }
      const lineHeight = fontSize + 3;
      const textHeight = lineHeight * lines.length;
      if (lines.length > 2 || textHeight > height - 6) continue;
      const iconSize = Math.min(fontSize + 7, Math.floor(height - textHeight - 13));
      return { lines, fontSize, lineHeight, textHeight, iconSize: iconSize >= 14 ? iconSize : 0 };
    }
  }
  return null;
}
