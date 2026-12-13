import { Bot, ClipboardCheck, Clock3, MapPin, UserRound } from 'lucide-react';
import { Facts, stamp } from './shared.jsx';

const routingLabels = {
  NO_MONITORING_ROOM: 'Chưa cấu hình phòng trực',
  ROOM_UNAVAILABLE: 'Phòng trực không khả dụng',
  NO_ACTIVE_SHIFT: 'Chưa có nhân viên trong ca trực',
  AMBIGUOUS_SHIFT: 'Ca trực bị trùng',
};

export function restrictedReviewInfo(alert, account) {
  const data = alert.dataJson || {};
  const recipients = [...new Set((alert.recipients || [])
    .filter(recipient => !recipient.channel || recipient.channel === 'WEB')
    .map(recipient => recipient.accountId).filter(Boolean))];
  const assignees = recipients.map(id => id === account?.accountId ? (account.fullName || account.username || 'Bạn') : id);
  const assigned = routingLabels[data.routing_status]
    ? `Chưa phân công · ${routingLabels[data.routing_status]}`
    : assignees.join(', ') || (data.routing_status === 'ASSIGNED' ? 'Đã phân công' : 'Chưa có thông tin');
  return {
    zone: data.zone_name || data.zone_id || alert.zoneId || 'Chưa có thông tin',
    robot: data.robot_name || data.robot_code || data.robot_id || 'Chưa có thông tin',
    detectedAt: data.detected_at, assigned,
  };
}

export default function RestrictedAlertDetails({ alert, account }) {
  const { zone, robot, detectedAt, assigned } = restrictedReviewInfo(alert, account);
  const data = alert.dataJson || {};
  return <Facts items={[
    ['Robot', robot, Bot], ['Vùng', zone, MapPin], ['Phát hiện lúc', stamp(detectedAt || alert.createdAt), Clock3], ['Phụ trách', assigned, UserRound],
    ['Yêu cầu xác nhận', alert.requireAck ? 'Có' : 'Không', ClipboardCheck],
    ...(data.review_outcome === 'FALSE_ALARM' ? [
      ['Kết quả rà soát', 'Báo nhầm'], ['Lý do báo nhầm', data.review_reason || 'Chưa có thông tin'],
    ] : []),
  ]}/>;
}
