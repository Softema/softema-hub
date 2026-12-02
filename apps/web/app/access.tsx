'use client';

import React, { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, CheckCheck, Eye, EyeOff, Mail, Workflow, Users, CircleCheck, ShieldCheck, Sparkles } from 'lucide-react';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { requestPasswordReset, signIn, verifyTwoFactor } from '@softema/sign-in';
import { Brand } from './marketing';
import './marketing.css';

type Mode = 'login' | 'register' | 'reset';
// Inline so that a demo build drops the sign-in code completely.
const LIVE = process.env.NEXT_PUBLIC_APP_MODE === 'live';

function AccessAside() {
  return <aside className="a-aside"><div className="a-aside-top"><Workflow size={28} /><span>VÁŠ MARKETING. V SOUVISLOSTECH.</span></div><div className="a-aside-content"><h2>Všechno, co potřebujete.<br /><span>Na jednom místě.</span></h2><p>Získejte prostor pro svoje klienty, kampaně<br className="m-desktop-break" /> a další velké nápady.</p><div className="a-context-card"><div className="a-context-head"><span className="m-contact-avatar">JN</span><div><strong>Jan Novák</strong><small>Váš další spokojený klient</small></div><span className="m-chip">Klient</span></div><div className="a-context-step"><span><Users size={17} /></span><div><strong>Všechno začíná kontaktem</strong><small>Historie a poznámky v CRM</small></div><CheckCheck size={18} /></div><div className="a-context-step"><span><Mail size={17} /></span><div><strong>Pokračuje dobrou komunikací</strong><small>Správný e-mail ve správnou chvíli</small></div><CheckCheck size={18} /></div><div className="a-context-step"><span><Workflow size={17} /></span><div><strong>A navazuje dalším krokem</strong><small>Promyšlený automatizační scénář</small></div><CheckCheck size={18} /></div></div><div className="a-aside-checks"><span><Check size={15} />České prostředí</span><span><Check size={15} />Pro celý váš tým</span></div></div><p className="a-aside-bottom">Méně přepínání. Více výsledků.</p></aside>;
}


// false on the server and during hydration, true afterwards: inputs stay disabled until React handles them.
const subscribeNoop = () => () => {};
export const useHydrated = () => useSyncExternalStore(subscribeNoop, () => true, () => false);

/** Header, footer and the illustrated aside shared by all sign-in pages. */
export function AccessFrame({ children }: { children: React.ReactNode }) {
  return <div className="access-shell"><div className="a-main"><header className="a-header"><Brand /><Link className="a-back" href="/"><ArrowLeft size={16} />Zpět na web</Link></header><main className="a-form-wrap" id="obsah">{children}</main><footer className="a-footer"><span>© 2026 Softema Hub</span><Link href="/#otazky">Potřebujete poradit?</Link></footer></div><AccessAside /></div>;
}

/** Live only, shown after a request: on this computer the API writes e-mails into the .outbox folder instead of sending them. */
const mailNote = () => /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
  ? 'V lokální verzi se e-maily neodesílají. Najdete ho ve složce .outbox v projektu.'
  : 'E-mail by měl dorazit během několika minut. Pokud ho nevidíte, podívejte se i do složky Spam nebo Hromadné.';

/** Where to continue after signing in. A fixed list: an arbitrary URL from the query would be an open redirect. */
const afterSignIn = () => new URLSearchParams(window.location.search).get('dalsi') === 'pozvanka' ? '/pozvanka' : '/aplikace';

export function AuthPage({ mode }: { mode: Mode }) {
  const [step, setStep] = useState(1);
  const ready = useHydrated();
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [purpose, setPurpose] = useState('agentura');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  // Live only: second sign-in step for accounts with 2FA.
  const [challenge, setChallenge] = useState(false);
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);
  const [trust, setTrust] = useState(false);
  const register = mode === 'register';
  const reset = mode === 'reset';
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError('');
    if (LIVE && mode === 'login' && challenge) {
      setBusy(true);
      const failure = await verifyTwoFactor(code, backup, trust);
      if (failure) { setBusy(false); setError(failure); setCode(''); return; }
      window.location.assign(afterSignIn()); return;
    }
    if (LIVE && mode === 'login') {
      setBusy(true);
      const r = await signIn(email, password);
      setPassword('');
      if ('error' in r) { setBusy(false); setError(r.error); return; }
      if ('twoFactor' in r) { setBusy(false); setChallenge(true); return; }
      window.location.assign(afterSignIn()); return;
    }
    if (LIVE && reset) {
      setBusy(true);
      const failure = await requestPasswordReset(email);
      setBusy(false);
      if (failure) { setError(failure); return; }
      setComplete(true); return;
    }
    if (register && step === 1) {
      if (!name.trim()) { setError('Doplňte prosím své jméno.'); return; }
      setStep(2); return;
    }
    if (register && !workspace.trim()) { setError('Pojmenujte prosím svůj pracovní prostor.'); return; }
    setPassword('');
    if (mode === 'login') { window.location.assign('/aplikace'); return; }
    setComplete(true);
  }
  const title = challenge ? 'Ověření ve dvou krocích' : LIVE && reset ? complete ? 'Zkontrolujte svůj e-mail.' : 'Zapomenuté heslo?' : complete ? reset ? 'Takto by pokračovala obnova.' : 'Váš další krok? Podívat se dovnitř.' : reset ? 'Zapomenuté heslo?' : register ? step === 1 ? 'Váš marketing začíná tady.' : 'Dejte svému týmu prostor.' : 'Vítejte zpátky.';
  return <AccessFrame>{!complete && register && <div className="a-progress" aria-label={`Registrace, krok ${step} ze 2`}><span className={step === 1 ? 'active' : 'done'}><b>{step > 1 ? <Check size={13} /> : '1'}</b>Váš účet</span><i /><span className={step === 2 ? 'active' : ''}><b>2</b>Pracovní prostor</span></div>}{(reset || complete || challenge) && <span className="a-large-icon">{complete ? <CircleCheck /> : challenge ? <ShieldCheck /> : <Mail />}</span>}<span className="m-eyebrow">{challenge ? 'BEZPEČNÉ PŘIHLÁŠENÍ' : reset ? 'OBNOVA PŘÍSTUPU' : register ? 'VÁŠ NOVÝ ZAČÁTEK' : 'VÁŠ PRACOVNÍ PROSTOR'}</span><h1>{title}</h1><p className="a-intro">{challenge ? backup ? 'Zadejte jeden ze záložních kódů, které jste si uložili při zapnutí ověření. Každý platí jen jednou.' : 'Zadejte šestimístný kód z autentizační aplikace v telefonu.' : LIVE && reset ? complete ? 'Pokud k adrese existuje účet, poslali jsme na ni odkaz pro nastavení nového hesla.' : 'Zadejte e-mail svého účtu a pošleme vám odkaz pro nastavení nového hesla.' : complete ? reset ? 'V plné verzi by na zadaný e-mail přišel odkaz pro nastavení nového hesla.' : `${name.split(' ')[0] || 'Hotovo'}, prohlédněte si, jak může vypadat práce v Hubu.` : reset ? 'Zadejte svůj e-mail a projděte si ukázku obnovení přístupu.' : register ? step === 1 ? 'Méně záložek. Více prostoru pro to, co vás posouvá.' : 'Jak se bude jmenovat místo, kde se všechno potká?' : 'Vaše kontakty, kampaně a další dobré nápady čekají.'}</p>
      {complete ? <div className="a-complete" role="status">{reset ? <div className="a-result-card"><Mail size={23} /><div><strong>{email}</strong><p>{LIVE ? mailNote() : 'Jde o ukázku. Žádný e-mail jsme neodeslali.'}</p></div></div> : <div className="a-result-card"><span className="a-workspace-initial">{workspace.slice(0, 1).toUpperCase()}</span><div><strong>{workspace}</strong><p>{purpose === 'agentura' ? 'Agentura' : purpose === 'firma' ? 'Firma nebo e-shop' : 'Tvůrce nebo lektor'} · návrh pracovního prostoru</p></div></div>}<p className="a-demo-explanation">{reset ? LIVE ? 'Odkaz platí 1 hodinu a lze ho použít jen jednou. Pokud nedorazí, zkontrolujte adresu a požádejte znovu.' : 'Zpátky do aplikace se můžete dostat přes ukázkové přihlášení.' : 'Registraci máte prokliknutou. Účet ani pracovní prostor se v prototypu neukládají; dále otevřete předvyplněný ukázkový Hub.'}</p><a className="m-btn m-primary a-submit" href={reset ? '/prihlaseni' : '/aplikace'}>{reset ? 'Zpět na přihlášení' : 'Prohlédnout pracovní prostor'}<ArrowRight size={18} /></a>{reset && <button className="a-link-button" onClick={() => setComplete(false)}>Zadat jiný e-mail</button>}</div> : <form onSubmit={submit} method="post" className="a-form">{challenge ? <><label className="a-field" htmlFor="code">{backup ? 'Záložní kód' : 'Ověřovací kód'}<input disabled={!ready} id="code" name="code" autoFocus value={code} onChange={e => setCode(e.target.value)} required inputMode={backup ? 'text' : 'numeric'} autoComplete="one-time-code" maxLength={backup ? 32 : 8} placeholder={backup ? 'např. aB3dE-fG7hJ' : '123456'} /></label><label htmlFor="trust-device" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input disabled={!ready} id="trust-device" type="checkbox" checked={trust} onChange={e => setTrust(e.target.checked)} />Na tomto zařízení se 30 dní neptat</label></> : register && step === 2 ? <><label className="a-field" htmlFor="workspace">Název pracovního prostoru<input disabled={!ready} id="workspace" autoFocus value={workspace} onChange={e => setWorkspace(e.target.value)} placeholder="Např. moje agentura" required maxLength={80} autoComplete="organization" /></label><fieldset><legend>Co vás nejlépe vystihuje?</legend><RadioGroup value={purpose} onValueChange={setPurpose} className="a-purpose">{[['agentura', 'Agentura', 'Více klientů, jeden přehled'], ['firma', 'Firma nebo e-shop', 'Vztahy se zákazníky a marketing'], ['tvurce', 'Tvůrce nebo lektor', 'Obsah, kurzy a komunita']].map(([id, label, text]) => <label key={id} className={purpose === id ? 'selected' : ''} htmlFor={id}><RadioGroupItem value={id} id={id} /><span><strong>{label}</strong><small>{text}</small></span></label>)}</RadioGroup></fieldset></> : <>{register && <label className="a-field" htmlFor="full-name">Jméno a příjmení<input disabled={!ready} id="full-name" name="name" autoComplete="name" placeholder="Jan Novák" value={name} onChange={e => setName(e.target.value)} required maxLength={100} /></label>}<label className="a-field" htmlFor="email">E-mail<input disabled={!ready} id="email" name="email" type="email" autoComplete="email" placeholder="vas@email.cz" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254} /></label>{!reset && <div className="a-field"><label htmlFor="password">Heslo</label><div className="a-password"><input disabled={!ready} id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={register ? 8 : 1} maxLength={128} placeholder={register ? 'Alespoň 8 znaků' : 'Zadejte heslo'} aria-describedby={register ? 'password-hint' : undefined} /><button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Skrýt heslo' : 'Zobrazit heslo'} aria-pressed={showPassword}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>{register && <small id="password-hint">Použijte ukázkové heslo, které nikde jinde nepoužíváte.</small>}</div>}</>}{mode === 'login' && !challenge && <a className="a-forgot" href="/obnova-hesla">Zapomněli jste heslo?</a>}{error && <p role="alert" className="a-error">{error}</p>}<button className="m-btn m-primary a-submit" type="submit" disabled={!ready || busy} aria-busy={busy}>{LIVE ? reset ? busy ? 'Odesílám…' : 'Poslat odkaz' : challenge ? busy ? 'Ověřuji…' : 'Ověřit a přihlásit' : busy ? 'Přihlašuji…' : 'Přihlásit se' : reset ? 'Pokračovat v obnově' : register ? step === 1 ? 'Pokračovat' : 'Dokončit ukázkovou registraci' : 'Přihlásit se do ukázky'}<ArrowRight size={18} /></button>{challenge && <><button type="button" className="a-link-button" onClick={() => { setBackup(!backup); setCode(''); setError(''); }}>{backup ? 'Použít kód z aplikace' : 'Nemáte telefon? Použít záložní kód'}</button><button type="button" className="a-link-button" onClick={() => { setChallenge(false); setBackup(false); setCode(''); setError(''); }}><ArrowLeft size={15} />Zpět k zadání hesla</button></>}{register && step === 2 && <button type="button" className="a-link-button" onClick={() => { setStep(1); setError(''); }}><ArrowLeft size={15} />Zpět k údajům</button>}{!LIVE && <div className="a-demo-note"><Sparkles size={17} /><p><strong>Právě si zkoušíte demo.</strong> Údaje se neodesílají ani neukládají. {reset ? 'Žádný e-mail nebude odeslán.' : 'Skutečný účet se zatím nevytváří.'}</p></div>}</form>}
      {!complete && LIVE && reset && <div className="a-alternative"><a href="/prihlaseni"><ArrowLeft size={14} />Zpět na přihlášení</a></div>}
      {!complete && LIVE && mode === 'login' && !challenge && <p className="a-alternative a-invite-note">Nemáte účet? Zakládá ho správce vašeho prostoru pozvánkou.<Link href="/#jak-to-funguje">Jak získat přístup<ArrowRight size={14} /></Link></p>}
      {!complete && !LIVE && <><div className="a-alternative">{reset ? <a href="/prihlaseni"><ArrowLeft size={14} />Zpět na přihlášení</a> : register ? <>Už máte účet? <a href="/prihlaseni">Přihlásit se</a></> : <>Ještě nemáte účet? <a href="/registrace">Projít ukázkovou registraci</a></>}</div><div className="a-divider"><span>nebo se nejdřív rozhlédněte</span></div><a className="m-btn m-secondary a-submit" href="/aplikace">Prohlédnout aplikaci bez registrace<ArrowRight size={17} /></a></>}
    </AccessFrame>;
}

/**
 * /registrace of the database version. There is no public sign-up: accounts come from invitations (zadání 6.1),
 * so instead of a silent redirect to the sign-in, the visitor learns what to do.
 */
export function InviteOnlyPage() {
  return <AccessFrame><span className="a-large-icon"><Mail /></span><span className="m-eyebrow">ÚČET NA POZVÁNKU</span><h1>Registrace není veřejná.</h1><p className="a-intro">Účty v Softema Hub zakládá správce vašeho pracovního prostoru. Pošle vám pozvánku na e-mail a z odkazu v ní si nastavíte jméno a heslo.</p>
    <ol className="a-invite-steps"><li><b>1</b><span><strong>Pozvánka na e-mail</strong><small>Odkaz platí 7 dní a jde použít jen jednou.</small></span></li><li><b>2</b><span><strong>Jméno a heslo</strong><small>Nastavíte si je přímo z odkazu v pozvánce.</small></span></li><li><b>3</b><span><strong>Přihlášení</strong><small>Správci prostorů si zapnou dvoufázové ověření.</small></span></li></ol>
    <a className="m-btn m-primary a-submit" href="/prihlaseni">Mám účet, přihlásit se<ArrowRight size={18} /></a>
    <p className="a-demo-explanation a-invite-help">Pozvánka nedorazila nebo vypršela? Požádejte správce svého prostoru o novou. Zkontrolujte i složku Spam nebo Hromadné.</p>
    <div className="a-alternative"><Link href="/#jak-to-funguje"><ArrowLeft size={14} />Zpět na web</Link></div></AccessFrame>;
}
