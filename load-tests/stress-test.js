import { loginConfiguredUsers, runReadWorkflows, THRESHOLDS } from './common.js';

export const options = {
  stages: [
    { duration: '20s', target: 5 },
    { duration: '25s', target: 25 },
    { duration: '25s', target: 50 },
    { duration: '30s', target: 100 },
    { duration: '30s', target: 150 },
    { duration: '30s', target: 200 },
    { duration: '20s', target: 0 },
  ],
  thresholds: THRESHOLDS,
};

export function setup() {
  return loginConfiguredUsers();
}

export default function (tokens) {
  runReadWorkflows(tokens);
}
