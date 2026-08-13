import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';

const baseUrl = required('BASE_URL').replace(/\/$/, '');
const accessToken = required('ACCESS_TOKEN');
const roomIds = required('CHAT_ROOM_IDS')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const distribution = (__ENV.DISTRIBUTION || 'same-room').toLowerCase();

if (distribution !== 'same-room' && distribution !== 'distributed') {
  throw new Error('DISTRIBUTION must be same-room or distributed');
}
if (distribution === 'distributed' && roomIds.length < 2) {
  throw new Error('distributed mode requires at least two CHAT_ROOM_IDS');
}

const sendDuration = new Trend('chat_send_duration', true);

export const options = {
  scenarios: {
    concurrent_send: {
      executor: 'constant-arrival-rate',
      rate: positiveInteger('RATE', 25),
      timeUnit: '1s',
      duration: __ENV.DURATION || '1m',
      preAllocatedVUs: positiveInteger('PRE_ALLOCATED_VUS', 50),
      maxVUs: positiveInteger('MAX_VUS', 200),
    },
  },
  tags: {
    api: 'chat',
    operation: 'send',
    distribution,
  },
};

const headers = {
  Authorization: `Bearer ${accessToken}`,
  'Content-Type': 'application/json',
};

export default function () {
  const iteration = exec.scenario.iterationInTest;
  const roomId = distribution === 'same-room'
    ? roomIds[0]
    : roomIds[iteration % roomIds.length];

  const response = http.post(
    `${baseUrl}/api/v1/chat-rooms/${roomId}/messages`,
    JSON.stringify({
      clientMessageId: uuidV4(),
      type: 'TEXT',
      content: `k6-concurrent-${distribution}-${iteration}`,
      mediaIds: [],
    }),
    { headers, tags: { endpoint: 'chat_message_send', room_distribution: distribution } },
  );

  sendDuration.add(response.timings.duration, { room_distribution: distribution });
  check(response, {
    'concurrent send returns 201': (result) => result.status === 201,
    'concurrent send returns message id': (result) => Number(result.json('data.messageId')) > 0,
  }, { room_distribution: distribution });
}

function required(name) {
  const value = __ENV[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function positiveInteger(name, fallback) {
  const value = Number.parseInt(__ENV[name] || `${fallback}`, 10);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function uuidV4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}
