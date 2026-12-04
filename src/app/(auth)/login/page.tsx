"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AtryumLogo } from "@/components/brand/atryum-logo";
import { translateAuthError } from "@/lib/auth-errors";

type Stage = "email" | "otp" | "verifying" | "success" | "password";

const RESEND_COOLDOWN_SECONDS = 60; // Supabase Auth rate-limita a 60s entre OTPs del mismo email
const LAST_EMAIL_KEY = "atryum:lastEmail";


export default function LoginPage() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("email");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [esDeApartamento, setEsDeApartamento] = useState(false);
  const [loading, setLoading] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [changingEmail, setChangingEmail] = useState(false);
  const [error, setError] = useState(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      return params.get("error") ? decodeURIComponent(params.get("error")!) : "";
    }
    return "";
  });
  const [cooldown, setCooldown] = useState(0);
  const [password, setPassword] = useState("");
  const otpInputRef = useRef<HTMLInputElement>(null);
  const emailInOtpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem(LAST_EMAIL_KEY);
    if (saved) setEmail(saved);
  }, []);

  // Focus al entrar a stage "otp"
  useEffect(() => {
    if (stage !== "otp") return;
    if (email && !changingEmail) {
      otpInputRef.current?.focus();
    } else {
      emailInOtpRef.current?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, changingEmail]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function getNextPath() {
    if (typeof window === "undefined") return "/dashboard";
    const next = new URLSearchParams(window.location.search).get("next");
    return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  }

  async function sendCode(targetEmail: string) {
    const supabase = createClient();
    const next = getNextPath();
    const redirectUrl =
      next !== "/dashboard"
        ? `${window.location.origin}/auth/confirm?next=${encodeURIComponent(next)}`
        : `${window.location.origin}/auth/confirm`;
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: targetEmail,
      options: {
        emailRedirectTo: redirectUrl,
      },
    });
    return sendError;
  }

  /**
   * Entrada con contraseña.
   *
   * El acceso principal sigue siendo el código por correo: es lo que usa un
   * residente que entra dos veces al mes y no quiere recordar nada. La
   * contraseña existe para quien entra todo el tiempo —administradores,
   * pruebas— y no quiere esperar un correo cada vez. Cada persona la crea desde
   * su propio perfil; nadie se la asigna.
   */
  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!email || !password) {
      setError("Escribe tu correo y tu contraseña.");
      return;
    }
    setLoading(true);
    const supabase = createClient();
    const correo = email.trim().toLowerCase();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: correo,
      password,
    });
    if (signInError) {
      setError(translateAuthError(signInError.message));
      setLoading(false);
      return;
    }
    localStorage.setItem(LAST_EMAIL_KEY, correo);
    setStage("success");
    router.push(getNextPath());
  }

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!email) {
      setError("Escribe tu correo primero.");
      return;
    }
    setLoading(true);

    const sendError = await sendCode(email);

    if (sendError) {
      setError(translateAuthError(sendError.message));
      setLoading(false);
      // Si es rate limit con tiempo específico, arrancar cooldown visual
      const rateMatch = sendError.message.match(/after (\d+) seconds?/i);
      if (rateMatch) {
        setCooldown(parseInt(rateMatch[1], 10));
        // Mostrar stage OTP igual — el user puede pegar un código anterior
        setStage("otp");
      }
      return;
    }

    localStorage.setItem(LAST_EMAIL_KEY, email);
    setStage("otp");
    setCodeSent(true);
    setChangingEmail(false);
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setLoading(false);
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!email) {
      setError("Escribe tu correo.");
      setChangingEmail(true);
      return;
    }
    if (token.length < 6) {
      setError("Escribe el código completo.");
      return;
    }

    setLoading(true);
    setStage("verifying");

    try {
      const supabase = createClient();
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token,
        type: "email",
      });

      if (verifyError) {
        setError(translateAuthError(verifyError.message));
        setStage("otp");
        setLoading(false);
        return;
      }

      localStorage.setItem(LAST_EMAIL_KEY, email);
      setStage("success");
      router.push(getNextPath());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error desconocido";
      setError(`No se pudo verificar: ${msg}`);
      setStage("otp");
      setLoading(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0 || loading) return;
    setError("");
    if (!email) {
      setError("Escribe tu correo primero.");
      setChangingEmail(true);
      return;
    }
    setLoading(true);
    const sendError = await sendCode(email);
    if (sendError) {
      setError(translateAuthError(sendError.message));
      // Si es rate limit con tiempo específico, respetar el cooldown del servidor
      const rateMatch = sendError.message.match(/after (\d+) seconds?/i);
      if (rateMatch) setCooldown(parseInt(rateMatch[1], 10));
    } else {
      localStorage.setItem(LAST_EMAIL_KEY, email);
      setCodeSent(true);
      setCooldown(RESEND_COOLDOWN_SECONDS);
    }
    setLoading(false);
  }

  function resetToEmail() {
    setStage("email");
    setToken("");
    setError("");
    setCooldown(0);
    setCodeSent(false);
    setChangingEmail(false);
  }

  function jumpToOtp() {
    setStage("otp");
    setError("");
    setChangingEmail(false);
  }

  const emailVisibleInOtp = !email || changingEmail;

  return (
    <div className="min-h-screen flex flex-col bg-frost">
      <header className="px-6 py-6 md:px-10 md:py-8">
        <AtryumLogo variant="horizontal" tone="color" className="text-[22px]" />
      </header>

      <main className="flex-1 flex items-center justify-center px-5 pb-12">
        <div className="w-full max-w-md">
          <div className="mb-8">
            <span className="font-meta-loose text-cyan">ACCESO · ATRYUM</span>
            <h1 className="mt-5 font-display text-[clamp(1.75rem,4vw,2.5rem)] leading-[1.1] tracking-[-0.03em] text-marine-deep">
              {stage === "success" ? (
                <>
                  Acceso <em className="font-editorial text-cyan">confirmado</em>.
                </>
              ) : stage === "otp" || stage === "verifying" ? (
                <>
                  Pega tu <em className="font-editorial text-cyan">código</em>.
                </>
              ) : (
                <>
                  Entra a tu <em className="font-editorial text-cyan">condominio</em>.
                </>
              )}
            </h1>
            <p className="mt-3 text-[15px] text-mute leading-relaxed">
              {stage === "email"
                ? "Te enviamos un código por correo. Sin contraseñas, sin complicaciones."
                : codeSent
                ? `Enviamos un código a ${email || "tu correo"}.`
                : "Si ya pediste un código por correo, pégalo aquí."}
            </p>
          </div>

          <div className="bg-card rounded-2xl border border-border p-6 md:p-7">
            {stage === "email" && (
              <>
                <form onSubmit={handleRequest} className="space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="email" className="font-meta text-mute">
                      CORREO ELECTRÓNICO
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="tu@correo.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value.replace(/\s/g, ""))}
                      required
                      autoFocus
                      autoComplete="email"
                      className="h-11 text-[15px]"
                    />
                  </div>
                  {error && <p className="text-[13px] text-destructive">{error}</p>}
                  <Button type="submit" className="w-full h-11" disabled={loading}>
                    {loading ? "Enviando..." : "Enviar código"}
                  </Button>
                </form>

                <div className="mt-5 pt-5 border-t border-border flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
                  <button
                    type="button"
                    onClick={jumpToOtp}
                    className="font-meta text-cyan-ink hover:text-marine-deep transition-colors"
                  >
                    YA TENGO UN CÓDIGO →
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setStage("password");
                    }}
                    className="font-meta text-mute hover:text-marine-deep transition-colors"
                  >
                    ENTRAR CON CONTRASEÑA
                  </button>
                </div>
              </>
            )}

            {stage === "password" && (
              <>
                <form onSubmit={handlePasswordLogin} className="space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="email-pwd" className="font-meta text-mute">
                      CORREO ELECTRÓNICO
                    </Label>
                    <Input
                      id="email-pwd"
                      type="email"
                      placeholder="tu@correo.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value.replace(/\s/g, ""))}
                      required
                      autoFocus
                      autoComplete="email"
                      className="h-11 text-[15px]"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pwd" className="font-meta text-mute">
                      CONTRASEÑA
                    </Label>
                    <Input
                      id="pwd"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      autoComplete="current-password"
                      className="h-11 text-[15px]"
                    />
                  </div>
                  {error && <p className="text-[13px] text-destructive">{error}</p>}
                  <Button type="submit" className="w-full h-11" disabled={loading}>
                    {loading ? "Entrando..." : "Entrar"}
                  </Button>
                </form>

                <div className="mt-5 pt-5 border-t border-border text-center space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setPassword("");
                      setStage("email");
                    }}
                    className="font-meta text-cyan-ink hover:text-marine-deep transition-colors"
                  >
                    ← ENTRAR CON UN CÓDIGO POR CORREO
                  </button>
                  <p className="text-[12px] text-mute">
                    ¿Nunca creaste una contraseña? Entra con el código y créala desde tu perfil.
                  </p>
                </div>
              </>
            )}

            {(stage === "otp" || stage === "verifying") && (
              <>
                <form onSubmit={handleVerify} className="space-y-5">
                  {emailVisibleInOtp ? (
                    <div className="space-y-2">
                      <Label htmlFor="email-otp" className="font-meta text-mute">
                        CORREO
                      </Label>
                      <Input
                        ref={emailInOtpRef}
                        id="email-otp"
                        type="email"
                        placeholder="tu@correo.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value.replace(/\s/g, ""))}
                        required
                        autoComplete="email"
                        disabled={loading}
                        className="h-11 text-[15px]"
                      />
                    </div>
                  ) : (
                    <div className="rounded-lg bg-cloud/40 border border-border px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-meta text-mute">CÓDIGO PARA</p>
                        <p className="mt-0.5 text-[14px] text-marine-deep truncate">{email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setChangingEmail(true)}
                        disabled={loading}
                        className="font-meta text-cyan hover:text-marine-deep transition-colors shrink-0"
                      >
                        CAMBIAR
                      </button>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="otp" className="font-meta text-mute">
                      CÓDIGO DEL CORREO
                    </Label>
                    <Input
                      ref={otpInputRef}
                      id="otp"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="one-time-code"
                      maxLength={10}
                      placeholder="········"
                      value={token}
                      onChange={(e) => {
                        // Un código con letras no es el del correo: es el de un apartamento, que va después de entrar.
                        setEsDeApartamento(/[a-z]/i.test(e.target.value));
                        const clean = e.target.value.replace(/\D/g, "").slice(0, 10);
                        setToken(clean);
                      }}
                      className="h-14 text-center text-[26px] tracking-[0.35em] font-mono font-medium"
                      required
                      disabled={loading}
                    />
                  </div>

                  {esDeApartamento ? (
                    <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] leading-relaxed text-amber-900">
                      Ese parece el código de un apartamento, el que tiene letras y guiones. Aquí va otro: el código de números que llega a tu correo. Primero entra con tu correo; el código del apartamento se canjea después, ya dentro.
                    </p>
                  ) : (
                    <div className="rounded-xl border border-cyan/25 bg-cyan/5 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-marine-deep space-y-1">
                      <p className="font-medium">¿El correo te llegó en otro teléfono o computadora?</p>
                      <p className="text-mute">
                        No toques el enlace del correo: solo lee el código numérico y escríbelo aquí arriba. Así entras en este dispositivo sin volver a empezar.
                      </p>
                    </div>
                  )}

                  {error && <p className="text-[13px] text-destructive">{error}</p>}

                  <Button type="submit" className="w-full h-11" disabled={loading}>
                    {stage === "verifying" ? "Verificando..." : "Verificar y entrar"}
                  </Button>
                </form>

                <div className="mt-6 pt-5 border-t border-border space-y-3 text-center">
                  <p className="text-[12px] text-mute leading-relaxed">
                    {codeSent
                      ? "También puedes hacer clic en el enlace del correo si lo abres en este mismo dispositivo."
                      : "¿Aún no tienes código? Pide uno nuevo."}
                  </p>
                  <div className="flex items-center justify-center gap-4 font-meta flex-wrap">
                    <button
                      type="button"
                      onClick={handleResend}
                      disabled={cooldown > 0 || loading}
                      className="text-cyan hover:text-marine-deep transition-colors disabled:opacity-40"
                    >
                      {cooldown > 0
                        ? `REENVIAR · ${cooldown}s`
                        : codeSent
                        ? "REENVIAR CÓDIGO"
                        : "ENVIAR CÓDIGO"}
                    </button>
                    <span className="text-mute/40" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={resetToEmail}
                      disabled={loading}
                      className="text-cyan hover:text-marine-deep transition-colors disabled:opacity-40"
                    >
                      VOLVER
                    </button>
                  </div>
                </div>
              </>
            )}

            {stage === "success" && (
              <div className="py-6 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-cyan/10">
                  <svg className="h-6 w-6 text-cyan" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                </div>
                <p className="text-[14px] text-mute">Redirigiendo al dashboard...</p>
              </div>
            )}
          </div>

          <p className="mt-8 text-center font-editorial text-mute text-[15px]">
            Un átrium dentro de cada A.
          </p>
          <p className="mt-3 text-center text-[13px] text-mute">
            <a href="/terminos" className="hover:text-marine-deep">Condiciones de uso</a>
            {" · "}
            <a href="/privacidad" className="hover:text-marine-deep">Privacidad</a>
          </p>
        </div>
      </main>
    </div>
  );
}
