'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Workflow, Users, Mail, Wallet, GraduationCap, Video, MessagesSquare, LayoutDashboard, Menu, X, Play, Pause, Plus, Search, Bell, MousePointer2, Sparkles, CircleCheck, Building2, Layers, HeartHandshake, Clock3, KeyRound, MailOpen, ShieldCheck, LogIn, Upload, Tag, Smartphone, CalendarDays, FileText, Repeat, Receipt, BookOpen, ThumbsUp, Send, Bot } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { appRoutes } from './data';
import './marketing.css';
import './marketing-motion.css';

/**
 * The public pages are built into both the demo and the database version. The database version has no demo:
 * /aplikace needs a sign-in and accounts come only from invitations, so its copy and links say exactly that.
 */
const LIVE = process.env.NEXT_PUBLIC_APP_MODE === 'live';
const ACCESS_HREF = '/#jak-to-funguje';
const CTA = LIVE
  ? { label: 'Jak získat přístup', href: ACCESS_HREF, short: 'Získat přístup' }
  : { label: 'Vyzkoušet ukázku', href: '/aplikace', short: 'Vyzkoušet ukázku' };

const REDUCE = '(prefers-reduced-motion: reduce)';
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia(REDUCE).matches;
const subscribeMotion = (onChange: () => void) => { const m = window.matchMedia(REDUCE); m.addEventListener('change', onChange); return () => m.removeEventListener('change', onChange); };
/** True on the server and during hydration (no motion), then the visitor's real preference, kept up to date. */
const useReducedMotion = () => useSyncExternalStore(subscribeMotion, reducedMotion, () => true);

/**
 * Scroll reveals. Elements with data-reveal start hidden only once this runs (no JavaScript: nothing is hidden),
 * and whatever is already on screen is marked as shown before the first paint, so nothing blinks or shifts.
 * Only transform, opacity and clip-path animate, so the layout never moves.
 */
function useReveal(root: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || reducedMotion() || !('IntersectionObserver' in window)) return;
    // Already painted on screen: stays as it is, without an entrance (it would blink otherwise).
    const items = [...el.querySelectorAll<HTMLElement>('[data-reveal]')].filter(item => {
      if (item.getBoundingClientRect().top >= window.innerHeight * 0.92) return true;
      item.removeAttribute('data-reveal'); return false;
    });
    el.classList.add('m-motion');
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 });
    for (const item of items) io.observe(item);
    return () => io.disconnect();
  }, [root]);
}

/** A deep link into the demo; in the database version a plain element, because /aplikace needs a sign-in there. */
function DemoLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return LIVE ? <span className={className}>{children}</span> : <a href={href} className={className}>{children}</a>;
}

export function Brand({ light = false }: { light?: boolean }) {
  return <Link href="/" className={`m-brand ${light ? 'm-brand-light' : ''}`} aria-label="Softema Hub — úvodní stránka"><Workflow aria-hidden="true" /><span>softema<span>hub</span></span></Link>;
}

const NAV = [
  { href: '/funkce', label: 'Funkce' },
  { href: '/#pro-koho', label: 'Pro koho' },
  { href: '/#jak-to-funguje', label: LIVE ? 'Jak získat přístup' : 'Jak to funguje' },
  { href: '/#otazky', label: 'Časté otázky' },
];

export function MarketingHeader({ current }: { current?: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    window.addEventListener('keydown', escape); return () => window.removeEventListener('keydown', escape);
  }, [open]);
  const link = ({ href, label }: { href: string; label: string }) => <Link key={href} href={href} aria-current={current === href ? 'page' : undefined}>{label}</Link>;
  return <><a className="m-skip" href="#obsah">Přejít na obsah</a><header className="m-header"><div className="m-nav-wrap"><Brand /><nav aria-label="Hlavní navigace" className="m-desktop-nav">{NAV.map(link)}</nav><div className="m-nav-actions"><a className="m-login-link" href="/prihlaseni">Přihlásit se</a><a className="m-btn m-primary m-nav-cta" href={CTA.href}>{CTA.short}<ArrowUpRight size={16} aria-hidden="true" /></a><button ref={button} className="m-menu-button" aria-label={open ? 'Zavřít menu' : 'Otevřít menu'} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button></div></div>{open && <nav id="mobile-menu" className="m-mobile-nav" aria-label="Mobilní navigace" onClick={() => setOpen(false)}>{NAV.map(link)}<a href="/prihlaseni">Přihlásit se</a><a className="m-btn m-primary" href={CTA.href}>{CTA.label}<ArrowRight size={16} aria-hidden="true" /></a></nav>}</header></>;
}

type ModuleStatus = 'live' | 'planned' | 'demo';
interface HubModule { id: string; icon: typeof Users; label: string; title: string; text: string; bullets: string[]; live?: boolean }

/** Modules of zadání 1.1. AI agents are out of scope for now (zadání 1.2), so the public pages do not offer them. */
export const modules: HubModule[] = [
  { id: 'kontakty', icon: Users, label: 'Kontakty a CRM', live: true, title: 'Každý kontakt má svůj příběh.', text: 'Mějte pohromadě poznámky, štítky i historii komunikace. Na další schůzku půjdete s kontextem, ne s deseti otevřenými záložkami.', bullets: LIVE ? ['Seznam s hledáním, filtry a hromadnými úpravami', 'Detail s poznámkami, štítky a historií', 'Vlastní pole, segmenty a import z CSV'] : ['Přehled kontaktů a chytré filtrování', 'Časová osa a poznámky u klienta', 'Segmenty a import kontaktů z CSV'] },
  { id: 'kampane', icon: Mail, label: 'E-mailové kampaně', title: 'Od nápadu k e-mailu, který dává smysl.', text: 'Vyberte publikum, sestavte e-mail v přehledném editoru a zkontrolujte ho na mobilu. Každý krok má své místo.', bullets: ['Vizuální editor s přetažením bloků', 'Šablony, personalizace a mobilní náhled', 'Plánování a přehled výsledků kampaní'] },
  { id: 'automatizace', icon: Workflow, label: 'Automatizace', title: 'Dobré vztahy potřebují návaznost.', text: 'Uvítání nového kontaktu nebo navazující komunikace po webináři. Poskládejte si přehledný scénář krok za krokem.', bullets: ['Vizuální větvení scénářů', 'Podmínky, čekání a navazující akce', 'Přehled aktivních automatizací'] },
  { id: 'platby', icon: Wallet, label: 'Platby a faktury', title: 'Přehled i o finanční stránce vztahů.', text: 'Faktury, předplatné a transakce najdete na jednom místě. Snadno se zorientujete v tom, co je uhrazené a co čeká.', bullets: ['Faktury a jejich aktuální stav', 'Přehled předplatného', 'Detail jednotlivých transakcí'] },
  { id: 'kurzy', icon: GraduationCap, label: 'Kurzy a komunita', title: 'Dejte svému know-how vlastní prostor.', text: 'Propojte vzdělávání s komunitou. Lekce, diskuze i přehled studia přirozeně navazují na vaše kontakty.', bullets: ['Přehled kurzů a jednotlivých lekcí', 'Studijní pokrok', 'Příspěvky, reakce a komentáře'] },
  { id: 'webinare', icon: Video, label: 'Webináře', title: 'Od registrace po další společný krok.', text: 'Připravte akci a mějte přehled o přihlášených. Účastníci zůstávají součástí stejného pracovního prostoru.', bullets: ['Plánované i proběhlé webináře', 'Přehled registrací a účastníků', 'Návaznost na kontakty a kampaně'] },
  { id: 'chatbot', icon: MessagesSquare, label: 'Chatbot', title: 'První odpověď nemusí čekat na pondělí.', text: 'Navrhněte svého asistenta, přidejte znalostní bázi a vyzkoušejte, jak bude komunikovat se zákazníky.', bullets: ['Vlastní vzhled a tón komunikace', 'Přehled znalostní báze', 'Živý náhled a testovací konverzace'] },
];
const statusOf = (m: HubModule): ModuleStatus => LIVE ? (m.live ? 'live' : 'planned') : 'demo';
const STATUS_LABEL: Record<ModuleStatus, string> = { live: 'V provozu', planned: 'Připravujeme', demo: 'V interaktivní ukázce' };

function TrendChart() {
  return <svg className="m-trend-chart" viewBox="0 0 640 178" role="img" aria-label="Ukázkový graf tržeb za září s rostoucím trendem"><defs><linearGradient id="m-chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ef8359" stopOpacity=".22" /><stop offset="100%" stopColor="#ef8359" stopOpacity="0" /></linearGradient></defs>{[28, 73, 118, 163].map(y => <line key={y} x1="0" x2="640" y1={y} y2={y} stroke="#eaecef" strokeDasharray="3 5" />)}<path className="m-chart-area" d="M0 154 C25 154 29 128 58 130 S97 146 123 124 S158 117 180 120 S215 82 245 94 S281 119 310 86 S346 73 367 82 S402 60 427 65 S460 36 484 45 S520 67 547 35 S600 21 640 9 L640 178 L0 178Z" fill="url(#m-chart-fill)" /><path d="M0 164 C45 161 57 147 86 151 S144 138 180 141 S237 121 270 126 S333 98 365 106 S425 90 457 95 S514 73 553 84 S604 70 640 63" fill="none" stroke="#c6ccd3" strokeWidth="2" strokeDasharray="6 5" /><path className="m-chart-line" pathLength={1} d="M0 154 C25 154 29 128 58 130 S97 146 123 124 S158 117 180 120 S215 82 245 94 S281 119 310 86 S346 73 367 82 S402 60 427 65 S460 36 484 45 S520 67 547 35 S600 21 640 9" fill="none" stroke="#e4774b" strokeWidth="3" /></svg>;
}

function PreviewOverview() {
  return <><div className="m-preview-title"><div><h3>Dobrý den, Marie <span aria-hidden="true">👋</span></h3><p>Váš marketing má dnes dobrý den.</p></div><DemoLink href="/aplikace#kampane/nova" className="m-preview-new"><Plus size={15} />Nová kampaň</DemoLink></div><div className="m-preview-metrics">{[{ label: 'Celkem kontaktů', value: '3 842', change: '+12,8 %', icon: Users }, { label: 'Odeslané e-maily', value: '24 856', change: '+18,6 %', icon: Mail }, { label: 'Celkové tržby', value: '284 950 Kč', change: '+24,3 %', icon: Wallet }].map(({ label, value, change, icon: Icon }, i) => <div key={label} style={{ '--i': i } as React.CSSProperties}><span>{label}<Icon size={15} /></span><strong>{value}</strong><small>{change}<span>oproti minulému období</span></small></div>)}</div><div className="m-preview-bottom"><div className="m-preview-chart"><div><h4>Vývoj výkonu</h4><span>Září 2026</span></div><TrendChart /><div className="m-chart-dates"><span>1. 9.</span><span>8. 9.</span><span>15. 9.</span><span>25. 9.</span></div></div><div className="m-preview-activity"><h4>Právě se děje</h4>{[{ icon: Users, title: 'Nový kontakt v CRM', text: 'Jan Novák · před 5 min', color: 'orange' }, { icon: Mail, title: 'Kampaň je připravena', text: 'Podzimní novinky · dnes', color: 'blue' }, { icon: CircleCheck, title: 'Faktura uhrazena', text: '12 900 Kč · před 1 hod', color: 'green' }].map(({ icon: Icon, title, text, color }, i) => <div className="m-mini-activity" key={title} style={{ '--i': i } as React.CSSProperties}><span className={'m-tile-icon ' + color}><Icon size={17} /></span><div><strong>{title}</strong><small>{text}</small></div></div>)}</div></div></>;
}

function PreviewContacts() {
  return <><div className="m-preview-title"><div><h3>Lidé, na kterých záleží.</h3><p>Každá konverzace má svůj kontext.</p></div><DemoLink href="/aplikace#kontakty" className="m-preview-new">Otevřít CRM<ArrowUpRight size={16} /></DemoLink></div><div className="m-preview-table"><div className="m-table-head"><span>Kontakt</span><span>Společnost</span><span>Segment</span></div>{[['JN', 'Jan Novák', 'jan@novak.example', 'Studio Novák', 'Klient'], ['EK', 'Eva Králová', 'eva@kralova.example', 'E-shop Králová', 'Nový kontakt'], ['PD', 'Petr Dvořák', 'petr@dvorak.example', 'Dvořák & spol.', 'Klient'], ['LM', 'Lucie Malá', 'lucie@mala.example', 'Ateliér Malá', 'Webinář']].map(([initials, name, email, company, segment], i) => <DemoLink href="/aplikace#kontakty" className="m-table-row" key={name}><div style={{ '--i': i } as React.CSSProperties}><span className="m-contact-avatar">{initials}</span><span><strong>{name}</strong><small>{email}</small></span></div><span>{company}</span><span><span className="m-chip">{segment}</span></span></DemoLink>)}</div></>;
}

function PreviewCampaigns() {
  return <><div className="m-preview-title"><div><h3>Správná zpráva. Správným lidem.</h3><p>Od prvního konceptu po poslední proklik.</p></div><DemoLink href="/aplikace#kampane/nova" className="m-preview-new"><Plus size={15} />Nová kampaň</DemoLink></div><div className="m-preview-table"><div className="m-table-head"><span>Kampaň</span><span>Stav</span><span>Otevření</span></div>{[['Podzimní novinky', 'Naplánováno', '—'], ['Marketing, který funguje', 'Odesláno', '42,8 %'], ['Vítejte v naší komunitě', 'Odesláno', '56,2 %'], ['Pozvánka na webinář', 'Koncept', '—']].map(([title, status, opened], i) => <DemoLink className="m-table-row" href="/aplikace#kampane" key={title}><div style={{ '--i': i } as React.CSSProperties}><span className="m-contact-avatar"><Mail size={18} /></span><strong>{title}</strong></div><span><span className="m-chip">{status}</span></span><span>{opened}</span></DemoLink>)}</div></>;
}

const TOUR = [{ id: 'prehled', title: 'Přehled', icon: LayoutDashboard }, { id: 'kontakty', title: 'Kontakty a CRM', icon: Users }, { id: 'kampane', title: 'E-mailové kampaně', icon: Mail }] as const;
const TOUR_MS = 6000;

/**
 * The hero preview walks through its three screens on its own, so it reads as an interface, not a picture.
 * It pauses on hover or keyboard focus and outside the viewport, stops for good once the visitor picks a screen,
 * has a visible pause button (WCAG 2.2.2) and does not run at all with reduced motion. All panels stay mounted
 * in one grid cell, so switching never changes the height of the page.
 */
function ProductPreview() {
  const [tab, setTab] = useState<string>('prehled');
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<'play' | 'pause' | 'stop'>('play');
  const [held, setHeld] = useState(false);
  const [visible, setVisible] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.35 });
    io.observe(el); return () => io.disconnect();
  }, []);
  const touring = mode !== 'stop' && !reduce;
  const running = touring && mode === 'play' && !held && visible;
  useEffect(() => {
    if (!running) return;
    const t = window.setTimeout(() => {
      if (document.visibilityState === 'visible') setTab(current => TOUR[(TOUR.findIndex(s => s.id === current) + 1) % TOUR.length]!.id);
    }, TOUR_MS);
    return () => window.clearTimeout(t);
  }, [running, tab]);
  const pick = (value: string) => { setTab(value); setMode('stop'); };
  return <div className="m-product-wrap"><div ref={frame} className={`m-product-frame${running ? ' is-touring' : ''}`} style={{ '--tour': `${TOUR_MS}ms` } as React.CSSProperties}
    onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setHeld(false); }}>
    <div className="m-product-browser"><span aria-hidden="true"><i /><i /><i /></span><span><Workflow size={13} aria-hidden="true" />Softema Hub / váš pracovní prostor</span><span className="m-demo-label">{touring && <button type="button" className="m-tour-toggle" onClick={() => setMode(mode === 'play' ? 'pause' : 'play')} aria-label={mode === 'play' ? 'Pozastavit automatickou prohlídku ukázky' : 'Pokračovat v automatické prohlídce ukázky'}>{mode === 'play' ? <Pause size={11} aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}</button>}UKÁZKA · SMYŠLENÁ DATA</span></div>
    <Tabs value={tab} onValueChange={pick} className="m-product-body"><aside className="m-preview-sidebar"><Brand /><div className="m-preview-workspace"><span>S</span><div>Softema Creative<small>Pracovní prostor</small></div></div><span className="m-mini-label">VAŠE PRÁCE</span><TabsList className="m-preview-tabs" aria-label="Obrazovky ukázky">{TOUR.map(({ id, title, icon: Icon }) => <TabsTrigger value={id} key={id}><Icon size={17} aria-hidden="true" /><span>{title}</span><i className="m-tour-progress" aria-hidden="true" /></TabsTrigger>)}</TabsList><DemoLink className="m-preview-nav" href="/aplikace#automatizace"><Workflow />Automatizace</DemoLink><DemoLink className="m-preview-nav" href="/aplikace#platby"><Wallet />Platby</DemoLink><DemoLink className="m-preview-nav" href="/aplikace#kurzy"><GraduationCap />Kurzy</DemoLink><div className="m-preview-side-bottom"><span className="m-contact-avatar">MS</span><div>Marie Smolková<small>Správce prostoru</small></div></div></aside>
      <div className="m-preview-main"><div className="m-preview-topbar"><span>Softema Creative<ChevronRight size={14} />Pracovní prostor</span><span><Search size={16} /><Bell size={16} /><span className="m-contact-avatar">MS</span></span></div><div className="m-preview-content"><TabsContent forceMount value="prehled"><PreviewOverview /></TabsContent><TabsContent forceMount value="kontakty"><PreviewContacts /></TabsContent><TabsContent forceMount value="kampane"><PreviewCampaigns /></TabsContent></div></div></Tabs></div>
    {LIVE ? <a className="m-preview-open" href="/funkce">Prozkoumat všechny moduly<ArrowRight size={17} aria-hidden="true" /></a> : <a className="m-preview-open" href="/aplikace">Otevřít interaktivní ukázku<ArrowUpRight size={17} aria-hidden="true" /></a>}</div>;
}

function WorkflowPreview() {
  return <div className="m-flow"><div className="m-flow-node"><span className="m-tile-icon orange"><Users size={18} /></span><span><small>SPUŠTĚNÍ</small><strong>Nový kontakt z formuláře</strong></span><CircleCheck size={17} /></div><span className="m-flow-line" /><div className="m-flow-node"><span className="m-tile-icon blue"><Mail size={18} /></span><span><small>AKCE</small><strong>Odeslat uvítací e-mail</strong></span><CircleCheck size={17} /></div><span className="m-flow-line" /><div className="m-flow-wait"><Clock3 size={14} />Počkat 2 dny</div><span className="m-flow-line" /><div className="m-flow-node"><span className="m-tile-icon green"><MousePointer2 size={18} /></span><span><small>PODMÍNKA</small><strong>Otevřel kontakt e-mail?</strong></span><ChevronRight size={17} /></div></div>;
}

const questions: [string, string][] = LIVE ? [
  ['Co už v Softema Hub funguje?', 'Kontakty a CRM: seznam s hledáním a filtry, detail s poznámkami a historií, štítky, vlastní pole, segmenty, hromadné úpravy a import z CSV. K tomu správa týmu a zabezpečení účtu se dvoufázovým ověřením. E-mailové kampaně, automatizace, platby, kurzy, webináře a chatbot připravujeme; na stránce Funkce je u každého modulu uvedený jeho stav.'],
  ['Jak získám účet?', 'Veřejná registrace není. Účet vám založí správce vašeho pracovního prostoru pozvánkou na e-mail. Z odkazu v pozvánce si nastavíte jméno a heslo a pak se přihlásíte. Pozvánka platí 7 dní a jde použít jen jednou.'],
  ['Pro koho je Hub navržený?', 'Pro agentury spravující více klientů, firemní marketingové týmy i tvůrce, kteří propojují své publikum s kurzy a webináři. Každý klient nebo tým má vlastní oddělený pracovní prostor.'],
  ['Jak jsou chráněné účty a data?', 'Každý pracovní prostor vidí jen svá data a databáze to hlídá sama, nezávisle na aplikaci. Správci prostorů musí mít zapnuté dvoufázové ověření a po opakovaně špatném hesle se účet na chvíli zamkne.'],
  ['Zapomněl(a) jsem heslo. Co teď?', 'Na přihlašovací stránce zvolte „Zapomněli jste heslo?“ a zadejte e-mail svého účtu. Pošleme odkaz pro nastavení nového hesla, který platí hodinu a jde použít jen jednou.'],
] : [
  ['Co všechno najdu v Softema Hub?', 'CRM, e-mailové kampaně, vizuální automatizace, platby a faktury, kurzy s komunitou, webináře a chatbot. Všechny moduly si můžete projít v jednom pracovním prostoru.'],
  ['Pro koho je Hub navržený?', 'Pro agentury spravující více klientů, firemní marketingové týmy i tvůrce, kteří propojují své publikum s kurzy a webináři. Na webu si můžete vybrat cestu podle svého zaměření.'],
  ['Můžu si aplikaci nejdřív prohlédnout?', 'Ano. Tlačítko „Vyzkoušet ukázku“ vás vezme přímo do interaktivní ukázky bez registrace. Můžete si vyzkoušet kontakty, připravit kampaň nebo upravit automatizační scénář.'],
  ['Vytváří registrace skutečný účet?', 'Ne. Tohle je interaktivní prototyp. Ukázková registrace jen předvede založení pracovního prostoru, účet nevytváří. Přihlašovací údaje se neodesílají ani neukládají a obnova hesla neposílá e-mail.'],
  ['Ukládají se změny a odesílají se kampaně?', 'Pracujete s předvyplněnými smyšlenými daty. Změny se ukládají jen ve vašem prohlížeči a v Nastavení je můžete vrátit do výchozího stavu. E-maily, platby ani externí automatizace se nespouštějí.'],
];

export function FinalCTA() {
  return <section className="m-cta" data-reveal="scale"><div><span className="m-eyebrow">VÁŠ DALŠÍ KROK</span><h2>Místo pro váš marketing.<br /><span>A konečně i trochu klidu.</span></h2>{LIVE ? <><p>Máte pozvánku nebo účet? Přihlaste se. Jinak vám přístup zařídí správce vašeho pracovního prostoru.</p><div className="m-button-row"><a href="/prihlaseni" className="m-btn m-primary">Přihlásit se<ArrowRight size={18} aria-hidden="true" /></a><a href={ACCESS_HREF} className="m-btn m-ghost">Jak získat přístup<ArrowRight size={18} aria-hidden="true" /></a></div></> : <><p>Prohlédněte si, jak může vypadat váš pracovní den s Hubem.</p><div className="m-button-row"><a href="/aplikace" className="m-btn m-primary">Vyzkoušet ukázku<ArrowRight size={18} aria-hidden="true" /></a><a href="/funkce" className="m-btn m-ghost">Prozkoumat funkce<ArrowUpRight size={18} aria-hidden="true" /></a></div></>}</div><div className="m-cta-symbol" aria-hidden="true"><Workflow /></div></section>;
}

export function MarketingFooter() {
  return <footer className="m-footer"><div className="m-footer-main"><div><Brand /><p>Váš marketing. Vaši lidé.<br />Jeden společný prostor.</p><span className="m-made-by">Navrženo pro každodenní práci v marketingu.</span></div><div><h3>Platforma</h3><a href="/funkce">Všechny funkce</a><a href="/funkce#kontakty">Kontakty a CRM</a><a href="/funkce#kampane">E-mailové kampaně</a><a href="/funkce#automatizace">Automatizace</a></div><div><h3>Objevte Hub</h3><Link href="/#pro-koho">Pro koho je Hub</Link><Link href="/#jak-to-funguje">{LIVE ? 'Jak získat přístup' : 'Jak začít'}</Link><Link href="/#otazky">Časté otázky</Link>{!LIVE && <a href="/aplikace">Interaktivní ukázka</a>}</div><div><h3>Váš prostor</h3><a href="/prihlaseni">Přihlášení</a>{LIVE ? <Link href={ACCESS_HREF}>Účet na pozvánku</Link> : <a href="/registrace">Ukázková registrace</a>}<a href="/obnova-hesla">Obnova hesla</a></div></div><div className="m-footer-bottom"><span>© 2026 Softema Hub</span><span>{LIVE ? 'Náhledy na webu používají smyšlená data' : 'Interaktivní prototyp · Ukázková data'}</span><span>Vytvořeno v Česku <span aria-hidden="true">🇨🇿</span></span></div></footer>;
}

const AUDIENCE = [
  { id: 'agentury', icon: Layers, tab: 'Agentury', label: 'PRO DIGITÁLNÍ AGENTURY', title: 'Více klientů.\nPořád stejný přehled.', text: 'Každý klient má svůj prostor. Kontakty, kampaně i týmová spolupráce zůstávají přehledné, i když se váš seznam zakázek rozrůstá.', points: ['Oddělené pracovní prostory', 'Historie komunikace pro celý tým', 'Kampaně a výsledky na jednom místě'], title2: 'Pracovní prostory', spaces: ['Softema Creative', '4legs.cz'], href: '/aplikace' },
  { id: 'firmy', icon: Building2, tab: 'Firmy a e-shopy', label: 'PRO FIRMY A E-SHOPY', title: 'Z prvního nákupu\ndalší společný příběh.', text: 'Poznejte své zákazníky, rozdělte je do skupin a naplánujte komunikaci, která navazuje na jejich zájem.', points: ['Segmenty kontaktů a interní poznámky', 'E-mailové kampaně pro různé skupiny', 'Přehled plateb a historie klienta'], title2: 'Vaše segmenty', spaces: ['Noví zákazníci', 'Věrní zákazníci'], href: '/aplikace#kontakty' },
  { id: 'tvurci', icon: GraduationCap, tab: 'Tvůrci a lektoři', label: 'PRO TVŮRCE A LEKTORY', title: 'Vaše know-how.\nVaše vlastní komunita.', text: 'Kurzy, webináře a komunikace s publikem patří k sobě. Dejte jim společné místo, kde se snadno zorientujete.', points: ['Kurzy a jednotlivé lekce', 'Webináře s přehledem registrací', 'Komunita propojená s kontakty'], title2: 'Vaše vzdělávání', spaces: ['Marketing od základů', 'AI v marketingu'], href: '/aplikace#kurzy' },
];

/** "Pro koho": the underline slides to the chosen tab and the panel enters from the side the visitor moved to. */
function AudienceTabs() {
  const [value, setValue] = useState('agentury');
  const [dir, setDir] = useState(1);
  const list = useRef<HTMLDivElement>(null);
  const [ink, setInk] = useState<{ x: number; w: number } | null>(null);
  const measure = useCallback(() => {
    const active = list.current?.querySelector<HTMLElement>('[data-state=active]');
    if (active) setInk({ x: active.offsetLeft, w: active.offsetWidth });
  }, []);
  useLayoutEffect(() => { measure(); }, [value, measure]);
  useEffect(() => { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure); }, [measure]);
  const change = (next: string) => { setDir(AUDIENCE.findIndex(a => a.id === next) >= AUDIENCE.findIndex(a => a.id === value) ? 1 : -1); setValue(next); };
  return <Tabs value={value} onValueChange={change} className="m-audience-tabs" style={{ '--dir': dir } as React.CSSProperties}><TabsList ref={list} className={ink ? 'm-has-ink' : undefined} aria-label="Pro koho je Hub">{AUDIENCE.map(({ id, icon: Icon, tab }) => <TabsTrigger value={id} key={id}><Icon size={17} aria-hidden="true" />{tab}</TabsTrigger>)}{ink && <span className="m-tab-ink" aria-hidden="true" style={{ transform: `translateX(${ink.x}px)`, width: ink.w }} />}</TabsList>{AUDIENCE.map(item => <TabsContent value={item.id} key={item.id}><div className="m-audience-panel"><div><span className="m-eyebrow">{item.label}</span><h3>{item.title}</h3><p>{item.text}</p><ul>{item.points.map((p, i) => <li key={p} style={{ '--i': i } as React.CSSProperties}><Check size={16} aria-hidden="true" />{p}</li>)}</ul>{LIVE ? <a href={ACCESS_HREF} className="m-text-link">Jak získat přístup<ArrowRight size={18} aria-hidden="true" /></a> : <a href="/aplikace" className="m-text-link">Prohlédnout v ukázce<ArrowRight size={18} aria-hidden="true" /></a>}</div><div className="m-workspace-visual"><div className="m-workspace-card"><div className="m-workspace-card-head"><Workflow size={22} aria-hidden="true" /><span>{item.title2}</span><span className="m-chip">Ukázka</span></div>{item.spaces.map((s, i) => <DemoLink href={item.href} className="m-space-row" key={s}><span style={{ '--i': i } as React.CSSProperties}>{s.slice(0, 1)}</span><div><strong>{s}</strong><small>{item.id === 'agentury' ? 'Samostatný pracovní prostor' : LIVE ? 'Smyšlený příklad' : 'Prohlédnout v ukázce'}</small></div>{!LIVE && <ArrowUpRight size={17} aria-hidden="true" />}</DemoLink>)}<div className="m-add-space"><Plus size={16} aria-hidden="true" />{LIVE ? 'Nový prostor zakládá správce agentury' : 'Další prostor přidáte v ukázce'}</div></div><div className="m-workspace-caption"><HeartHandshake size={17} aria-hidden="true" />Všechno navazuje. Nic se neztrácí.</div></div></div></TabsContent>)}</Tabs>;
}

const STEPS = LIVE ? [
  { n: '01', icon: MailOpen, title: 'Dostanete pozvánku', text: 'Správce vašeho pracovního prostoru vás pozve na e-mail. Veřejná registrace není, takže se do prostoru nedostane nikdo cizí.' },
  { n: '02', icon: KeyRound, title: 'Nastavíte si heslo', text: 'Z odkazu v pozvánce si zvolíte jméno a heslo. Odkaz platí 7 dní a jde použít jen jednou.' },
  { n: '03', icon: ShieldCheck, title: 'Přihlásíte se', text: 'Pak už se jen přihlásíte. Správci prostorů si při prvním přihlášení zapnou dvoufázové ověření.' },
] : [
  { n: '01', icon: Play, title: 'Otevřete ukázku', text: 'Bez registrace se dostanete do předvyplněného pracovního prostoru se smyšlenými daty.' },
  { n: '02', icon: Users, title: 'Dejte kontaktům kontext', text: 'Prohlédněte si CRM, vyzkoušejte štítky a přidejte poznámku. Všechno důležité zůstane u klienta.' },
  { n: '03', icon: Send, title: 'Rozjeďte první kampaň', text: 'Vyberte publikum, sestavte e-mail a navrhněte, co má následovat. Nic se doopravdy neodešle.' },
];

export function LandingPage() {
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);
  useEffect(() => {
    const preserveAppLinks = () => { const hash = window.location.hash.slice(1); if (appRoutes.some(id => hash === id || hash.startsWith(id + '/'))) window.location.replace('/aplikace' + window.location.hash); };
    preserveAppLinks(); window.addEventListener('hashchange', preserveAppLinks); return () => window.removeEventListener('hashchange', preserveAppLinks);
  }, []);
  const toolbelt = modules.slice(0, 6);
  return <div className="marketing" ref={root}><MarketingHeader /><main id="obsah">
    <section className="m-hero"><div className="m-hero-copy"><a href="/funkce" className="m-hero-pill m-enter" style={{ '--d': 0 } as React.CSSProperties}><span><Workflow size={14} aria-hidden="true" />Všechno důležité. Konečně spolu.</span><ArrowRight size={14} aria-hidden="true" /></a><h1><span className="m-line m-enter" style={{ '--d': 1 } as React.CSSProperties}>Méně přepínání.</span><br /><span className="m-line m-accent m-enter" style={{ '--d': 2 } as React.CSSProperties}>Více výsledků.</span></h1><p className="m-enter" style={{ '--d': 3 } as React.CSSProperties}>Kontakty, kampaně i automatizace v jednom českém Hubu.<br className="m-desktop-break" /> Pro týmy, které chtějí dělat marketing, ne hledat informace.</p><div className="m-button-row m-enter" style={{ '--d': 4 } as React.CSSProperties}><a href={CTA.href} className="m-btn m-primary">{CTA.label}<ArrowRight size={18} aria-hidden="true" /></a>{LIVE ? <a href="/prihlaseni" className="m-btn m-secondary"><LogIn size={15} aria-hidden="true" />Přihlásit se</a> : <a href="/funkce" className="m-btn m-secondary">Prozkoumat funkce<ArrowUpRight size={15} aria-hidden="true" /></a>}</div><div className="m-hero-notes m-enter" style={{ '--d': 5 } as React.CSSProperties}><span><Check size={14} aria-hidden="true" />Přehledně a česky</span><span><Check size={14} aria-hidden="true" />{LIVE ? 'Účty na pozvánku' : 'Ukázka bez registrace'}</span></div>{LIVE && <p className="m-hero-status m-enter" style={{ '--d': 5 } as React.CSSProperties}><span className="m-status-dot" aria-hidden="true" />V provozu jsou kontakty a CRM, tým a zabezpečení účtu. Další moduly připravujeme.</p>}</div><div className="m-enter m-enter-frame" style={{ '--d': 5 } as React.CSSProperties}><ProductPreview /></div></section>
    <div className="m-toolbelt"><span>CELÝ VÁŠ MARKETING POD JEDNOU STŘECHOU</span><div data-reveal="stagger">{toolbelt.map(({ icon: Icon, label, id }, i) => <a key={id} href={'/funkce#' + id} style={{ '--i': i } as React.CSSProperties}><Icon size={20} aria-hidden="true" />{label.replace(' a CRM', '').replace(' a faktury', '').replace(' a komunita', '')}</a>)}</div></div>

    <section className="m-section m-features" id="funkce"><div className="m-section-heading"><div><span className="m-eyebrow">JEDEN HUB. VŠECHNO PROPOJENÉ.</span><h2 data-reveal="wipe">Od prvního kontaktu<br />po dlouhodobý vztah.</h2></div><p data-reveal="fade">Informace mají své místo. Komunikace návaznost.<br />A váš tým prostor soustředit se na to podstatné.</p></div><div className="m-feature-grid" data-reveal="cards"><article className="m-feature-card" style={{ '--i': 0 } as React.CSSProperties}><span className="m-feature-icon"><Users aria-hidden="true" /></span><h3>Kontakty s kontextem.</h3><p>Klienti, poznámky i historie na jednom místě. Víte, s kým mluvíte a na co navázat.</p><a className="m-text-link" href="/funkce#kontakty">Objevte CRM<ArrowUpRight size={17} aria-hidden="true" /></a><div className="m-contact-card" aria-hidden="true"><div><span className="m-contact-avatar">JN</span><div><strong>Jan Novák</strong><small>Studio Novák</small></div><span className="m-chip">Klient</span></div><div className="m-contact-note"><span><MessagesSquare size={14} />Interní poznámka</span><p>Zajímá se o podzimní kampaň. Navázat po schůzce ve čtvrtek.</p></div><div className="m-contact-card-foot"><Mail size={14} />Poslední kontakt před 2 dny</div></div></article><article className="m-feature-card" style={{ '--i': 1 } as React.CSSProperties}><span className="m-feature-icon"><Mail aria-hidden="true" /></span><h3>E-maily, které mají plán.</h3><p>Od výběru publika přes tvorbu e-mailu až po výsledky. Přehledně, krok za krokem.</p><a className="m-text-link" href="/funkce#kampane">Prozkoumejte kampaně<ArrowUpRight size={17} aria-hidden="true" /></a><div className="m-mail-card" aria-hidden="true"><div><span className="m-tile-icon orange"><Mail size={18} /></span><div><strong>Podzimní novinky</strong><small>Vaše další dobrá zpráva.</small></div></div><div className="m-mail-body"><span className="m-mini-label">PŘIPRAVENO PRO VAŠE PUBLIKUM</span><strong>Malý e-mail.<br />Velký další krok.</strong><span className="m-mail-button">Pojďme se potkat<ArrowRight size={13} /></span></div><div className="m-mail-stats"><span><strong>42,8 %</strong>Otevření</span><span><strong>8,6 %</strong>Prokliky</span><span className="m-chip">Ukázková data</span></div></div></article><article className="m-feature-card" style={{ '--i': 2 } as React.CSSProperties}><span className="m-feature-icon"><Workflow aria-hidden="true" /></span><h3>Méně rutiny. Více péče.</h3><p>Navrhněte návazné kroky, které udrží komunikaci v pohybu. I když se věnujete něčemu jinému.</p><a className="m-text-link" href="/funkce#automatizace">Projděte automatizace<ArrowUpRight size={17} aria-hidden="true" /></a><div aria-hidden="true"><WorkflowPreview /></div></article></div><a className="m-all-features" href="/funkce">A to je teprve začátek. Prohlédnout všechny funkce<ArrowRight size={17} aria-hidden="true" /></a></section>

    <section className="m-audience-section" id="pro-koho"><div className="m-section"><div className="m-section-heading"><div data-reveal="slide-l"><span className="m-eyebrow">VÁŠ TÝM. VÁŠ ZPŮSOB PRÁCE.</span><h2>Malý tým, velké plány?<br />Tady jste správně.</h2></div><p data-reveal="slide-r">Každý byznys je jiný.<br />Dobrý přehled ale potřebuje každý.</p></div><div data-reveal="rise"><AudienceTabs /></div></div></section>

    <section className="m-section m-steps" id="jak-to-funguje"><span className="m-eyebrow">{LIVE ? 'CESTA K ÚČTU' : 'OD PRVNÍHO KLIKNUTÍ DOMA'}</span><h2 data-reveal="wipe">{LIVE ? 'Účet dostanete pozvánkou.' : 'Nový prostor. Známý způsob práce.'}</h2><p>{LIVE ? 'Softema Hub zatím neotevírá veřejnou registraci. Přístup zařizuje správce vašeho pracovního prostoru.' : 'Nemusíte se učit všechno najednou. Začněte tím, co právě potřebujete.'}</p><ol className="m-steps-grid" data-reveal="steps">{STEPS.map(({ n, icon: Icon, title, text }, i) => <li key={n} style={{ '--i': i } as React.CSSProperties}><span><b>{n}</b><Icon size={17} aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p></li>)}</ol>{LIVE ? <div className="m-steps-actions"><a className="m-btn m-primary" href="/prihlaseni">Mám účet, přihlásit se<ArrowRight size={18} aria-hidden="true" /></a><p>Pozvánka nedorazila nebo vypršela? Požádejte správce prostoru o novou.</p></div> : <a className="m-text-link" href="/aplikace">Vyzkoušet si celý postup<ArrowUpRight size={18} aria-hidden="true" /></a>}</section>

    <section className="m-section m-faq" id="otazky"><div data-reveal="slide-l"><span className="m-eyebrow">JEŠTĚ NĚCO VRTÁ HLAVOU?</span><h2>Dobré otázky.<br />Jasné odpovědi.</h2>{LIVE ? <><p>Nenašli jste odpověď? Obraťte se na správce svého pracovního prostoru.</p><a className="m-text-link" href="/funkce">Co Hub umí a co chystáme<ArrowRight size={17} aria-hidden="true" /></a></> : <><p>Aplikaci si můžete nejdřív v klidu projít.<br />Bez závazků a bez platební karty.</p><a className="m-text-link" href="/aplikace">Přejít do ukázky<ArrowRight size={17} aria-hidden="true" /></a></>}</div><Accordion type="single" collapsible className="m-faq-list" data-reveal="stagger-r">{questions.map(([q, a], i) => <AccordionItem value={'q' + i} key={q} style={{ '--i': i } as React.CSSProperties}><AccordionTrigger>{q}</AccordionTrigger><AccordionContent>{a}</AccordionContent></AccordionItem>)}</Accordion></section><div className="m-section m-cta-wrap"><FinalCTA /></div></main><MarketingFooter /></div>;
}

/* ---------- /funkce ---------- */

const part = (n: number) => ({ 'data-part': n });

/** Small, decorative scenes of each module. data-part ties a region to the feature button that highlights it. */
function ModuleScene({ id }: { id: string }) {
  switch (id) {
    case 'kontakty': return <><div className="s-toolbar" {...part(0)}><Search size={13} /><span>Hledat kontakt…</span><b>Filtry 2</b></div><div className="s-rows" {...part(0)}>{[['JN', 'Jan Novák', 'Klient'], ['EK', 'Eva Králová', 'Nový'], ['PD', 'Petr Dvořák', 'Klient']].map(([a, n, t]) => <div key={n}><i>{a}</i><span>{n}</span><em>{t}</em></div>)}</div><div className="s-note" {...part(1)}><Tag size={12} /><span>Poznámka · <b>Navázat po schůzce ve čtvrtek</b></span></div><div className="s-split" {...part(2)}><span><Layers size={12} />Segment Newsletter · <b>128</b></span><span className="s-import"><Upload size={12} />Import CSV<i><i /></i></span></div></>;
    case 'kampane': return <><div className="s-canvas" {...part(0)}><div className="s-block s-block-head">Podzimní novinky</div><div className="s-block s-block-drag">Obrázek · přetáhnout</div><div className="s-block">Text a tlačítko</div></div><div className="s-phone" {...part(1)}><Smartphone size={12} /><i /><i /><i /><span>Ahoj Jano,</span></div><div className="s-stats" {...part(2)}><span><CalendarDays size={12} />Út 9:00</span><span><b>42,8 %</b> otevření</span><span><b>8,6 %</b> prokliky</span></div></>;
    case 'automatizace': return <><div className="s-node" {...part(0)}><Users size={13} />Nový kontakt</div><div className="s-branch" {...part(0)}><i /><i /></div><div className="s-pair"><div className="s-node" {...part(1)}><Clock3 size={13} />Počkat 2 dny</div><div className="s-node" {...part(1)}><MousePointer2 size={13} />Otevřel e-mail?</div></div><div className="s-split" {...part(2)}><span><Repeat size={12} />Aktivní scénáře · <b>3</b></span><span>Dnes spuštěno · <b>27×</b></span></div></>;
    case 'platby': return <><div className="s-rows" {...part(0)}>{[['2026-041', '12 900 Kč', 'Uhrazeno'], ['2026-042', '4 500 Kč', 'Čeká'], ['2026-043', '8 200 Kč', 'Po splatnosti']].map(([n, v, s]) => <div key={n}><i><Receipt size={12} /></i><span>Faktura {n}</span><em>{s}</em><b>{v}</b></div>)}</div><div className="s-card" {...part(1)}><Repeat size={13} /><span>Předplatné Komunita · <b>390 Kč / měsíc</b></span></div><div className="s-split" {...part(2)}><span><FileText size={12} />Transakce · karta</span><span><b>+ 12 900 Kč</b></span></div></>;
    case 'kurzy': return <><div className="s-rows" {...part(0)}>{[['1', 'Úvod do e-mailingu', '12 min'], ['2', 'Segmenty v praxi', '18 min'], ['3', 'První automatizace', '20 min']].map(([n, t, d]) => <div key={n}><i>{n}</i><span>{t}</span><em>{d}</em></div>)}</div><div className="s-progress" {...part(1)}><BookOpen size={12} /><span>Studijní pokrok</span><i><i /></i><b>68 %</b></div><div className="s-bubble" {...part(2)}><span>Skvělá lekce, díky!</span><em><ThumbsUp size={11} />12</em></div></>;
    case 'webinare': return <><div className="s-event" {...part(0)}><span><b>14</b>LIS</span><div><strong>Marketing bez stresu</strong><small>Čt 18:00 · online</small></div></div><div className="s-bars" {...part(1)}>{[40, 62, 55, 80, 96].map((h, i) => <i key={i} style={{ '--h': `${h}%` } as React.CSSProperties} />)}<span>Registrace · <b>214</b></span></div><div className="s-split" {...part(2)}><span><Users size={12} />Do kontaktů · <b>214</b></span><span><Mail size={12} />Navazující kampaň</span></div></>;
    case 'chatbot': return <><div className="s-chat-head" {...part(0)}><i><Bot size={13} /></i><span>Asistentka Ema</span><em>přátelský tón</em></div><div className="s-docs" {...part(1)}><span><FileText size={11} />Ceník.pdf</span><span><FileText size={11} />Časté dotazy</span><span><FileText size={11} />Doprava</span></div><div className="s-chat" {...part(2)}><span className="s-me">Kdy mi přijde objednávka?</span><span className="s-bot">Obvykle do 2 pracovních dnů.</span><span className="s-typing"><i /><i /><i /></span></div></>;
    default: return null;
  }
}

function ModuleDetail({ m, index }: { m: HubModule; index: number }) {
  const [active, setActive] = useState(0);
  const status = statusOf(m);
  const Icon = m.icon;
  const sceneId = `scene-${m.id}`;
  return <section className={`m-module-detail${index % 2 ? ' is-flipped' : ''}`} id={m.id} aria-labelledby={`${m.id}-title`}>
    <div className="m-module-copy" data-reveal={index % 2 ? 'slide-r' : 'slide-l'}><div className="m-module-meta"><span className="m-module-icon"><Icon aria-hidden="true" /></span><span className="m-module-index">0{index + 1}</span><span className="m-eyebrow">{m.label}</span><span className={`m-status m-status-${status}`}>{status === 'live' && <span className="m-status-dot" aria-hidden="true" />}{STATUS_LABEL[status]}</span></div><h2 id={`${m.id}-title`}>{m.title}</h2><p>{m.text}</p>
      <ul className="m-module-features" aria-label={`Co umí ${m.label}`}>{m.bullets.map((b, i) => <li key={b}><button type="button" aria-pressed={active === i} aria-controls={sceneId} onClick={() => setActive(i)} onFocus={() => setActive(i)} onPointerEnter={e => { if (e.pointerType === 'mouse') setActive(i); }}><CircleCheck size={18} aria-hidden="true" /><span>{b}</span><ArrowRight size={15} className="m-feature-go" aria-hidden="true" /></button></li>)}</ul>
      {status === 'demo' ? <a className="m-text-link" href={'/aplikace#' + m.id}>Vyzkoušet v ukázce<ArrowUpRight size={18} aria-hidden="true" /></a> : status === 'live' ? <a className="m-text-link" href="/prihlaseni">Přihlásit se do Hubu<ArrowRight size={18} aria-hidden="true" /></a> : <p className="m-module-planned">Modul připravujeme. Vpravo je návrh rozhraní se smyšlenými daty.</p>}</div>
    <div className="m-scene-wrap" data-reveal="scene"><div className={`m-scene m-scene-${m.id}`} id={sceneId} data-active={active} role="img" aria-label={`Ilustrační náhled modulu ${m.label}, zvýrazněno: ${m.bullets[active]}`}><div className="m-scene-bar" aria-hidden="true"><i /><i /><i /><span>{m.label}</span><em>Ukázka</em></div><div className="m-scene-body" aria-hidden="true"><ModuleScene id={m.id} /></div></div></div>
  </section>;
}

/** Sticky module index: shows where the visitor is, how far along the list they are, and jumps anywhere. */
function ModuleNav() {
  const [current, setCurrent] = useState(modules[0]!.id);
  const bar = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const sections = modules.map(m => document.getElementById(m.id)).filter((s): s is HTMLElement => !!s);
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // The current module is the last one whose top passed 45 % of the viewport; above the list it is the first.
        const line = window.innerHeight * 0.45;
        setCurrent((sections.filter(s => s.getBoundingClientRect().top < line).pop() ?? sections[0])?.id ?? modules[0]!.id);
        const first = sections[0], last = sections[sections.length - 1];
        if (!first || !last || !progress.current) return;
        const start = first.offsetTop - window.innerHeight * 0.4, end = last.offsetTop + last.offsetHeight - window.innerHeight * 0.6;
        progress.current.style.transform = `scaleX(${Math.min(1, Math.max(0, (window.scrollY - start) / (end - start)))})`;
      });
    };
    onScroll(); window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, []);
  useEffect(() => {
    // Keep the active pill in view inside the horizontally scrolling bar, without scrolling the page.
    const pill = bar.current?.querySelector<HTMLElement>(`a[href="#${current}"]`);
    const list = bar.current?.querySelector<HTMLElement>('.m-module-pills');
    if (pill && list && list.scrollWidth > list.clientWidth) list.scrollTo({ left: pill.offsetLeft - list.clientWidth / 2 + pill.offsetWidth / 2, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [current]);
  return <div className="m-module-nav" ref={bar}><nav aria-label="Moduly" className="m-module-pills">{modules.map(({ id, icon: Icon, label }) => <a href={'#' + id} key={id} aria-current={current === id ? 'location' : undefined}><Icon size={16} aria-hidden="true" />{label}</a>)}</nav><span className="m-module-progress" aria-hidden="true"><span ref={progress} /></span></div>;
}

export function FeaturesPage() {
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);
  return <div className="marketing m-features-page" ref={root}><MarketingHeader current="/funkce" /><main id="obsah"><section className="m-features-hero"><span className="m-eyebrow m-enter" style={{ '--d': 0 } as React.CSSProperties}>PROZKOUMEJTE SOFTEMA HUB</span><h1><span className="m-line m-enter" style={{ '--d': 1 } as React.CSSProperties}>Jednotlivě užitečné.</span><br /><span className="m-line m-accent m-enter" style={{ '--d': 2 } as React.CSSProperties}>Společně silnější.</span></h1><p className="m-enter" style={{ '--d': 3 } as React.CSSProperties}>Jeden pracovní prostor pro celý vztah se zákazníkem.<br />Vyberte modul a kliknutím na funkci uvidíte, kde ji v rozhraní najdete.</p>{LIVE && <p className="m-hero-status m-enter" style={{ '--d': 4 } as React.CSSProperties}><span className="m-status-dot" aria-hidden="true" />U každého modulu je uvedeno, jestli je v provozu, nebo ho připravujeme.</p>}</section>
    <ModuleNav /><div className="m-section m-module-list">{modules.map((m, i) => <ModuleDetail m={m} index={i} key={m.id} />)}<div className="m-feature-demo-note" data-reveal="fade"><Sparkles size={18} aria-hidden="true" /><p>{LIVE ? 'Náhledy modulů jsou ilustrace se smyšlenými daty. V provozu jsou kontakty a CRM, tým a zabezpečení účtu; ostatní moduly připravujeme a externí služby (odesílání e-mailů, platby) zatím nejsou připojené.' : 'Prozkoumáváte interaktivní prototyp s ukázkovými daty. Všechny moduly demonstrují návrh práce v Hubu; externí služby zatím nejsou připojené.'}</p></div><FinalCTA /></div></main><MarketingFooter /></div>;
}
