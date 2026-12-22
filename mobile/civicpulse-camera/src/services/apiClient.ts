import type { UploadOptions, UploadResult } from 'expo-file-system';

export type ApiUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  is_active: boolean;
  must_change_password: boolean;
};

export type LoginResponse = {
  token: string;
  user: ApiUser;
};

export type CaptureUploadInput = {
  captureId: string;
  capturedAt: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  photoUri: string;
};

export type CaptureUploadResponse = {
  capture_id: string;
  captured_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  created_at: string;
  draft_id: number;
  draft_expires_at: string;
};

export type ReportSubmissionInput = {
  category_id: number;
  description: string;
  address: string;
  landmark: string;
  lat: number;
  lon: number;
};

export type ReportSubmissionResponse = {
  id: number;
  status: string;
  created_by: number;
  [key: string]: unknown;
};

export type ReportCategory = {
  id: number;
  name: string;
  icon: string | null;
};

export type CaptureDraft = {
  id: number;
  capture_id: string;
  created_at: string;
  expires_at: string;
  captured_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  category: { id: number; name: string } | null;
  description: string | null;
  address: string | null;
  landmark: string | null;
  ai_category: { id: number; name: string } | null;
  ai_class_name: string | null;
  ai_confidence: number | null;
};

export type ResidentReport = {
  id: number;
  category: { id: number; name: string; icon: string | null };
  description: string | null;
  status: string;
  created_at: string;
};

export type PrivateCapturePhoto = {
  uri: string;
  cleanup: () => void;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(
    message: string,
    status: number,
    code: string,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type RequestOptions = {
  method?: string;
  body?: string | FormData;
  token?: string;
  timeoutMs?: number;
  expectedStatuses?: readonly number[];
};

type NativeUploadOptions = Omit<UploadOptions, 'uploadType'> & { uploadType: 'MULTIPART' };
type NativeUploadAdapter = (
  uri: string,
  url: string,
  options: NativeUploadOptions,
) => Promise<UploadResult>;
type PrivatePhotoCacheAdapter = (
  captureId: string,
  bytes: Uint8Array,
  mimeType: string,
) => Promise<PrivateCapturePhoto>;

async function uploadWithExpoFile(
  uri: string,
  url: string,
  options: NativeUploadOptions,
): Promise<UploadResult> {
  const { File, UploadType } = await import('expo-file-system');
  return new File(uri).upload(url, {
    ...options,
    uploadType: UploadType.MULTIPART,
  });
}

async function cachePrivateCapturePhoto(
  captureId: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<PrivateCapturePhoto> {
  const { File, Paths } = await import('expo-file-system');
  const extension = mimeType === 'image/png' ? 'png' : 'jpg';
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const file = new File(Paths.cache, `civicpulse-draft-${captureId}-${nonce}.${extension}`);
  await file.write(bytes);
  return {
    uri: file.uri,
    cleanup: () => {
      if (file.exists) file.delete();
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function normalizeApiBaseUrl(value?: string): string {
  const baseUrl = value?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new ApiError(
      'The API URL is not configured. Set EXPO_PUBLIC_API_BASE_URL and try again.',
      0,
      'api_not_configured',
    );
  }
  return /\/api\/v1$/i.test(baseUrl) ? baseUrl : `${baseUrl}/api/v1`;
}

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parts = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
  );
  if (!parts) return false;

  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const hour = Number(parts[4]);
  const minute = Number(parts[5]);
  const second = Number(parts[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysInMonth[month - 1]) return false;

  const timezone = parts[7];
  if (timezone !== 'Z') {
    const offsetHour = Number(timezone.slice(1, 3));
    const offsetMinute = Number(timezone.slice(4, 6));
    if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) {
      return false;
    }
  }
  return Number.isFinite(Date.parse(value));
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function validationError(message: string): ApiError {
  return new ApiError(message, 422, 'validation_error');
}

function validateUploadInput(capture: CaptureUploadInput): { name: string; type: string } {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(capture.captureId)) {
    throw validationError('The local capture ID is invalid.');
  }
  if (!isIsoTimestamp(capture.capturedAt)) {
    throw validationError('The capture timestamp is invalid.');
  }
  if ((capture.latitude === null) !== (capture.longitude === null)) {
    throw validationError('Latitude and longitude must be provided together.');
  }
  if (capture.latitude !== null
    && (!Number.isFinite(capture.latitude) || capture.latitude < -90 || capture.latitude > 90)) {
    throw validationError('The capture latitude is invalid.');
  }
  if (capture.longitude !== null
    && (!Number.isFinite(capture.longitude) || capture.longitude < -180 || capture.longitude > 180)) {
    throw validationError('The capture longitude is invalid.');
  }
  if (capture.accuracy !== null && (!Number.isFinite(capture.accuracy) || capture.accuracy < 0)) {
    throw validationError('The capture location accuracy is invalid.');
  }
  if (!capture.photoUri.trim()) {
    throw validationError('The capture photo URI is missing.');
  }

  const photoPath = capture.photoUri.split(/[?#]/, 1)[0] ?? capture.photoUri;
  const extension = photoPath.match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') {
    return { name: `${capture.captureId}.jpg`, type: 'image/jpeg' };
  }
  if (extension === 'png') {
    return { name: `${capture.captureId}.png`, type: 'image/png' };
  }
  throw validationError('The capture photo must be a JPEG or PNG image.');
}

function validateUploadResponse(value: unknown): CaptureUploadResponse {
  if (!isRecord(value)
    || typeof value.capture_id !== 'string'
    || !isIsoTimestamp(value.captured_at)
    || !isNullableFiniteNumber(value.latitude)
    || !isNullableFiniteNumber(value.longitude)
    || !isNullableFiniteNumber(value.accuracy)
    || !isIsoTimestamp(value.created_at)
    || !isPositiveSafeInteger(value.draft_id)
    || !isIsoTimestamp(value.draft_expires_at)) {
    throw new ApiError('CivicPulse returned an invalid capture response.', 200, 'invalid_response');
  }
  return {
    capture_id: value.capture_id,
    captured_at: value.captured_at,
    latitude: value.latitude,
    longitude: value.longitude,
    accuracy: value.accuracy,
    created_at: value.created_at,
    draft_id: value.draft_id,
    draft_expires_at: value.draft_expires_at,
  };
}

function parseNativeUploadResponse(result: UploadResult): unknown {
  let data: unknown = null;
  let invalidJson = false;
  try {
    data = JSON.parse(result.body);
  } catch {
    invalidJson = true;
  }

  if (result.status < 200 || result.status >= 300) {
    const error = isRecord(data) && isRecord(data.error) ? data.error : null;
    throw new ApiError(
      typeof error?.message === 'string' ? error.message : 'CivicPulse could not complete the request.',
      result.status,
      typeof error?.code === 'string' ? error.code : 'request_failed',
    );
  }

  if (result.status !== 200 && result.status !== 201) {
    throw new ApiError(
      'CivicPulse returned an unexpected response status.',
      result.status,
      'unexpected_status',
    );
  }

  if (invalidJson || data === null) {
    throw new ApiError('CivicPulse returned an empty response.', result.status, 'invalid_response');
  }
  return data;
}

function validateReportSubmissionInput(input: ReportSubmissionInput): void {
  if (!isRecord(input)) throw validationError('The report submission payload is invalid.');
  if (!isPositiveSafeInteger(input.category_id)) {
    throw validationError('The report category ID is invalid.');
  }
  if (typeof input.description !== 'string' || input.description.length > 500) {
    throw validationError('The report description must be 500 characters or fewer.');
  }
  if (typeof input.address !== 'string' || input.address.length > 255) {
    throw validationError('The report address must be 255 characters or fewer.');
  }
  if (typeof input.landmark !== 'string' || input.landmark.length > 120) {
    throw validationError('The report landmark must be 120 characters or fewer.');
  }
  if (typeof input.lat !== 'number' || !Number.isFinite(input.lat)
    || input.lat < -90 || input.lat > 90) {
    throw validationError('The report latitude must be from -90 to 90.');
  }
  if (typeof input.lon !== 'number' || !Number.isFinite(input.lon)
    || input.lon < -180 || input.lon > 180) {
    throw validationError('The report longitude must be from -180 to 180.');
  }
}

function validateReportSubmissionResponse(value: unknown): ReportSubmissionResponse {
  if (!isRecord(value)
    || !isPositiveSafeInteger(value.id)
    || typeof value.status !== 'string'
    || value.status.trim().length === 0
    || !isPositiveSafeInteger(value.created_by)) {
    throw new ApiError('CivicPulse returned an invalid report response.', 200, 'invalid_response');
  }
  return {
    ...value,
    id: value.id,
    status: value.status,
    created_by: value.created_by,
  };
}

function validateReportCategories(value: unknown): ReportCategory[] {
  if (!Array.isArray(value)) {
    throw new ApiError('CivicPulse returned an invalid category list.', 200, 'invalid_response');
  }
  return value.map((category) => {
    if (!isRecord(category)
      || !isPositiveSafeInteger(category.id)
      || typeof category.name !== 'string'
      || category.name.trim().length === 0
      || (category.icon !== null && typeof category.icon !== 'string')) {
      throw new ApiError('CivicPulse returned an invalid category list.', 200, 'invalid_response');
    }
    return {
      id: category.id,
      name: category.name,
      icon: category.icon,
    };
  });
}

function validateDraftList(value: unknown): CaptureDraft[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new ApiError('CivicPulse returned an invalid draft list.', 200, 'invalid_response');
  }
  return value.items.map((draft) => validateCaptureDraft(draft));
}

function validateCaptureDraft(value: unknown): CaptureDraft {
  type DraftCategory = { id: number; name: string } | null;
  const validCategory = (category: unknown): category is DraftCategory => (
    category === null
    || (isRecord(category)
      && isPositiveSafeInteger(category.id)
      && typeof category.name === 'string'
      && category.name.trim().length > 0)
  );
  if (!isRecord(value)
    || !isPositiveSafeInteger(value.id)
    || typeof value.capture_id !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.capture_id)
    || !isIsoTimestamp(value.created_at)
    || !isIsoTimestamp(value.expires_at)
    || !isIsoTimestamp(value.captured_at)
    || !isNullableFiniteNumber(value.latitude)
    || !isNullableFiniteNumber(value.longitude)
    || !isNullableFiniteNumber(value.accuracy)
    || !validCategory(value.category)
    || !validCategory(value.ai_category)
    || (value.description !== null && typeof value.description !== 'string')
    || (value.address !== null && typeof value.address !== 'string')
    || (value.landmark !== null && typeof value.landmark !== 'string')
    || (value.ai_class_name !== null && typeof value.ai_class_name !== 'string')
    || (value.ai_confidence !== null
      && (typeof value.ai_confidence !== 'number'
        || !Number.isFinite(value.ai_confidence)
        || value.ai_confidence < 0
        || value.ai_confidence > 1))) {
    throw new ApiError('CivicPulse returned an invalid draft.', 200, 'invalid_response');
  }
  return {
    id: value.id,
    capture_id: value.capture_id,
    created_at: value.created_at,
    expires_at: value.expires_at,
    captured_at: value.captured_at,
    latitude: value.latitude,
    longitude: value.longitude,
    accuracy: value.accuracy,
    category: value.category,
    description: value.description,
    address: value.address,
    landmark: value.landmark,
    ai_category: value.ai_category,
    ai_class_name: value.ai_class_name,
    ai_confidence: value.ai_confidence,
  };
}

function validateResidentReportList(value: unknown): ResidentReport[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new ApiError('CivicPulse returned an invalid report list.', 200, 'invalid_response');
  }
  return value.items.map((report) => {
    if (!isRecord(report)
      || !isPositiveSafeInteger(report.id)
      || !isRecord(report.category)
      || !isPositiveSafeInteger(report.category.id)
      || typeof report.category.name !== 'string'
      || (report.category.icon !== null && typeof report.category.icon !== 'string')
      || (report.description !== null && typeof report.description !== 'string')
      || typeof report.status !== 'string'
      || !isIsoTimestamp(report.created_at)) {
      throw new ApiError('CivicPulse returned an invalid report.', 200, 'invalid_response');
    }
    return {
      id: report.id,
      category: {
        id: report.category.id,
        name: report.category.name,
        icon: report.category.icon,
      },
      description: report.description,
      status: report.status,
      created_at: report.created_at,
    };
  });
}

export function createApiClient(
  configuredBaseUrl: string | undefined,
  fetcher: typeof fetch = fetch,
  nativeUpload: NativeUploadAdapter = uploadWithExpoFile,
  privatePhotoCache: PrivatePhotoCacheAdapter = cachePrivateCapturePhoto,
) {
  async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const url = `${normalizeApiBaseUrl(configuredBaseUrl)}${path}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (typeof options.body === 'string') headers['Content-Type'] = 'application/json';
    if (options.token) headers.Authorization = `Bearer ${options.token}`;

    let response: Response;
    let data: unknown = null;
    let invalidJson = false;
    const controller = options.timeoutMs === undefined ? null : new AbortController();
    const timeout = controller && options.timeoutMs !== undefined
      ? setTimeout(() => controller.abort(), options.timeoutMs)
      : null;
    try {
      response = await fetcher(url, {
        method: options.method ?? 'GET',
        headers,
        body: options.body,
        signal: controller?.signal,
      });
      try {
        data = await response.json();
      } catch (error) {
        if (controller?.signal.aborted) throw error;
        invalidJson = true;
      }
    } catch {
      if (controller?.signal.aborted) {
        throw new ApiError('The CivicPulse request timed out. It is safe to retry.', 0, 'timeout');
      }
      throw new ApiError(
        'Could not connect to CivicPulse. Check your internet connection and try again.',
        0,
        'network_error',
      );
    } finally {
      if (timeout !== null) clearTimeout(timeout);
    }

    if (!response.ok) {
      const error = isRecord(data) && isRecord(data.error) ? data.error : null;
      throw new ApiError(
        typeof error?.message === 'string' ? error.message : 'CivicPulse could not complete the request.',
        response.status,
        typeof error?.code === 'string' ? error.code : 'request_failed',
      );
    }

    if (options.expectedStatuses && !options.expectedStatuses.includes(response.status)) {
      throw new ApiError(
        'CivicPulse returned an unexpected response status.',
        response.status,
        'unexpected_status',
      );
    }

    if (invalidJson || data === null) {
      throw new ApiError('CivicPulse returned an empty response.', response.status, 'invalid_response');
    }
    return data as T;
  }

  return {
    auth: {
      login(email: string, password: string): Promise<LoginResponse> {
        return request('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
      },
      getCurrentUser(token: string): Promise<ApiUser> {
        return request('/auth/me', { token });
      },
    },
    categories: {
      async list(): Promise<ReportCategory[]> {
        return validateReportCategories(await request<unknown>('/categories'));
      },
    },
    captures: {
      async listDrafts(token: string): Promise<CaptureDraft[]> {
        return validateDraftList(await request<unknown>('/captures/drafts', { token }));
      },
      async downloadPhoto(token: string, captureId: string): Promise<PrivateCapturePhoto> {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(captureId)) {
          throw validationError('The capture ID is invalid.');
        }
        const url = `${normalizeApiBaseUrl(configuredBaseUrl)}/captures/${encodeURIComponent(captureId)}/photo`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 120_000);
        try {
          const response = await fetcher(url, {
            method: 'GET',
            headers: {
              Accept: 'image/jpeg, image/png',
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          });
          if (!response.ok) {
            let data: unknown = null;
            try {
              data = await response.json();
            } catch {
              data = null;
            }
            const error = isRecord(data) && isRecord(data.error) ? data.error : null;
            throw new ApiError(
              typeof error?.message === 'string'
                ? error.message
                : response.status === 401
                  ? 'Your resident session has expired. Sign in again to view this private photo.'
                  : 'The original capture photo is unavailable.',
              response.status,
              typeof error?.code === 'string' ? error.code : 'photo_unavailable',
            );
          }
          const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
          if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') {
            throw new ApiError('CivicPulse returned an unsupported capture photo.', response.status, 'invalid_response');
          }
          const bytes = new Uint8Array(await response.arrayBuffer());
          try {
            return await privatePhotoCache(captureId, bytes, mimeType);
          } catch {
            throw new ApiError('The original capture photo could not be saved for preview.', 0, 'photo_cache_error');
          }
        } catch (error) {
          if (error instanceof ApiError) throw error;
          if (controller.signal.aborted) {
            throw new ApiError('The CivicPulse request timed out. It is safe to retry.', 0, 'timeout');
          }
          throw new ApiError(
            'Could not connect to CivicPulse. Check your internet connection and try again.',
            0,
            'network_error',
          );
        } finally {
          clearTimeout(timeout);
        }
      },
      async uploadCapture(
        token: string,
        capture: CaptureUploadInput,
      ): Promise<CaptureUploadResponse> {
        const photo = validateUploadInput(capture);
        const parameters: Record<string, string> = {
          capture_id: capture.captureId,
          captured_at: capture.capturedAt,
        };
        if (capture.latitude !== null && capture.longitude !== null) {
          parameters.latitude = String(capture.latitude);
          parameters.longitude = String(capture.longitude);
        }
        if (capture.accuracy !== null) parameters.accuracy = String(capture.accuracy);

        const url = `${normalizeApiBaseUrl(configuredBaseUrl)}/captures`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 120_000);
        let uploadResult: UploadResult;
        try {
          uploadResult = await nativeUpload(capture.photoUri, url, {
            httpMethod: 'POST',
            uploadType: 'MULTIPART',
            fieldName: 'photo',
            mimeType: photo.type,
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${token}`,
            },
            parameters,
            signal: controller.signal,
          });
        } catch {
          if (controller.signal.aborted) {
            throw new ApiError('The CivicPulse request timed out. It is safe to retry.', 0, 'timeout');
          }
          throw new ApiError(
            'Could not connect to CivicPulse. Check your internet connection and try again.',
            0,
            'network_error',
          );
        } finally {
          clearTimeout(timeout);
        }

        const response = parseNativeUploadResponse(uploadResult);
        const validated = validateUploadResponse(response);
        if (validated.capture_id !== capture.captureId) {
          throw new ApiError(
            'CivicPulse returned a different capture ID than the one uploaded.',
            200,
            'capture_id_mismatch',
          );
        }
        return validated;
      },
      async submitDraft(
        token: string,
        draftId: number,
        input: ReportSubmissionInput,
      ): Promise<ReportSubmissionResponse> {
        if (!isPositiveSafeInteger(draftId)) {
          throw validationError('The report draft ID is invalid.');
        }
        validateReportSubmissionInput(input);
        const response = await request<unknown>(`/reports/drafts/${draftId}/submit`, {
          method: 'POST',
          token,
          body: JSON.stringify(input),
          expectedStatuses: [200, 201],
        });
        return validateReportSubmissionResponse(response);
      },
    },
    reports: {
      async listMine(token: string): Promise<ResidentReport[]> {
        const response = await request<unknown>('/reports?mine=true&page=1&per_page=200', { token });
        return validateResidentReportList(response);
      },
    },
  };
}

export const api = createApiClient(process.env.EXPO_PUBLIC_API_BASE_URL);
