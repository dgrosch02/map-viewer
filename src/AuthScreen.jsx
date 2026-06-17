import { useEffect, useRef, useState } from 'react';

// --- Helpers ---------------------------------------------------------------

// Normalize a raw phone string into E.164 (Twilio Verify requires this).
// Defaults bare 10-digit numbers to US (+1).
function normalizePhone(raw) {
  const trimmed = (raw || '').trim();
  if (trimmed.startsWith('+')) {
    return '+' + trimmed.slice(1).replace(/[^\d]/g, '');
  }
  const digits = trimmed.replace(/[^\d]/g, '');
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  return digits ? '+' + digits : '';
}

async function postJSON(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* no body */
  }
  if (!res.ok) {
    throw new Error(data.error || data.details || `Something went wrong (${res.status})`);
  }
  return data;
}

// --- Main component --------------------------------------------------------

function AuthScreen({ onAuthSuccess }) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [step, setStep] = useState('phone'); // 'phone' | 'code' | 'success'

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resendIn, setResendIn] = useState(0);

  const codeInputRef = useRef(null);

  // Resend cooldown countdown
  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setInterval(() => setResendIn((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [resendIn]);

  // Focus the code field when entering that step
  useEffect(() => {
    if (step === 'code' && codeInputRef.current) {
      codeInputRef.current.focus();
    }
  }, [step]);

  const switchMode = (next) => {
    if (next === mode) return;
    setMode(next);
    setError('');
    setStep('phone');
    setCode('');
  };

  const sendCode = async () => {
    setError('');
    const e164 = normalizePhone(phone);
    if (e164.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid phone number.');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError('Please enter your name.');
      return;
    }

    setLoading(true);
    try {
      await postJSON('/api/auth/send-code', { phoneNumber: e164 });
      setStep('code');
      setResendIn(30);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async () => {
    setError('');
    if (code.trim().length < 4) {
      setError('Please enter the code we sent you.');
      return;
    }

    setLoading(true);
    try {
      const e164 = normalizePhone(phone);
      const payload = { phoneNumber: e164, code: code.trim() };
      if (mode === 'signup' && name.trim()) {
        payload.name = name.trim();
      }
      const data = await postJSON('/api/auth/verify-code', payload);

      // Brief confirmation before entering the map
      setStep('success');
      setTimeout(() => {
        onAuthSuccess(data.user || { phoneNumber: e164, name: name.trim() || null });
      }, 1100);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  const resend = async () => {
    if (resendIn > 0 || loading) return;
    setError('');
    setLoading(true);
    try {
      await postJSON('/api/auth/send-code', { phoneNumber: normalizePhone(phone) });
      setResendIn(30);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const goBackToPhone = () => {
    setStep('phone');
    setCode('');
    setError('');
  };

  const onKeyDown = (e, handler) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handler();
    }
  };

  const labelStyle = {
    display: 'block',
    fontSize: '12px',
    fontWeight: 500,
    letterSpacing: '0.02em',
    color: '#8A8F98',
    marginBottom: '8px',
  };

  const tabStyle = (active) => ({
    flex: 1,
    padding: '9px 0',
    background: active ? 'rgba(255,255,255,0.08)' : 'transparent',
    border: 'none',
    borderRadius: '8px',
    color: active ? '#FFFFFF' : '#7A7F88',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: 600,
    letterSpacing: '0.01em',
    transition: 'all 0.2s',
  });

  return (
    <div className="sn-auth-root">
      {/* Layered background */}
      <div className="sn-aurora" />
      <div className="sn-aurora sn-aurora-2" />
      <div className="sn-auth-dots" />

      {/* Scattered tactical streaks */}
      <div className="sn-streaks">
        <span className="sn-streak" style={{ top: '12%', left: '8%', width: '180px', transform: 'rotate(-28deg)', opacity: 0.5 }} />
        <span className="sn-streak" style={{ top: '22%', right: '12%', width: '120px', transform: 'rotate(34deg)', opacity: 0.35 }} />
        <span className="sn-streak" style={{ top: '64%', left: '6%', width: '240px', transform: 'rotate(-18deg)', opacity: 0.4 }} />
        <span className="sn-streak" style={{ bottom: '14%', right: '9%', width: '200px', transform: 'rotate(22deg)', opacity: 0.5 }} />
        <span className="sn-streak sn-streak-thin" style={{ top: '40%', right: '24%', width: '90px', transform: 'rotate(-44deg)', opacity: 0.3 }} />
        <span className="sn-streak sn-streak-thin" style={{ bottom: '30%', left: '20%', width: '140px', transform: 'rotate(12deg)', opacity: 0.3 }} />
        <span className="sn-streak sn-streak-thin" style={{ top: '8%', left: '46%', width: '70px', transform: 'rotate(58deg)', opacity: 0.25 }} />
      </div>

      <div className="sn-auth-vignette" />

      {/* Minimal top bar */}
      <div className="sn-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <SilverNorthMark />
          <span style={{ fontSize: '15px', fontWeight: 600, letterSpacing: '0.04em', color: '#F4F5F7' }}>
            SilverNorth
          </span>
        </div>
      </div>

      {/* Center card */}
      <div className="sn-auth-center">
        <div className="sn-card">
          <div style={{ marginBottom: '26px' }}>
            <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 600, color: '#F8F9FB', letterSpacing: '-0.01em' }}>
              {step === 'success'
                ? "You're all set"
                : mode === 'signin'
                  ? 'Welcome back'
                  : 'Create your account'}
            </h1>
            <p style={{ margin: '10px 0 0', fontSize: '14px', color: '#8A8F98', lineHeight: 1.55 }}>
              {step === 'phone' && 'Use your phone number to see live tracking on your map.'}
              {step === 'code' && `Enter the 6-digit code we texted to ${normalizePhone(phone)}.`}
              {step === 'success' && 'Signing you in…'}
            </p>
          </div>

          {/* Mode tabs (hidden during success) */}
          {step !== 'success' && (
            <div style={{ display: 'flex', gap: '6px', marginBottom: '26px', padding: '4px', background: 'rgba(255,255,255,0.04)', borderRadius: '10px' }}>
              <button style={tabStyle(mode === 'signin')} onClick={() => switchMode('signin')}>Sign in</button>
              <button style={tabStyle(mode === 'signup')} onClick={() => switchMode('signup')}>Sign up</button>
            </div>
          )}

          {/* Error banner */}
          {error && (
            <div className="sn-error">{error}</div>
          )}

          {/* STEP: phone */}
          {step === 'phone' && (
            <div>
              {mode === 'signup' && (
                <div style={{ marginBottom: '18px' }}>
                  <label style={labelStyle}>Your name</label>
                  <input
                    className="sn-input"
                    type="text"
                    placeholder="Jane Doe"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => onKeyDown(e, sendCode)}
                  />
                </div>
              )}

              <div style={{ marginBottom: '20px' }}>
                <label style={labelStyle}>Phone number</label>
                <input
                  className="sn-input"
                  type="tel"
                  inputMode="tel"
                  placeholder="+1 (555) 010-0199"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  onKeyDown={(e) => onKeyDown(e, sendCode)}
                />
              </div>

              <button className="sn-btn-primary" disabled={loading} onClick={sendCode}>
                {loading ? <Spinner /> : 'Send code'}
              </button>

              <p className="sn-fineprint">
                We&apos;ll text you a verification code. Message and data rates may apply.
              </p>
            </div>
          )}

          {/* STEP: code */}
          {step === 'code' && (
            <div>
              <div style={{ marginBottom: '20px' }}>
                <label style={labelStyle}>Verification code</label>
                <input
                  ref={codeInputRef}
                  className="sn-input sn-code-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••••"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, ''))}
                  onKeyDown={(e) => onKeyDown(e, verifyCode)}
                />
              </div>

              <button className="sn-btn-primary" disabled={loading} onClick={verifyCode}>
                {loading ? <Spinner /> : 'Verify'}
              </button>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '18px' }}>
                <button className="sn-link" onClick={goBackToPhone} disabled={loading}>
                  &larr; Change number
                </button>
                <button className="sn-link" onClick={resend} disabled={loading || resendIn > 0}>
                  {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
                </button>
              </div>
            </div>
          )}

          {/* STEP: success */}
          {step === 'success' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '14px 0 6px' }}>
              <div className="sn-success-ring">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
                  <path d="M4 12.5L9.5 18L20 6.5" stroke="#0A0A0B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SilverNorthMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path d="M12 2L21 21H3L12 2Z" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M12 9L16.5 19H7.5L12 9Z" fill="#FFFFFF" />
    </svg>
  );
}

function Spinner() {
  return <span className="sn-spinner" aria-label="loading" />;
}

export default AuthScreen;
