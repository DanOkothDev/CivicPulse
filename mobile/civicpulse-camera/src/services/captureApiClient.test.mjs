import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError, createApiClient } from './apiClient.ts';

const capture = {
  captureId: '23e6fa40-7314-4c79-8582-6180665d6428',
  capturedAt: '2026-12-19T14:25:30.000Z',
  latitude: -1.2864,
  longitude: 36.8172,
  accuracy: 4.5,
  photoUri: 'file:///private/captures/photo.jpg',
};

function response(overrides = {}) {
  return {
    capture_id: capture.captureId,
    captured_at: capture.capturedAt,
    latitude: capture.latitude,
    longitude: capture.longitude,
    accuracy: capture.accuracy,
    created_at: '2026-12-20T10:15:00+00:00',
    draft_id: 38,
    draft_expires_at: '2026-12-22T10:15:00+00:00',
    ...overrides,
  };
}

const reportInput = {
  category_id: 4,
  description: 'A damaged road needs repair.',
  address: 'Ngong Road',
  landmark: 'Near the market',
  lat: -1.2864,
  lon: 36.8172,
};

function reportResponse(overrides = {}) {
  return {
    id: 126,
    category: { id: reportInput.category_id, name: 'Roads', icon: 'road' },
    description: reportInput.description,
    address: reportInput.address,
    landmark: reportInput.landmark,
    status: 'reported',
    location: { lat: reportInput.lat, lon: reportInput.lon },
    area_id: null,
    county_id: 2,
    county: { id: 2, name: 'Nairobi', code: '047' },
    department_id: null,
    department: null,
    photo_url: 'https://civicpulse.example/media/report.jpg',
    created_by: 12,
    assigned_to: null,
    due_date: null,
    report_count: 1,
    duplicate_of: null,
    ai_suggested_category: null,
    classification_feedback: null,
    is_following: true,
    created_at: '2026-12-20T10:15:00+00:00',
    updated_at: '2026-12-20T10:15:00+00:00',
    ...overrides,
  };
}

function clientWithResponse(json, status = 201) {
  const requests = [];
  const nativeUploads = [];
  const client = createApiClient(
    'https://civicpulse.example',
    async (url, options) => {
      requests.push({ url, options });
      return Response.json(json, { status });
    },
    async (uri, url, options) => {
      nativeUploads.push({ uri, url, options });
      return { status, body: JSON.stringify(json), headers: {} };
    },
  );
  return { client, requests, nativeUploads };
}

describe('capture upload API client', () => {
  it('loads categories with validated server-provided category IDs', async () => {
    const categories = [
      { id: 2, name: 'Drainage', icon: 'water' },
      { id: 7, name: 'Roads', icon: null },
    ];
    const { client, requests, nativeUploads } = clientWithResponse(categories);

    assert.deepEqual(await client.categories.list(), categories);
    assert.equal(requests[0].url, 'https://civicpulse.example/api/v1/categories');
    assert.equal(requests[0].options.method, 'GET');
    assert.equal(nativeUploads.length, 0);
  });

  it('rejects malformed category catalogs', async () => {
    for (const body of [
      {},
      [{ id: 0, name: 'Roads', icon: 'road' }],
      [{ id: 1, name: '  ', icon: 'road' }],
      [{ id: 1, name: 'Roads', icon: false }],
    ]) {
      const { client } = clientWithResponse(body);
      await assert.rejects(client.categories.list(), { code: 'invalid_response' });
    }
  });

  it('sends the photo and capture metadata through the native multipart upload API', async () => {
    const { client, requests, nativeUploads } = clientWithResponse(response());
    const result = await client.captures.uploadCapture('resident.jwt.token', capture);

    const { uri, url, options } = nativeUploads[0];
    assert.equal(uri, capture.photoUri);
    assert.equal(url, 'https://civicpulse.example/api/v1/captures');
    assert.equal(options.httpMethod, 'POST');
    assert.equal(options.uploadType, 'MULTIPART');
    assert.equal(options.fieldName, 'photo');
    assert.equal(options.mimeType, 'image/jpeg');
    assert.equal(options.headers.Authorization, 'Bearer resident.jwt.token');
    assert.equal(options.headers.Accept, 'application/json');
    assert.equal(options.headers['Content-Type'], undefined);
    assert.deepEqual(options.parameters, {
      capture_id: capture.captureId,
      captured_at: capture.capturedAt,
      latitude: '-1.2864',
      longitude: '36.8172',
      accuracy: '4.5',
    });
    assert.equal(requests.length, 0);
    assert.equal(result.draft_id, 38);
    assert.equal(result.draft_expires_at, '2026-12-22T10:15:00+00:00');
  });

  it('accepts both newly created and idempotent backend responses', async () => {
    for (const status of [201, 200]) {
      const { client } = clientWithResponse(response(), status);
      const result = await client.captures.uploadCapture('resident.jwt.token', capture);
      assert.equal(result.capture_id, capture.captureId);
      assert.equal(result.created_at, '2026-12-20T10:15:00+00:00');
      assert.equal(result.draft_id, 38);
      assert.equal(result.draft_expires_at, '2026-12-22T10:15:00+00:00');
    }
  });

  it('omits absent optional fields and supports PNG photos', async () => {
    const pngCapture = {
      ...capture,
      latitude: null,
      longitude: null,
      accuracy: null,
      photoUri: 'file:///private/captures/photo.png',
    };
    const { client, nativeUploads } = clientWithResponse(response({
      latitude: null,
      longitude: null,
      accuracy: null,
    }));

    await client.captures.uploadCapture('resident.jwt.token', pngCapture);
    assert.equal(nativeUploads[0].uri, pngCapture.photoUri);
    assert.equal(nativeUploads[0].options.mimeType, 'image/png');
    assert.deepEqual(nativeUploads[0].options.parameters, {
      capture_id: pngCapture.captureId,
      captured_at: pngCapture.capturedAt,
    });
  });

  it('rejects malformed or mismatched upload responses', async () => {
    const malformed = clientWithResponse({ capture_id: capture.captureId });
    await assert.rejects(
      malformed.client.captures.uploadCapture('resident.jwt.token', capture),
      { code: 'invalid_response' },
    );

    const mismatched = clientWithResponse(response({
      capture_id: 'bc5a8e8d-4c77-41ca-8845-022736a7bc46',
    }));
    await assert.rejects(
      mismatched.client.captures.uploadCapture('resident.jwt.token', capture),
      { code: 'capture_id_mismatch' },
    );
  });

  it('rejects invalid JSON from the native upload response', async () => {
    const client = createApiClient(
      'https://civicpulse.example',
      fetch,
      async () => ({ status: 201, body: '<html>not json</html>', headers: {} }),
    );

    await assert.rejects(
      client.captures.uploadCapture('resident.jwt.token', capture),
      { code: 'invalid_response', status: 201 },
    );
  });

  it('rejects missing, null, malformed, or invalid draft metadata', async () => {
    const invalidMetadata = [
      { draft_id: undefined },
      { draft_id: null },
      { draft_id: 0 },
      { draft_id: -1 },
      { draft_id: 1.5 },
      { draft_id: Number.MAX_SAFE_INTEGER + 1 },
      { draft_id: '38' },
      { draft_expires_at: undefined },
      { draft_expires_at: null },
      { draft_expires_at: 'not-a-timestamp' },
      { draft_expires_at: '2026-13-40T99:99:99Z' },
    ];
    for (const metadata of invalidMetadata) {
      const { client } = clientWithResponse(response(metadata));
      await assert.rejects(
        client.captures.uploadCapture('resident.jwt.token', capture),
        { code: 'invalid_response' },
      );
    }
  });

  it('preserves network and HTTP errors as ApiError values', async () => {
    const offline = createApiClient('https://civicpulse.example', fetch, async () => {
      throw new TypeError('network internals');
    });
    await assert.rejects(
      offline.captures.uploadCapture('resident.jwt.token', capture),
      { code: 'network_error', status: 0 },
    );

    for (const status of [422, 429, 503]) {
      const failing = createApiClient(
        'https://civicpulse.example',
        fetch,
        async () => ({
          status,
          body: JSON.stringify({
            error: { code: `http_${status}`, message: `Failure ${status}` },
          }),
          headers: {},
        }),
      );
      await assert.rejects(
        failing.captures.uploadCapture('resident.jwt.token', capture),
        (error) => error instanceof ApiError
          && error.status === status
          && error.code === `http_${status}`,
      );
    }
  });

  it('reports an aborted upload as a retryable timeout', async () => {
    const originalSetTimeout = globalThis.setTimeout;
    const originalClearTimeout = globalThis.clearTimeout;
    globalThis.setTimeout = (callback) => {
      callback();
      return 1;
    };
    globalThis.clearTimeout = () => {};
    try {
      const timedOut = createApiClient(
        'https://civicpulse.example',
        fetch,
        async (_uri, _url, options) => {
          assert.equal(options.signal.aborted, true);
          throw new Error('aborted');
        },
      );
      await assert.rejects(
        timedOut.captures.uploadCapture('resident.jwt.token', capture),
        { code: 'timeout', status: 0 },
      );
    } finally {
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    }
  });

  it('rejects invalid local capture data before sending a request', async () => {
    let requestCount = 0;
    let fileFactoryCount = 0;
    const client = createApiClient('https://civicpulse.example', async () => {
      requestCount += 1;
      return Response.json(response());
    }, async () => {
      fileFactoryCount += 1;
      throw new Error('Should not upload invalid data.');
    });

    await assert.rejects(
      client.captures.uploadCapture('resident.jwt.token', {
        ...capture,
        latitude: 12,
        longitude: null,
      }),
      { code: 'validation_error', status: 422 },
    );
    assert.equal(requestCount, 0);
    assert.equal(fileFactoryCount, 0);
  });

  it('submits a draft using the report JSON contract and accepts 200 and 201', async () => {
    for (const status of [200, 201]) {
      const { client, requests } = clientWithResponse(reportResponse(), status);
      const result = await client.captures.submitDraft('resident.jwt.token', 38, reportInput);

      const { url, options } = requests[0];
      assert.equal(url, 'https://civicpulse.example/api/v1/reports/drafts/38/submit');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer resident.jwt.token');
      assert.equal(options.headers.Accept, 'application/json');
      assert.equal(options.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(options.body), reportInput);
      assert.equal(result.id, 126);
      assert.equal(result.status, 'reported');
      assert.equal(result.created_by, 12);
      assert.equal(result.location.lat, reportInput.lat);
    }
  });

  it('rejects invalid draft IDs and report payloads before making requests', async () => {
    let requestCount = 0;
    const client = createApiClient('https://civicpulse.example', async () => {
      requestCount += 1;
      return Response.json(reportResponse());
    }, () => ({ append() {} }));

    for (const draftId of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '38']) {
      await assert.rejects(
        client.captures.submitDraft('resident.jwt.token', draftId, reportInput),
        { code: 'validation_error', status: 422 },
      );
    }

    const invalidInputs = [
      { category_id: 0 },
      { category_id: 1.5 },
      { description: 123 },
      { description: 'x'.repeat(501) },
      { address: null },
      { address: 'x'.repeat(256) },
      { landmark: false },
      { landmark: 'x'.repeat(121) },
      { lat: -90.01 },
      { lat: Number.NaN },
      { lon: 180.01 },
      { lon: Number.POSITIVE_INFINITY },
    ];
    for (const override of invalidInputs) {
      await assert.rejects(
        client.captures.submitDraft('resident.jwt.token', 38, {
          ...reportInput,
          ...override,
        }),
        { code: 'validation_error', status: 422 },
      );
    }
    assert.equal(requestCount, 0);
  });

  it('rejects malformed report submission responses', async () => {
    const invalidResponses = [
      null,
      [],
      {},
      { ...reportResponse(), id: 0 },
      { ...reportResponse(), id: Number.MAX_SAFE_INTEGER + 1 },
      { ...reportResponse(), id: '126' },
      { ...reportResponse(), status: '' },
      { ...reportResponse(), status: '   ' },
      { ...reportResponse(), status: null },
      { ...reportResponse(), created_by: 0 },
      { ...reportResponse(), created_by: true },
    ];
    for (const body of invalidResponses) {
      const { client } = clientWithResponse(body);
      await assert.rejects(
        client.captures.submitDraft('resident.jwt.token', 38, reportInput),
        { code: 'invalid_response' },
      );
    }
  });

  it('preserves report submission HTTP and network errors', async () => {
    for (const status of [410, 422]) {
      const client = createApiClient(
        'https://civicpulse.example',
        async () => Response.json({
          error: { code: `http_${status}`, message: `Failure ${status}` },
        }, { status }),
      );
      await assert.rejects(
        client.captures.submitDraft('resident.jwt.token', 38, reportInput),
        (error) => error instanceof ApiError
          && error.status === status
          && error.code === `http_${status}`,
      );
    }

    const offline = createApiClient('https://civicpulse.example', async () => {
      throw new TypeError('network internals');
    });
    await assert.rejects(
      offline.captures.submitDraft('resident.jwt.token', 38, reportInput),
      { code: 'network_error', status: 0 },
    );
  });
});
