import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { useNavigate } from 'react-router-dom';
import { createPageUrl } from '@/utils';
import { ChatSettings } from '@/entities/ChatSettings';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, User as UserIcon, Lock, Mail, Eye, EyeOff, ArrowLeft, CheckCircle2, Gift, RefreshCw } from 'lucide-react';
import { sendPasswordResetOtp, verifyOtpCode, completePasswordReset, sendEmailVerificationOtp } from '@/utils/authServices';

export default function Login() {
  const { login, register, isAuthenticated, user, reloadUser, logout } = useAuth();
  const navigate = useNavigate();
  
  const [isLogin, setIsLogin] = useState(true);
  
  // Forgot Password States
  const [forgotStep, setForgotStep] = useState(0); // 0 = closed, 1 = email, 2 = otp, 3 = new password
  const [resetSent, setResetSent] = useState(false);
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const otpInputRefs = useRef([]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [bgImage, setBgImage] = useState('');

  useEffect(() => {
    const fetchBg = async () => {
      try {
        const settings = await ChatSettings.list();
        if (settings && settings.length > 0 && settings[0].background_url) {
          setBgImage(settings[0].background_url);
        }
      } catch (err) {
        console.error("Failed to load background", err);
      }
    };
    fetchBg();
  }, []);

  // Proactively purge old heavy non-auth caches to avoid QuotaExceededError
  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
          const k = window.localStorage.key(i);
          if (k && (k.startsWith('chat_cache_') || k.startsWith('user_reg_') || k.startsWith('draft_kills_') || k.startsWith('bh_active_group_') || k.startsWith('bh_my_regs_cache'))) {
            try { window.localStorage.removeItem(k); } catch (e) {}
          }
        }
      }
    } catch (e) {}
  }, []);

  // Cooldown timer for resending OTP
  useEffect(() => {
    let timer;
    if (resendCooldown > 0) {
      timer = setInterval(() => {
        setResendCooldown((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email || !password || (!isLogin && !fullName)) {
      setError('Please fill in all fields');
      return;
    }
    if (!isLogin && password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    
    setLoading(true);
    setError(null);
    
    try {
      if (isLogin) {
        await login(email.trim(), password);
      } else {
        await register(email.trim(), password, fullName.trim());
        
        if (referralCode.trim()) {
          try {
            const { User } = await import('@/entities/User');
            const { Referral } = await import('@/entities/Referral');
            const { AppSettings } = await import('@/entities/AppSettings');
            
            const newUser = await User.me();
            if (newUser) {
              const inputCode = referralCode.trim().toUpperCase();
              const byUniqueId = await User.filter({ unique_id: inputCode }).catch(() => []);
              let referrer = byUniqueId.length > 0 ? byUniqueId[0] : null;
              
              if (!referrer) {
                const allUsers = await User.list("-created_date", 200).catch(() => []);
                referrer = allUsers.find(u => u.unique_id === inputCode);
              }
              
              if (referrer && referrer.id !== newUser.id) {
                let rewardAmount = 20;
                const settings = await AppSettings.filter({ setting_key: "referral_system" }).catch(() => []);
                if (settings.length > 0 && settings[0].setting_value) {
                  rewardAmount = parseInt(settings[0].setting_value) || 20;
                }
                
                await Referral.create({
                  referrer_id: referrer.id,
                  referrer_ign: referrer.ign || referrer.full_name || "Player",
                  referred_user_id: newUser.id,
                  referred_user_ign: newUser.ign || newUser.full_name || "Player",
                  status: "Pending",
                  reward_amount: rewardAmount,
                  reward_credited: false,
                  transferred: false
                });

                await User.updateMe({ referred_by: referrer.id });
              }
            }
          } catch (refErr) {
            console.error("Failed to process referral code during signup", refErr);
          }
        }
      }
      navigate(createPageUrl("Home"));
    } catch (err) {
      console.error('[Login.jsx] Auth error:', err);
      const msg = String(err?.message || '');
      if (isLogin) {
        if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password' || msg.includes('Invalid login credentials') || msg.includes('Invalid email or password') || msg.includes('Wrong Email or Password')) {
          setError('❌ Wrong Email or Password. Please check again.');
        } else if (err.code === 'auth/network-request-failed' || msg.includes('Failed to fetch') || msg.includes('network')) {
          setError('🌐 Network request failed. Please check your internet connection and retry.');
        } else if (err.code === 'auth/too-many-requests') {
          setError('⏳ Too many attempts. Please wait a moment and try again.');
        } else {
          setError(msg || '❌ Login failed. Please check your credentials or try again.');
        }
      } else {
        if (err.code === 'auth/email-already-in-use' || msg.includes('already')) {
          setError('Email already registered. Please login instead.');
        } else if (err.code === 'auth/network-request-failed' || msg.includes('Failed to fetch') || msg.includes('network')) {
          setError('🌐 Network request failed. Please check your internet connection and retry.');
        } else if (msg.includes('Password should be at least')) {
          setError('Password must be at least 6 characters long.');
        } else {
          setError(msg || 'Registration failed. Please try again.');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  // ----------------------------------------
  // FORGOT PASSWORD FLOW (3-STEP IN-APP OTP)
  // ----------------------------------------
  const handleRequestResetOtp = async (e) => {
    if (e) e.preventDefault();
    const cleanEmail = email.toLowerCase().trim();
    if (!cleanEmail) {
      setError('Please enter your registered email address');
      return;
    }

    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      await sendPasswordResetOtp(cleanEmail);
      setForgotStep(2);
      setResendCooldown(60);
      setOtpDigits(['', '', '', '', '', '']);
      setSuccessMsg(`6-digit code sent to ${cleanEmail}! Please check your inbox (and Spam folder).`);
    } catch (err) {
      console.error('Request OTP error:', err);
      setError(err.message || 'Failed to send verification code. Please check your email or try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (index, value) => {
    if (!/^\d*$/.test(value)) return;
    const newDigits = [...otpDigits];
    newDigits[index] = value.slice(-1);
    setOtpDigits(newDigits);
    setError(null);

    if (value && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e) => {
    e.preventDefault();
    const paste = e.clipboardData.getData('text').trim();
    if (/^\d{6}$/.test(paste)) {
      setOtpDigits(paste.split(''));
      otpInputRefs.current[5]?.focus();
    }
  };

  const handleVerifyOtp = async (e) => {
    if (e) e.preventDefault();
    const enteredOtp = otpDigits.join('');

    if (enteredOtp.length !== 6) {
      setError('Please enter all 6 digits of your code.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const cleanEmail = email.toLowerCase().trim();
      const verifyRes = await verifyOtpCode(cleanEmail, enteredOtp);

      if (verifyRes.valid) {
        setForgotStep(3);
        setError(null);
        setSuccessMsg('Code verified! Set your new password below.');
      } else {
        if (verifyRes.locked) {
          setOtpDigits(['', '', '', '', '', '']);
        }
        setError(verifyRes.message || 'Invalid or expired 6-digit code. Please verify the code or request a new one.');
      }
    } catch (err) {
      console.error('Verify OTP error:', err);
      setError(err.message || 'Failed to verify code.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveNewPassword = async (e) => {
    if (e) e.preventDefault();
    setError(null);

    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    const cleanEmail = email.toLowerCase().trim();

    try {
      await completePasswordReset(cleanEmail, newPassword, otpDigits.join(''));

      setForgotStep(0);
      setIsLogin(true);
      setSuccessMsg('🎉 Password updated successfully! Please login with your new password.');
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setOtpDigits(['', '', '', '', '', '']);
    } catch (err) {
      console.error('Save password error:', err);
      setError(err.message || 'Failed to update password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Cooldown timer for resend
  useEffect(() => {
    let timer;
    if (resendCooldown > 0) {
      timer = setTimeout(() => setResendCooldown(prev => prev - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  // ----------------------------------------
  // EMAIL VERIFICATION (AWS SES + SUPABASE)
  // ----------------------------------------
  const handleSendVerificationEmail = async () => {
    const targetEmail = user?.email || email;
    if (!targetEmail) return;
    setLoading(true);
    setError(null);
    setResetSent(false);
    try {
      await sendEmailVerificationOtp(targetEmail);
      setResetSent(true);
      setResendCooldown(60);
      setSuccessMsg(`Verification code sent to ${targetEmail}! Please check your email inbox.`);
    } catch (err) {
      console.error('Verification email error:', err);
      setError(err.message || 'Failed to send verification email.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    setLoading(true);
    setError(null);
    try {
      await supabase.auth.refreshSession().catch(() => {});
      await reloadUser();
      navigate(createPageUrl("Home"));
    } catch (err) {
      console.error('Check verification error:', err);
      setError(err.message || 'Failed to check verification status.');
    } finally {
      setLoading(false);
    }
  };

  // ----------------------------------------
  // RENDER HELPERS
  // ----------------------------------------

  const renderVerificationRequired = () => (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 text-center space-y-5">
      <div className="mb-4">
        <div className="w-16 h-16 bg-white/10 border border-white/20 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
          <Mail className="w-8 h-8 text-white" />
        </div>
        <h2 className="text-[26px] font-bold text-white tracking-wide">
          Verify Your Email
        </h2>
        <p className="text-white/80 text-[13px] mt-2">
          We've sent a verification link to:
        </p>
        <p className="text-white font-semibold text-sm mt-1 truncate">
          {user?.email}
        </p>
      </div>

      <div className="bg-white/5 border border-white/10 text-white/70 p-3.5 rounded-xl text-left text-[13px] leading-relaxed">
        <span className="text-white/90 font-medium">Instructions:</span> Please open your email inbox, click the verification link, and then tap "I Have Verified" below. Check your Spam folder if you don't see it.
      </div>

      {error && (
        <div className="bg-red-500/20 border border-red-500/50 text-red-100 px-4 py-3 rounded-xl text-xs text-left font-medium mb-4">
          {error}
        </div>
      )}

      {resetSent && (
        <div className="bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 px-4 py-3 rounded-xl flex items-center gap-2 text-xs font-semibold mb-4 text-left">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
          <span>Verification email sent! Please check your inbox.</span>
        </div>
      )}

      <div className="space-y-3 pt-2">
        <Button
          type="button"
          onClick={handleCheckEmailVerified}
          disabled={loading}
          className="w-full h-[52px] rounded-[16px] font-bold text-[16px] tracking-wide text-white border-t border-white/20 transition-all duration-200 hover:brightness-105 active:scale-[0.985] cursor-pointer shadow-lg shadow-black/40"
          style={{
            background: '#F35F03',
          }}
        >
          {loading ? <Loader2 className="w-6 h-6 animate-spin mx-auto" /> : "I Have Verified"}
        </Button>

        <Button
          type="button"
          onClick={handleSendVerificationEmail}
          disabled={loading || resendCooldown > 0}
          className="w-full h-11 rounded-xl text-white/95 border border-white/20 bg-white/5 hover:bg-white/10 text-xs font-bold transition-all disabled:opacity-40"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : (
            resendCooldown > 0 ? `Resend Link in ${resendCooldown}s` : "Resend Verification Email"
          )}
        </Button>

        <Button
          type="button"
          onClick={() => {
            logout(false);
            setError(null);
            setResetSent(false);
          }}
          variant="ghost"
          className="w-full text-white/60 hover:text-white text-xs font-bold transition-colors"
        >
          Log Out / Change Account
        </Button>
      </div>
    </div>
  );

  const renderForgotPasswordFlow = () => (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="mb-6">
        <button 
          type="button"
          onClick={() => { setForgotStep(0); setError(null); setSuccessMsg(null); }}
          className="text-white/70 hover:text-white flex items-center gap-1 text-sm mb-4 transition-colors focus:outline-none"
        >
          <ArrowLeft className="w-4 h-4" /> Back to login
        </button>
        <h1 className="text-[28px] font-bold text-white tracking-wide">
          {forgotStep === 3 ? 'Set New Password' : forgotStep === 2 ? 'Verify 6-Digit Code' : 'Forgot Password'}
        </h1>
        <p className="text-white/80 text-sm mt-1">
          {forgotStep === 3 
            ? 'Create a secure new password for your account.' 
            : forgotStep === 2 
              ? `Enter the 6-digit code sent to ${email}` 
              : 'Enter your registered email to receive a 6-digit OTP code.'}
        </p>
      </div>

      {error && (
        <div className="bg-red-500/20 border border-red-500/50 text-red-100 px-4 py-3 rounded-xl text-xs mb-5 font-medium leading-relaxed">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 p-4 rounded-xl flex items-start gap-3 mb-5 text-xs font-medium leading-relaxed">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400 mt-0.5" />
          <div>
            <p className="font-semibold text-white text-[13px] mb-1">Status</p>
            <p>{successMsg}</p>
          </div>
        </div>
      )}

      {/* STEP 1: Enter Email */}
      {forgotStep === 1 && (
        <form onSubmit={handleRequestResetOtp} className="space-y-4">
          <div className="relative">
            <Input
              type="email"
              placeholder="Registered Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full h-14 pl-5 pr-12 rounded-[14px] bg-[#141418] border-white/10 text-white placeholder:text-zinc-500 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 transition-all text-[15px]"
            />
            <Mail className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
          </div>

          <div className="pt-3">
            <Button
              type="submit"
              disabled={loading || !email}
              className="w-full h-[52px] rounded-[16px] font-bold text-[16px] tracking-wide text-white border-t border-white/20 transition-all duration-200 hover:brightness-105 active:scale-[0.985] cursor-pointer shadow-lg shadow-black/40 disabled:opacity-50"
              style={{
                background: '#F35F03',
              }}
            >
              {loading ? <Loader2 className="w-6 h-6 animate-spin mx-auto" /> : 'Get 6-Digit Code'}
            </Button>
          </div>
        </form>
      )}

      {/* STEP 2: Enter 6-digit OTP */}
      {forgotStep === 2 && (
        <div className="space-y-6">
          <form onSubmit={handleVerifyOtp} className="space-y-5">
            <div className="flex items-center justify-center gap-2" onPaste={handleOtpPaste}>
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => (otpInputRefs.current[idx] = el)}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  autoFocus={idx === 0}
                  className={`w-12 h-14 text-center text-xl font-bold font-mono rounded-[14px] border transition-all outline-none ${
                    digit 
                      ? 'bg-[#F35F03]/10 border-[#F35F03]/50 text-white shadow-sm ring-1 ring-[#F35F03]/30' 
                      : 'bg-[#141418] border-white/10 text-white focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40'
                  }`}
                />
              ))}
            </div>

            <Button
              type="submit"
              disabled={loading || otpDigits.join('').length !== 6}
              className="w-full h-[52px] rounded-[16px] font-bold text-[16px] tracking-wide text-white border-t border-white/20 transition-all duration-200 hover:brightness-105 active:scale-[0.985] cursor-pointer shadow-lg shadow-black/40 disabled:opacity-50"
              style={{
                background: '#F35F03',
              }}
            >
              {loading ? <Loader2 className="w-6 h-6 animate-spin mx-auto" /> : 'Verify & Continue'}
            </Button>
          </form>
          
          <div className="pt-2 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={handleRequestResetOtp}
              disabled={resendCooldown > 0 || loading}
              className="text-[#f97316] hover:text-[#ea580c] font-bold disabled:opacity-40 flex items-center gap-1.5 focus:outline-none"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{resendCooldown > 0 ? `Resend Code in ${resendCooldown}s` : 'Resend Code'}</span>
            </button>

            <button
              type="button"
              onClick={() => { setForgotStep(1); setError(null); setSuccessMsg(null); }}
              className="text-white/60 hover:text-white focus:outline-none"
            >
              Change Email
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Enter New Password */}
      {forgotStep === 3 && (
        <form onSubmit={handleSaveNewPassword} className="space-y-4">
          <div className="relative">
            <Input
              type={showPassword ? 'text' : 'password'}
              placeholder="New Password (min 6 characters)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              className="w-full h-14 pl-5 pr-12 rounded-[14px] bg-[#141418] border-white/10 text-white placeholder:text-zinc-500 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 transition-all text-[15px]"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white transition-colors focus:outline-none"
            >
              {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </button>
          </div>
          
          <div className="relative">
            <Input
              type={showPassword ? 'text' : 'password'}
              placeholder="Confirm New Password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              className="w-full h-14 pl-5 pr-12 rounded-[14px] bg-[#141418] border-white/10 text-white placeholder:text-zinc-500 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 transition-all text-[15px]"
            />
            <Lock className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
          </div>

          {confirmPassword.length > 0 && newPassword !== confirmPassword && (
            <p className="text-red-400 text-xs px-1">Passwords do not match.</p>
          )}
          {newPassword.length > 0 && newPassword.length < 6 && (
            <p className="text-amber-400 text-xs px-1">Password must be at least 6 characters.</p>
          )}

          <div className="pt-5">
            <Button
              type="submit"
              disabled={loading || newPassword.length < 6 || newPassword !== confirmPassword}
              className="w-full h-[52px] rounded-[16px] font-bold text-[16px] tracking-wide text-white border-t border-white/20 transition-all duration-200 hover:brightness-105 active:scale-[0.985] cursor-pointer shadow-lg shadow-black/40 disabled:opacity-50"
              style={{
                background: '#F35F03',
              }}
            >
              {loading ? <Loader2 className="w-6 h-6 animate-spin mx-auto" /> : 'Update Password'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );

  return (
    <div 
      className="min-h-screen flex items-center justify-center p-4 bg-black bg-cover bg-center bg-no-repeat relative transition-all duration-700"
      style={{ backgroundImage: bgImage ? `url(${bgImage})` : 'none' }}
    >
      <div className="absolute inset-0 bg-black/80" />
      
      <div 
        className="w-full max-w-[390px] relative z-10 rounded-[28px] p-8 overflow-hidden transition-all duration-500 bg-[#0c0c0e] border border-white/[0.08]"
        style={{
          boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.95), 0 0 0 1px rgba(255, 255, 255, 0.05)',
        }}
      >
        {isAuthenticated && user && !user.emailVerified && user.role !== 'admin' ? (
          renderVerificationRequired()
        ) : forgotStep > 0 ? (
          renderForgotPasswordFlow()
        ) : (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="mb-8">
              <h1 className="text-[32px] font-bold text-white tracking-wide">
                {isLogin ? 'Login' : 'Signup'}
              </h1>
              <p className="text-zinc-400 text-sm mt-1">
                {isLogin ? 'Welcome back please login to your account' : 'Create an account to join the tournament'}
              </p>
            </div>

            {error && (
              <div className="bg-red-500/20 border border-red-500/50 text-red-100 px-4 py-3 rounded-xl text-xs mb-6 font-medium">
                {error}
              </div>
            )}

            {successMsg && (
              <div className="bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 px-4 py-3 rounded-xl flex items-start gap-2.5 text-xs mb-6 font-medium leading-relaxed">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {!isLogin && (
                <div className="relative">
                  <Input
                    type="text"
                    placeholder="Full Name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full h-14 pl-5 pr-12 rounded-[14px] bg-[#141418] border-white/10 text-white placeholder:text-zinc-500 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 transition-all text-[15px]"
                  />
                  <UserIcon className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
                </div>
              )}

              <div className="relative">
                <Input
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-14 pl-5 pr-12 rounded-[14px] bg-[#141418] border-white/10 text-white placeholder:text-zinc-500 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 transition-all text-[15px]"
                />
                <Mail className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/70" />
              </div>

              <div className="relative">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-14 pl-5 pr-12 rounded-[14px] bg-[#141418] border-white/10 text-white placeholder:text-zinc-500 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 transition-all text-[15px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-white/70 hover:text-white transition-colors focus:outline-none"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>

              {!isLogin && (
                <div className="relative mt-2">
                  <Input
                    type="text"
                    placeholder="Referral Code (Optional)"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                    className="w-full h-14 pl-5 pr-12 rounded-[14px] bg-[#141418] border-white/10 text-white placeholder:text-zinc-500 focus:border-[#F35F03] focus:ring-1 focus:ring-[#F35F03]/40 transition-all text-[15px] font-mono uppercase"
                  />
                  <Gift className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
                </div>
              )}

              {isLogin && (
                <div className="flex items-center justify-between px-1 pt-1">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" id="remember" className="w-[18px] h-[18px] accent-[#F35F03] cursor-pointer rounded" />
                    <label htmlFor="remember" className="text-zinc-400 text-sm cursor-pointer select-none">
                      Remember me
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setForgotStep(1); setError(null); setSuccessMsg(null); }}
                    className="text-zinc-400 hover:text-white text-sm font-medium transition-colors focus:outline-none"
                  >
                    Forgot Password?
                  </button>
                </div>
              )}

              <div className="pt-5">
                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full h-[52px] rounded-[16px] font-bold text-[16px] tracking-wide text-white border-t border-white/20 transition-all duration-200 hover:brightness-105 active:scale-[0.985] cursor-pointer shadow-lg shadow-black/40"
                  style={{
                    background: '#F35F03',
                  }}
                >
                  {loading ? <Loader2 className="w-6 h-6 animate-spin mx-auto" /> : (isLogin ? 'Login' : 'Signup')}
                </Button>
              </div>
            </form>

            <div className="mt-8 text-center">
              <p className="text-zinc-400 text-[14px]">
                {isLogin ? "Don't have an account? " : "Already have an account? "}
                <button 
                  type="button"
                  onClick={() => { setIsLogin(!isLogin); setError(null); setSuccessMsg(null); }}
                  className="font-bold text-white hover:text-[#F35F03] transition-colors underline-offset-4 focus:outline-none"
                >
                  {isLogin ? 'Signup' : 'Login'}
                </button>
              </p>
            </div>
            
            {/* Footer note */}
            {isLogin && (
              <div className="mt-8 text-center">
                <p className="text-white/60 text-[11px] tracking-wider flex items-center justify-center gap-1">
                  Powered by <span className="font-bold flex items-center"><span className="text-white">Battle</span><span className="text-[#F35F03]">Hub</span></span>
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
