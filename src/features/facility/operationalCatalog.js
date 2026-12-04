import { callBackend as request, readCatalog as readAll } from '../../shared/api/contractRequest.js';
import { operationalRoomPage, readOperationalRooms } from './operationalRooms.js';

function operationalRoomsRequested(key, query) {
  return key === 'GET /api/v1/rooms' && ![true, 'true'].includes(query?.includeDeleted);
}

export function callBackend(key, input = {}, options = {}) {
  if (operationalRoomsRequested(key, input.query)) return operationalRoomPage(input.query, options);
  return request(key, input, options);
}

export function readCatalog(key, options = {}) {
  if (operationalRoomsRequested(key, options.query)) {
    return readOperationalRooms({ signal: options.signal, mapId: options.query?.mapId });
  }
  return readAll(key, options);
}
