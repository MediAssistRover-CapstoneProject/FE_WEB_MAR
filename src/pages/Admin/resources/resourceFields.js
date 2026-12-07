export const unwrap = value => ({ ...value?.account, ...value?.request, ...value?.workflow, ...value?.job, ...value });
export const paths = op => op.parameters.filter(p => p.in === 'path');
export const paramsSchema = params => ({ type: 'object', properties: Object.fromEntries(params.map(p => [p.name, p.schema || { type: 'string' }])), required: params.filter(p => p.required).map(p => p.name) });
export const write = op => op.method !== 'GET';
export const sensitiveAction = op => op.method === 'DELETE' || /\/(cancel(?:\/recover)?|archive|retire|deactivate|lock|reset-password|rotate-secret|runs)$/.test(op.path);
