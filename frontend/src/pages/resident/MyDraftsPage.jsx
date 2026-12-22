import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Camera, RefreshCw } from "lucide-react";
import { api } from "../../services/api";

const CARD =
  "rounded-3xl border border-[#cfe9f0] bg-white/80 shadow-[0_10px_30px_-14px_rgba(11,90,156,0.35)]";
const GRADIENT = "bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C]";

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : date.toLocaleString();
}

function getExpiry(expiresAt, now) {
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry)) return { active: false, label: "Expiry unavailable" };

  const remaining = expiry - now;
  if (remaining <= 0) return { active: false, label: "Expired" };

  const minutes = Math.ceil(remaining / 60_000);
  if (minutes < 60) return { active: true, label: `Expires in ${minutes}m` };
  const hours = Math.ceil(remaining / 3_600_000);
  if (hours < 24) return { active: true, label: `Expires in ${hours}h` };
  const days = Math.floor(hours / 24);
  const leftoverHours = hours % 24;
  return {
    active: true,
    label: `Expires in ${days}d${leftoverHours ? ` ${leftoverHours}h` : ""}`,
  };
}

export function DraftPhotoPreview({ captureId }) {
  const [retry, setRetry] = useState(0);
  const [imageUrl, setImageUrl] = useState("");
  const [error, setError] = useState("");
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    setImageUrl("");
    setError("");
    setSessionExpired(false);

    api.captures
      .getPhoto(captureId)
      .then((blob) => {
        const nextUrl = URL.createObjectURL(blob);
        if (!active) {
          URL.revokeObjectURL(nextUrl);
          return;
        }
        objectUrl = nextUrl;
        setImageUrl(nextUrl);
      })
      .catch((photoError) => {
        if (!active) return;
        if (photoError.status === 401) {
          setSessionExpired(true);
          setError("Your resident session has expired. Sign in again to view this private photo.");
        } else if (photoError.code === "backend_offline") {
          setError("Could not reach CivicPulse. Check your connection and retry.");
        } else {
          setError("The original photo is unavailable right now.");
        }
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [captureId, retry]);

  if (error) {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-2xl bg-[#E6F5F8] p-5 text-center">
        <p className="text-sm text-[#5F5F5F]" role="alert">{error}</p>
        {sessionExpired && (
          <Link to="/login" className="text-xs font-bold text-[#0B5A9C] underline">
            Sign in
          </Link>
        )}
        <button
          type="button"
          onClick={() => setRetry((current) => current + 1)}
          className="inline-flex items-center gap-2 rounded-full border border-[#1B8FC0] px-4 py-2 text-xs font-bold text-[#0B5A9C] hover:bg-white"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry photo
        </button>
      </div>
    );
  }

  if (!imageUrl) {
    return (
      <div className="flex min-h-48 items-center justify-center rounded-2xl bg-[#E6F5F8] text-sm text-[#5F5F5F]" role="status">
        Loading original photo…
      </div>
    );
  }

  return (
    <img
      src={imageUrl}
      alt="Original captured photograph"
      onError={() => setError("The original photo could not be displayed.")}
      className="h-56 w-full rounded-2xl bg-[#E6F5F8] object-contain"
    />
  );
}

function DraftCard({ draft, now }) {
  const expiry = getExpiry(draft.expires_at, now);
  const hasLocation = draft.latitude != null && draft.longitude != null;

  return (
    <article className={`${CARD} overflow-hidden p-4 sm:p-5`} aria-label="Private camera draft">
      <DraftPhotoPreview
        key={draft.capture_id || draft.id}
        captureId={draft.capture_id || draft.id}
      />
      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F5F8] px-3 py-1 text-[11px] font-bold text-[#0B5A9C]">
            <Camera className="h-3.5 w-3.5" />
            Private camera draft
          </span>
          <h2 className="mt-3 text-lg font-extrabold text-[#5F5F5F]">
            {draft.category?.name || "Uncategorized draft"}
          </h2>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold ${
            expiry.active
              ? "bg-amber-50 text-amber-800"
              : "bg-rose-50 text-rose-800"
          }`}
          role="status"
        >
          {expiry.label}
        </span>
      </div>

      {draft.description && (
        <p className="mt-3 whitespace-pre-wrap text-sm text-[#5F5F5F]">
          {draft.description}
        </p>
      )}
      <dl className="mt-4 grid gap-2 text-xs text-[#5F5F5F] sm:grid-cols-2">
        <div>
          <dt className="font-bold">Captured</dt>
          <dd>{formatDate(draft.captured_at)}</dd>
        </div>
        <div>
          <dt className="font-bold">Draft expires</dt>
          <dd>{formatDate(draft.expires_at)}</dd>
        </div>
        {hasLocation && (
          <div>
            <dt className="font-bold">Location</dt>
            <dd>
              {draft.latitude}, {draft.longitude}
              {draft.accuracy != null && ` (±${draft.accuracy} m)`}
            </dd>
          </div>
        )}
      </dl>

      {expiry.active ? (
        <Link
          to={`/report/new?capture_draft_id=${encodeURIComponent(draft.id)}`}
          className={`mt-5 inline-flex items-center justify-center gap-2 rounded-full ${GRADIENT} px-5 py-2.5 text-xs font-bold text-white hover:brightness-110`}
        >
          Complete Report <ArrowRight className="h-4 w-4" />
        </Link>
      ) : (
        <p className="mt-5 text-xs font-semibold text-rose-800" role="note">
          This draft is not available for report submission.
        </p>
      )}
    </article>
  );
}

export default function MyDraftsPage() {
  const [drafts, setDrafts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sessionExpired, setSessionExpired] = useState(false);
  const [now, setNow] = useState(Date.now());
  const requestSequence = useRef(0);

  const loadDrafts = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError("");
    setSessionExpired(false);
    try {
      const response = await api.captures.listDrafts();
      if (sequence === requestSequence.current) {
        setDrafts(response.items || []);
      }
    } catch (loadError) {
      if (sequence === requestSequence.current) {
        setSessionExpired(loadError.status === 401);
        setError(loadError.message || "Could not load your private drafts.");
      }
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDrafts();
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      requestSequence.current += 1;
      window.clearInterval(timer);
    };
  }, [loadDrafts]);

  return (
    <main
      className="relative isolate overflow-hidden rounded-3xl bg-[#E6F5F8] p-6"
      style={{ fontFamily: "'Montserrat', ui-sans-serif, system-ui, sans-serif" }}
    >
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#5F5F5F]">
            My Drafts
          </h1>
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[#5F5F5F]">
            Private camera captures are not official reports. Review the original photo and details, then choose whether to complete a report.
          </p>
        </div>
        <button
          type="button"
          onClick={loadDrafts}
          disabled={loading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-[#1B8FC0] bg-white px-4 py-2.5 text-xs font-bold text-[#0B5A9C] hover:bg-[#f4fbfd] disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh drafts
        </button>
      </div>

      {loading ? (
        <div className={`${CARD} p-8 text-center text-sm text-[#5F5F5F]`} role="status">
          Loading your private drafts…
        </div>
      ) : error ? (
        <div className={`${CARD} p-8 text-center`} role="alert">
          <p className="text-sm text-rose-800">Could not load your drafts: {error}</p>
          {sessionExpired && (
            <Link to="/login" className="mt-3 inline-block text-xs font-bold text-[#0B5A9C] underline">
              Sign in
            </Link>
          )}
          <button
            type="button"
            onClick={loadDrafts}
            className="mt-4 rounded-full bg-[#0B5A9C] px-5 py-2.5 text-xs font-bold text-white"
          >
            Try again
          </button>
        </div>
      ) : drafts.length === 0 ? (
        <section className={`${CARD} p-8 text-center`}>
          <Camera className="mx-auto h-8 w-8 text-[#1B8FC0]" />
          <h2 className="mt-3 text-lg font-extrabold text-[#5F5F5F]">
            No active drafts
          </h2>
          <p className="mt-2 text-sm text-[#5F5F5F]">
            Uploaded camera captures will appear here for private review before you submit a report.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {drafts.map((draft) => (
            <DraftCard key={draft.id} draft={draft} now={now} />
          ))}
        </div>
      )}
    </main>
  );
}
