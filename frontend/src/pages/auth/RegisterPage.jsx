import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Eye, EyeOff, Home, Lock, Mail, MapPin, ShieldCheck, UserRound } from 'lucide-react';
import { api } from '../../services/api';

const GRADIENT = 'bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C]';
const INPUT =
  'w-full pl-10 pr-4 py-2.5 bg-white text-xs sm:text-sm text-[#4a4a4a] rounded-xl border border-[#cfe9f0] focus:border-[#1B8FC0] focus:ring-2 focus:ring-[#38C6DC]/30 focus:outline-none transition-all';
const INITIAL_FIELDS = {
  name: '',
  email: '',
  county_id: '',
  area_id: '',
  password: '',
  confirmPassword: '',
};

export default function RegisterPage() {
  const [fields, setFields] = useState(INITIAL_FIELDS);
  const [counties, setCounties] = useState([]);
  const [countiesLoading, setCountiesLoading] = useState(true);
  const [countiesError, setCountiesError] = useState('');
  const [countyRetry, setCountyRetry] = useState(0);
  const [areas, setAreas] = useState([]);
  const [areasLoading, setAreasLoading] = useState(true);
  const [areasError, setAreasError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreed, setAgreed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [deliveryUnavailable, setDeliveryUnavailable] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setCountiesLoading(true);
    setCountiesError('');
    api.reference
      .getCounties()
      .then((records) => {
        if (active) setCounties(Array.isArray(records) ? records : []);
      })
      .catch((cause) => {
        if (active) setCountiesError(cause.message || 'Please try again.');
      })
      .finally(() => {
        if (active) setCountiesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [countyRetry]);

  useEffect(() => {
    let active = true;
    setAreasLoading(true);
    setAreasError('');
    api.reference
      .getAreas()
      .then((records) => {
        if (active) setAreas(Array.isArray(records) ? records : []);
      })
      .catch((cause) => {
        if (active) setAreasError(cause.message || 'Ward list is currently unavailable.');
      })
      .finally(() => {
        if (active) setAreasLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedCountyId = fields.county_id ? Number(fields.county_id) : null;
  const countyAreas = selectedCountyId === null
    ? []
    : areas.filter(
        (area) => area.county_id !== null
          && area.county_id !== undefined
          && area.county_id !== ''
          && Number(area.county_id) === selectedCountyId,
      );

  const update = (event) => {
    const { name, value } = event.target;
    setFields((previous) => (
      name === 'county_id'
        ? { ...previous, county_id: value, area_id: '' }
        : { ...previous, [name]: value }
    ));
  };

  async function submit(event) {
    event.preventDefault();
    setError('');

    if (!fields.name.trim() || !fields.email.trim() || !fields.county_id || !fields.password || !fields.confirmPassword) {
      setError('Please fill in all required fields.');
      return;
    }

    if (fields.password.length < 10 || fields.password.length > 128) {
      setError('Password must be between 10 and 128 characters.');
      return;
    }

    if (fields.password !== fields.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (!agreed) {
      setError('Please agree to the community reporting terms to continue.');
      return;
    }

    const payload = {
      name: fields.name,
      email: fields.email,
      password: fields.password,
      county_id: Number(fields.county_id),
    };
    if (fields.area_id) {
      payload.area_id = Number(fields.area_id);
    }

    setBusy(true);
    try {
      const result = await api.auth.register(payload);
      setDeliveryUnavailable(result?.email_status === 'unavailable');
      setSent(true);
    } catch (cause) {
      setError(cause.message || 'We could not create your account. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError('');
    try {
      await api.auth.resendVerification(fields.email);
      setResent(true);
    } catch (cause) {
      setError(cause.code === 'rate_limited' ? 'Please wait before requesting another email.' : 'We could not send another email right now. Try again shortly.');
    } finally {
      setBusy(false);
    }
  }

  const countyUnavailable = countiesLoading || Boolean(countiesError) || counties.length === 0;
  const wardDisabled = !fields.county_id || areasLoading || Boolean(areasError) || countyAreas.length === 0;
  const submitDisabled = busy || !agreed || countyUnavailable;

  return (
    <div
      className="min-h-screen bg-[#E6F5F8] flex items-center justify-center p-4 sm:p-6 lg:p-8"
      style={{ fontFamily: "'Montserrat', ui-sans-serif, system-ui, sans-serif" }}
    >
      <div className="w-full max-w-5xl bg-white rounded-3xl shadow-[0_30px_60px_-25px_rgba(11,90,156,0.45)] border border-[#cfe9f0] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[600px]">
        <div className={`lg:col-span-5 ${GRADIENT} text-white p-8 sm:p-10 flex flex-col justify-between relative overflow-hidden`}>
          <div aria-hidden="true" className="absolute -top-24 -right-24 h-72 w-72 rounded-full bg-white/10 pointer-events-none" />
          <div aria-hidden="true" className="absolute bottom-24 -left-10 h-40 w-40 rounded-full bg-white/10 pointer-events-none" />
          <div aria-hidden="true" className="absolute bottom-20 right-10 h-12 w-12 rotate-12 rounded-2xl bg-white/25 shadow-lg pointer-events-none" />
          <div aria-hidden="true" className="absolute bottom-40 right-24 h-7 w-7 rotate-12 rounded-xl bg-white/25 shadow-lg pointer-events-none" />

          <div className="relative z-10">
            <Link
              to="/"
              className="inline-flex items-center gap-3 mb-8 bg-white rounded-2xl px-3 py-2 shadow-[0_8px_20px_-10px_rgba(0,0,0,0.4)] hover:brightness-105 transition"
              title="Back to the home page"
            >
              <div>
                <h3 className="font-extrabold text-base text-[#0B5A9C] leading-tight">CivicPulse</h3>
                <p className="text-[11px] text-[#5F5F5F]">Public infrastructure</p>
              </div>
            </Link>

            <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight text-white mb-4">
              Make a difference in your community.
            </h1>
            <p className="text-xs text-white/90 leading-relaxed max-w-sm">
              Create a resident account to report problems with roads, water, lighting and other public services, and follow progress toward a solution.
            </p>
          </div>

          <div className="relative z-10 bg-white/15 backdrop-blur-md rounded-2xl p-4 border border-white/30 my-6">
            <p className="text-sm font-semibold text-white">Join your community on CivicPulse</p>
            <p className="text-xs text-white/90 mt-2 leading-relaxed">
              Verify your email to get started. Official accounts require an administrator invitation.
            </p>
          </div>

          <div className="relative z-10 flex flex-wrap items-center gap-4 pt-4 border-t border-white/25 text-[11px] text-white/90 font-medium">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>Secure registration</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Verified email</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-between">
          <div>
            {sent ? (
              <div aria-live="polite">
                <div className="mb-8">
                  <h2 className="text-3xl font-extrabold text-[#5F5F5F] tracking-tight">Check your email</h2>
                  <p className="text-sm text-[#5F5F5F] mt-2">
                    {deliveryUnavailable
                      ? <>Your account was created, but we could not queue the verification email to <strong>{fields.email}</strong>. Request a new email below.</>
                      : <>We sent a verification link to <strong>{fields.email}</strong>. Verify your email before signing in. The link expires in 24 hours.</>}
                  </p>
                </div>

                {resent && (
                  <p role="status" className="mb-4 rounded-2xl border border-[#cfe9f0] bg-[#E6F5F8] p-3.5 text-xs text-[#5F5F5F]">
                    If an unverified account exists, a new verification email has been requested. Check your inbox shortly.
                  </p>
                )}
                {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

                <button
                  type="button"
                  disabled={busy || resent}
                  onClick={resend}
                  className="w-full flex items-center rounded-full bg-[#7FD0E0]/70 hover:bg-[#7FD0E0] p-1 pr-12 text-base font-semibold text-[#5F5F5F] transition-colors disabled:opacity-60"
                >
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-[#38C6DC] bg-[#E6F5F8] text-[#1B8FC0]">
                    {busy ? <span className="h-4 w-4 rounded-full border-2 border-[#38C6DC]/40 border-t-[#1B8FC0] animate-spin" /> : <Mail className="w-5 h-5" />}
                  </span>
                  <span className="flex-1 text-center">
                    {busy ? 'Sending...' : resent ? 'Email requested' : 'Resend verification email'}
                  </span>
                </button>
                <Link
                  to="/login"
                  className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B8FC0] hover:text-[#0B5A9C] hover:underline"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  Return to sign in
                </Link>
              </div>
            ) : (
              <>
                <div className="mb-8">
                  <h2 className="text-3xl font-extrabold text-[#5F5F5F] tracking-tight">Create an account</h2>
                  <p className="text-sm text-[#5F5F5F] mt-2">
                    Enter your details to join your community on CivicPulse.
                  </p>
                </div>

                <form onSubmit={submit} className="space-y-4">
                  <div>
                    <label htmlFor="register-name" className="block text-xs font-bold text-[#5F5F5F] mb-1.5">
                      Full name <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <UserRound className="w-4 h-4 text-[#1B8FC0] absolute left-3.5 top-3.5 pointer-events-none" />
                      <input
                        id="register-name"
                        className={INPUT}
                        name="name"
                        autoComplete="name"
                        required
                        maxLength={120}
                        value={fields.name}
                        onChange={update}
                        placeholder="Enter your full name"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="register-email" className="block text-xs font-bold text-[#5F5F5F] mb-1.5">
                      Email address <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#1B8FC0] absolute left-3.5 top-3.5 pointer-events-none" />
                      <input
                        id="register-email"
                        className={INPUT}
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        maxLength={255}
                        value={fields.email}
                        onChange={update}
                        placeholder="Enter your email"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="min-w-0">
                      <label htmlFor="register-county" className="block text-xs font-bold text-[#5F5F5F] mb-1.5">
                        County <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-[#1B8FC0] absolute left-3.5 top-3.5 pointer-events-none" />
                        <select
                          id="register-county"
                          name="county_id"
                          required
                          disabled={countyUnavailable}
                          value={fields.county_id}
                          onChange={update}
                          aria-describedby="register-county-status"
                          className={`${INPUT} appearance-none cursor-pointer pr-10 disabled:cursor-not-allowed disabled:bg-slate-50`}
                        >
                          <option value="">
                            {countiesLoading
                              ? 'Loading counties...'
                              : countiesError
                                ? 'Counties unavailable'
                                : counties.length === 0
                                  ? 'No counties available'
                                  : 'Select your county'}
                          </option>
                          {counties.map((county) => (
                            <option key={county.id} value={county.id}>
                              {county.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-4 h-4 text-[#7a8a90] absolute right-3.5 top-3.5 pointer-events-none" />
                      </div>
                      <p
                        id="register-county-status"
                        role={countiesError ? 'alert' : undefined}
                        className={`mt-1 text-[11px] ${countiesError ? 'text-rose-700' : 'text-[#7a8a90]'}`}
                      >
                        {countiesLoading
                          ? 'Loading the county list...'
                          : countiesError
                            ? `Could not load counties: ${countiesError}`
                            : counties.length === 0
                              ? 'County selection is temporarily unavailable.'
                              : 'Choose the county where you live.'}
                      </p>
                      {countiesError && (
                        <button
                          type="button"
                          onClick={() => setCountyRetry((attempt) => attempt + 1)}
                          className="mt-1 text-[11px] font-bold text-[#0B5A9C] hover:underline"
                        >
                          Try loading counties again
                        </button>
                      )}
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="register-area" className="block text-xs font-bold text-[#5F5F5F] mb-1.5">
                        Ward <span className="font-normal text-[#7a8a90]">(optional)</span>
                      </label>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-[#1B8FC0] absolute left-3.5 top-3.5 pointer-events-none" />
                        <select
                          id="register-area"
                          name="area_id"
                          disabled={wardDisabled}
                          value={fields.area_id}
                          onChange={update}
                          aria-describedby="register-area-status"
                          className={`${INPUT} appearance-none cursor-pointer pr-10 disabled:cursor-not-allowed disabled:bg-slate-50`}
                        >
                          <option value="">
                            {!fields.county_id
                              ? 'Select a county first'
                              : areasLoading
                                ? 'Loading wards...'
                                : areasError
                                  ? 'Wards unavailable'
                                  : countyAreas.length === 0
                                    ? 'No wards available'
                                    : 'Not sure / skip'}
                          </option>
                          {countyAreas.map((area) => (
                            <option key={area.id} value={area.id}>
                              {area.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-4 h-4 text-[#7a8a90] absolute right-3.5 top-3.5 pointer-events-none" />
                      </div>
                      <p id="register-area-status" className="mt-1 text-[11px] text-[#7a8a90]">
                        {!fields.county_id
                          ? 'Optional. Pick a county to view its wards.'
                          : areasLoading
                            ? 'Loading available wards...'
                            : areasError
                              ? 'You can continue without choosing a ward.'
                              : countyAreas.length === 0
                                ? 'No wards listed for this county yet. You can skip this.'
                                : 'Optional. Leave blank if you are unsure.'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="min-w-0">
                      <label htmlFor="register-password" className="block text-xs font-bold text-[#5F5F5F] mb-1.5">
                        Password <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#1B8FC0] absolute left-3.5 top-3.5 pointer-events-none" />
                        <input
                          id="register-password"
                          className={`${INPUT} pr-10`}
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={10}
                          maxLength={128}
                          value={fields.password}
                          onChange={update}
                          placeholder="At least 10 characters"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((current) => !current)}
                          aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}
                          className="absolute right-3 top-3 text-[#7a8a90] hover:text-[#0B5A9C] transition-colors"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <p className="mt-1 text-xs text-[#7a8a90]">Use at least 10 characters.</p>
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="register-confirm-password" className="block text-xs font-bold text-[#5F5F5F] mb-1.5">
                        Confirm password <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#1B8FC0] absolute left-3.5 top-3.5 pointer-events-none" />
                        <input
                          id="register-confirm-password"
                          className={INPUT}
                          name="confirmPassword"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={10}
                          maxLength={128}
                          value={fields.confirmPassword}
                          onChange={update}
                          placeholder="Enter it again"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-1">
                    <label className="flex items-start gap-2 cursor-pointer text-xs text-[#5F5F5F]">
                      <input
                        type="checkbox"
                        checked={agreed}
                        onChange={(event) => setAgreed(event.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded accent-[#1B8FC0]"
                      />
                      <span>
                        I agree to the community reporting terms and will only report real problems.
                      </span>
                    </label>
                  </div>

                  {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

                  <button
                    type="submit"
                    disabled={submitDisabled}
                    className="w-full flex items-center rounded-full bg-[#7FD0E0]/70 hover:bg-[#7FD0E0] p-1 pr-12 text-base font-semibold text-[#5F5F5F] transition-colors disabled:opacity-60 disabled:hover:bg-[#7FD0E0]/70"
                  >
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-[#38C6DC] bg-[#E6F5F8] text-[#1B8FC0]">
                      {busy ? <span className="h-4 w-4 rounded-full border-2 border-[#38C6DC]/40 border-t-[#1B8FC0] animate-spin" /> : <ArrowRight className="w-5 h-5" />}
                    </span>
                    <span className="flex-1 text-center">
                      {busy ? 'Creating account...' : 'Create resident account'}
                    </span>
                  </button>
                </form>
              </>
            )}

            <div className="mt-5 p-3.5 bg-[#E6F5F8] rounded-2xl border border-[#cfe9f0] text-center text-xs">
              <span className="text-[#5F5F5F]">Already have an account? </span>
              <Link to="/login" className="font-bold text-[#0B5A9C] hover:underline inline-flex items-center gap-1">
                <span>Sign in</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <Link
              to="/"
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B8FC0] hover:text-[#0B5A9C] hover:underline"
            >
              <Home className="h-3.5 w-3.5" />
              Return to landing page
            </Link>
          </div>

          <div className="pt-6 mt-6 border-t border-[#cfe9f0] flex flex-wrap items-center justify-between text-[11px] text-[#7a8a90] gap-2">
            <span>© {new Date().getFullYear()} CivicPulse. All rights reserved.</span>
            <div className="flex gap-4">
              <a href="#" className="hover:text-[#0B5A9C]">Privacy policy</a>
              <a href="#" className="hover:text-[#0B5A9C]">Terms of service</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
