import { loginConfiguredUsers, runReadWorkflows, THRESHOLDS } from './common.js';

export const options = {
  vus: 5,
  duration: '30s',
  thresholds: THRESHOLDS,
};

export function setup() {
  return loginConfiguredUsers();
}

export default function (tokens) {
  runReadWorkflows(tokens);
}
