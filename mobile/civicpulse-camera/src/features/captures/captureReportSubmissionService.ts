import type {
  ReportSubmissionInput,
  ReportSubmissionResponse,
} from '../../services/apiClient';
import type { AuthSession } from '../auth/authService';
import type { StoredCapture } from './captureStorage';

export type CaptureReportSubmissionFields = Omit<ReportSubmissionInput, 'lat' | 'lon'>;

export type CaptureSubmissionEligibility =
  | { eligible: true }
  | {
    eligible: false;
    reason:
      | 'sign_in_required'
      | 'capture_not_owned'
      | 'not_uploaded'
      | 'already_submitted'
      | 'draft_unavailable'
      | 'draft_expired'
      | 'location_unavailable';
  };

export type CaptureReportSubmissionResult = {
  reportId: number;
  reportStatus: string;
  alreadySubmitted: boolean;
  photoDeleted: boolean;
  photoCleanupError: string | null;
};

export interface CaptureReportSubmissionStorage {
  getCapture(captureId: string, accountUserId: number): Promise<StoredCapture | null>;
  markCaptureSubmitted(
    captureId: string,
    accountUserId: number,
    draftId: number,
    reportId: number,
    reportStatus: string,
  ): Promise<boolean>;
  deletePhotoAfterSubmission(
    captureId: string,
    accountUserId: number,
    reportId: number,
  ): Promise<boolean>;
}

export interface CaptureReportSubmissionApi {
  submitDraft(
    token: string,
    draftId: number,
    input: ReportSubmissionInput,
  ): Promise<ReportSubmissionResponse>;
}

export type CaptureReportSubmissionDependencies = {
  storage: CaptureReportSubmissionStorage;
  api: CaptureReportSubmissionApi;
  isSessionCurrent: (session: AuthSession) => boolean;
  now?: () => Date;
};

export class CaptureSubmissionError extends Error {
  readonly code: string;
  readonly status: number | null;

  constructor(code: string, message: string, status: number | null = null) {
    super(message);
    this.name = 'CaptureSubmissionError';
    this.code = code;
    this.status = status;
  }
}

export class CaptureSubmissionReceiptError extends CaptureSubmissionError {
  readonly reportId: number;
  readonly reportStatus: string;

  constructor(report: ReportSubmissionResponse, cause: unknown) {
    const detail = cause instanceof Error ? ` ${cause.message}` : '';
    super(
      'receipt_persistence_failed',
      `Report ${report.id} was created, but its confirmation could not be saved on this device.${detail}`,
    );
    this.name = 'CaptureSubmissionReceiptError';
    this.reportId = report.id;
    this.reportStatus = report.status;
  }
}

function isResidentSession(session: AuthSession): boolean {
  return Number.isSafeInteger(session.user.id)
    && session.user.id > 0
    && session.user.role === 'resident'
    && session.user.is_active
    && !session.user.must_change_password
    && typeof session.token === 'string'
    && session.token.length > 0;
}

export function getCaptureSubmissionEligibility(
  capture: StoredCapture,
  accountUserId: number | null,
  now: Date = new Date(),
): CaptureSubmissionEligibility {
  if (accountUserId === null) return { eligible: false, reason: 'sign_in_required' };
  if (capture.accountUserId !== accountUserId) {
    return { eligible: false, reason: 'capture_not_owned' };
  }
  if (capture.reportId !== null) return { eligible: false, reason: 'already_submitted' };
  if (capture.syncStatus !== 'uploaded') return { eligible: false, reason: 'not_uploaded' };
  if (!Number.isSafeInteger(capture.draftId) || (capture.draftId ?? 0) < 1) {
    return { eligible: false, reason: 'draft_unavailable' };
  }
  const expiry = capture.draftExpiresAt ? Date.parse(capture.draftExpiresAt) : Number.NaN;
  if (!Number.isFinite(expiry) || expiry <= now.getTime()) {
    return { eligible: false, reason: 'draft_expired' };
  }
  if (capture.latitude === null || capture.longitude === null
    || !Number.isFinite(capture.latitude) || !Number.isFinite(capture.longitude)
    || capture.latitude < -90 || capture.latitude > 90
    || capture.longitude < -180 || capture.longitude > 180) {
    return { eligible: false, reason: 'location_unavailable' };
  }
  return { eligible: true };
}

export class CaptureReportSubmissionService {
  private readonly dependencies: CaptureReportSubmissionDependencies;
  private readonly inFlight = new Map<string, Promise<CaptureReportSubmissionResult>>();

  constructor(dependencies: CaptureReportSubmissionDependencies) {
    this.dependencies = dependencies;
  }

  submitCapture(
    session: AuthSession,
    captureId: string,
    fields: CaptureReportSubmissionFields,
  ): Promise<CaptureReportSubmissionResult> {
    if (!isResidentSession(session) || !this.dependencies.isSessionCurrent(session)) {
      return Promise.reject(new CaptureSubmissionError(
        'session_changed',
        'Your resident session changed. Sign in again before submitting this capture.',
      ));
    }

    const key = `${session.user.id}:${captureId}`;
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const operation = this.submitOnce(session, captureId, fields);
    this.inFlight.set(key, operation);
    const clear = () => {
      if (this.inFlight.get(key) === operation) this.inFlight.delete(key);
    };
    void operation.then(clear, clear);
    return operation;
  }

  private async submitOnce(
    session: AuthSession,
    captureId: string,
    fields: CaptureReportSubmissionFields,
  ): Promise<CaptureReportSubmissionResult> {
    const accountUserId = session.user.id;
    const capture = await this.dependencies.storage.getCapture(captureId, accountUserId);
    if (!capture) {
      throw new CaptureSubmissionError(
        'capture_not_owned',
        'This capture is not available for the signed-in resident.',
      );
    }

    if (capture.accountUserId !== accountUserId) {
      throw new CaptureSubmissionError(
        'capture_not_owned',
        'This capture is not available for the signed-in resident.',
      );
    }

    if (capture.reportId !== null) {
      if (capture.syncStatus !== 'uploaded' || !capture.reportStatus?.trim()) {
        throw new CaptureSubmissionError(
          'receipt_invalid',
          'The saved report confirmation is incomplete. Your capture photo has been preserved.',
        );
      }
      return {
        reportId: capture.reportId,
        reportStatus: capture.reportStatus,
        alreadySubmitted: true,
        photoDeleted: false,
        photoCleanupError: null,
      };
    }

    const eligibility = getCaptureSubmissionEligibility(
      capture,
      accountUserId,
      this.dependencies.now?.() ?? new Date(),
    );
    if (!eligibility.eligible) {
      const messages: Record<Exclude<CaptureSubmissionEligibility, { eligible: true }>['reason'], string> = {
        sign_in_required: 'Sign in as the capture owner before submitting this report.',
        capture_not_owned: 'This capture is not available for the signed-in resident.',
        not_uploaded: 'This capture must finish uploading before it can be submitted as a report.',
        already_submitted: 'This capture has already been submitted as a report.',
        draft_unavailable: 'The server draft for this capture is unavailable.',
        draft_expired: 'This capture draft has expired and can no longer be submitted.',
        location_unavailable: 'This capture has no valid saved location and cannot be submitted.',
      };
      throw new CaptureSubmissionError(eligibility.reason, messages[eligibility.reason]);
    }

    if (!this.dependencies.isSessionCurrent(session)) {
      throw new CaptureSubmissionError(
        'session_changed',
        'Your resident session changed. Sign in again before submitting this capture.',
      );
    }

    const draftId = capture.draftId;
    const latitude = capture.latitude;
    const longitude = capture.longitude;
    if (draftId === null || latitude === null || longitude === null) {
      throw new CaptureSubmissionError(
        'capture_data_unavailable',
        'The saved draft or capture location is unavailable.',
      );
    }

    const report = await this.dependencies.api.submitDraft(session.token, draftId, {
      ...fields,
      lat: latitude,
      lon: longitude,
    });
    if (report.created_by !== accountUserId) {
      throw new CaptureSubmissionError(
        'report_owner_mismatch',
        'CivicPulse returned a report for a different resident. The capture photo was preserved.',
      );
    }

    let receiptSaved: boolean;
    try {
      receiptSaved = await this.dependencies.storage.markCaptureSubmitted(
        captureId,
        accountUserId,
        draftId,
        report.id,
        report.status,
      );
    } catch (error) {
      throw new CaptureSubmissionReceiptError(report, error);
    }
    if (!receiptSaved) throw new CaptureSubmissionReceiptError(report, null);

    try {
      if (!this.dependencies.isSessionCurrent(session)) {
        return {
          reportId: report.id,
          reportStatus: report.status,
          alreadySubmitted: false,
          photoDeleted: false,
          photoCleanupError: 'The local photo was preserved because the resident session changed during submission.',
        };
      }

      const photoDeleted = await this.dependencies.storage.deletePhotoAfterSubmission(
        captureId,
        accountUserId,
        report.id,
      );
      return {
        reportId: report.id,
        reportStatus: report.status,
        alreadySubmitted: false,
        photoDeleted,
        photoCleanupError: photoDeleted
          ? null
          : 'The report was saved, but the local photo could not be removed.',
      };
    } catch (error) {
      return {
        reportId: report.id,
        reportStatus: report.status,
        alreadySubmitted: false,
        photoDeleted: false,
        photoCleanupError: error instanceof Error
          ? `The report was saved, but the local photo could not be removed: ${error.message}`
          : 'The report was saved, but the local photo could not be removed.',
      };
    }
  }
}
