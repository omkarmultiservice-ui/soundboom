import { useEffect, useRef } from 'react';
import { ArrowRight, AudioLines, Infinity, Languages, Mic, Search, Sparkles } from 'lucide-react';
import type { AppView } from '../types/music';

interface HomePageProps { onNavigate: (view: AppView) => void; }

const catalogs = [
  { name: 'Spotify', description: 'Find songs, artists, albums and playlists. Discover music and play your next favourite.', view: 'discover' as AppView, logo: 'https://cdn.simpleicons.org/spotify/1DB954', action: 'Search music', color: 'border-[#1DB954]/25 hover:border-[#1DB954]/60' },
  { name: 'Flipkart', description: 'Find products by simply saying what you need. Explore product matches from your voice request.', view: 'shopping-search' as AppView, logo: 'https://upload.wikimedia.org/wikipedia/commons/6/69/Flipkart_Logo_as_of_2025.png', action: 'Find products', color: 'border-[#2874F0]/25 hover:border-[#2874F0]/60' },
  { name: 'YouTube', description: 'Search videos, performances, music and more using the language you speak every day.', view: 'youtube' as AppView, logo: 'https://cdn.simpleicons.org/youtube/FF0033', action: 'Search videos', color: 'border-[#FF0033]/25 hover:border-[#FF0033]/60' },
];
const features = [
  { icon: Languages, title: 'Your language. Your voice.', copy: 'Speak naturally in your native language. No need to translate your thoughts into English first.' },
  { icon: AudioLines, title: 'Understands what you mean', copy: 'Your spoken request is understood and shaped into a useful search phrase for the selected catalog.' },
  { icon: Infinity, title: 'Unlimited voice searches', copy: 'Keep exploring with unlimited voice searches—ask again, refine your request and discover more.' },
  { icon: Search, title: 'Results where you need them', copy: 'See matching music, videos or products in the relevant catalog and continue exploring from there.' },
];

export function HomePage({ onNavigate }: HomePageProps) {
 const topAdContainerRef = useRef<HTMLDivElement | null>(null);
 const adContainerRef = useRef<HTMLElement | null>(null);
 useEffect(() => {
  let cancelled = false;
  const sideKey = '53ba63c4328124b2bb2d4368a1c58fa5';
  const topKey = 'b8f1f984c39aac05e6c9182ee97839fc';
  const setAdOptions = (key: string, height: number) => {
   (window as Window & { atOptions?: { key: string; format: string; height: number; width: number; params: Record<string, never> } }).atOptions = {
    key,
    format: 'iframe',
    height,
    width: 160,
    params: {},
   };
  };
  const sideScript = document.createElement('script');
  const loadSideAd = () => {
   if (cancelled) return;
   setAdOptions(sideKey, 600);
   sideScript.src = `https://bauval.org/22/${sideKey}`;
   sideScript.setAttribute('data-cfasync', 'false');
   adContainerRef.current?.appendChild(sideScript);
  };
  setAdOptions(topKey, 300);
  const topScript = document.createElement('script');
  topScript.src = `https://bauval.org/22/${topKey}`;
  topScript.setAttribute('data-cfasync', 'false');
  topScript.onload = loadSideAd;
  topScript.onerror = loadSideAd;
  topAdContainerRef.current?.appendChild(topScript);
  return () => {
   cancelled = true;
   topScript.remove();
   sideScript.remove();
  };
 }, []);

 return <div className="relative pb-8">
  <aside ref={adContainerRef} aria-label="Advertisement" className="absolute right-0 top-0 hidden min-h-[600px] w-[160px] xl:block" />
  <div className="space-y-20 pb-8 xl:mr-[180px]">
  <div className="flex justify-center">
   <div ref={topAdContainerRef} aria-label="Advertisement" className="h-[300px] w-[160px]" />
  </div>
  <section className="relative isolate overflow-hidden rounded-[2rem] border border-white/10 bg-[#15171c] px-6 py-14 sm:px-10 lg:px-16 lg:py-20">
   <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-28 -z-10 h-96 w-96 rounded-full bg-[#e2a45e]/15 blur-3xl"/>
   <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 left-1/3 -z-10 h-80 w-80 rounded-full bg-[#7c5ce7]/15 blur-3xl"/>
   <div className="mx-auto max-w-4xl text-center">
    <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-[#e2a45e]/30 bg-[#e2a45e]/10 px-4 py-2 text-xs font-semibold tracking-[0.16em] text-[#f0bd82] uppercase"><Sparkles className="h-3.5 w-3.5"/>Introducing Unified Voice Search</div>
    <h1 className="mx-auto mt-7 max-w-4xl font-display text-4xl font-bold leading-[1.04] tracking-tight text-white sm:text-6xl lg:text-7xl">Just speak.<span className="block bg-gradient-to-r from-[#f5c78e] via-[#e2a45e] to-[#bda8ff] bg-clip-text text-transparent">SoundBox searches.</span></h1>
    <p className="mx-auto mt-6 max-w-2xl text-base leading-8 text-[#b9b8b3] sm:text-lg">Search Spotify, Flipkart and YouTube catalogs with your voice. Tell SoundBox what you want in your own native language and let your words lead the discovery.</p>
    <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
     <button type="button" onClick={()=>onNavigate('discover')} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#e2a45e] px-7 py-3.5 text-sm font-bold text-[#17130e] shadow-lg shadow-[#e2a45e]/15 transition hover:-translate-y-0.5 hover:bg-[#f0b875] sm:w-auto"><Mic className="h-4 w-4"/>Start voice searching<ArrowRight className="h-4 w-4"/></button>
     <button type="button" onClick={()=>onNavigate('youtube')} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-7 py-3.5 text-sm font-semibold text-white transition hover:bg-white/10 sm:w-auto">Explore catalogs</button>
    </div>
    <div className="mt-12 flex flex-wrap items-center justify-center gap-x-7 gap-y-3 text-xs text-[#85847f]"><span className="inline-flex items-center gap-2"><Mic className="h-3.5 w-3.5 text-[#e2a45e]"/>Speak naturally</span><span className="inline-flex items-center gap-2"><Languages className="h-3.5 w-3.5 text-[#e2a45e]"/>Native-language input</span><span className="inline-flex items-center gap-2"><Infinity className="h-3.5 w-3.5 text-[#e2a45e]"/>Unlimited voice searches</span></div>
   </div>
  </section>
  <section className="space-y-7">
   <div className="mx-auto max-w-2xl text-center"><p className="text-xs font-bold uppercase tracking-[0.2em] text-[#e2a45e]">One voice-first experience</p><h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">Three catalogs. Endless things to discover.</h2><p className="mt-3 text-sm leading-7 text-[#9b9a94]">Choose where you want to search. Speak your request in your language and SoundBox helps turn it into a catalog search.</p></div>
   <div className="grid gap-4 md:grid-cols-3">{catalogs.map(c=><article key={c.name} className={`group flex h-full flex-col rounded-2xl border bg-[#15171c] p-6 transition duration-300 hover:-translate-y-1 hover:bg-[#191c22] ${c.color}`}><div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#0e0f12] p-3"><img src={c.logo} alt={c.name+' logo'} className="h-8 w-8 object-contain" loading="lazy"/></div><h3 className="mt-5 font-display text-2xl font-bold text-white">{c.name}</h3><p className="mt-2 flex-1 text-sm leading-7 text-[#9b9a94]">{c.description}</p><button type="button" onClick={()=>onNavigate(c.view)} className="mt-6 inline-flex items-center gap-2 self-start text-sm font-semibold text-[#f0bd82] transition group-hover:gap-3">{c.action}<ArrowRight className="h-4 w-4"/></button></article>)}</div>
  </section>
  <section className="grid gap-10 rounded-3xl border border-white/10 bg-[#15171c] p-7 sm:p-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-center lg:p-14">
   <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-[#e2a45e]">Made for the way you speak</p><h2 className="mt-3 font-display text-3xl font-bold leading-tight text-white sm:text-4xl">Your voice should never be limited by language.</h2><p className="mt-4 text-sm leading-7 text-[#9b9a94]">Ask for what you want in the language that feels natural. SoundBox is designed to make voice-led discovery simple, comfortable and accessible.</p><button type="button" onClick={()=>onNavigate('discover')} className="mt-7 inline-flex items-center gap-2 rounded-lg bg-white px-5 py-3 text-sm font-bold text-[#111318] transition hover:bg-[#e9e7e2]">Try voice search<Mic className="h-4 w-4"/></button></div>
   <div className="grid gap-3 sm:grid-cols-2">{features.map(f=>{const Icon=f.icon;return <div key={f.title} className="rounded-2xl border border-white/10 bg-[#0e0f12]/70 p-5"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e2a45e]/10 text-[#e2a45e]"><Icon className="h-5 w-5"/></div><h3 className="mt-4 text-sm font-bold text-white">{f.title}</h3><p className="mt-2 text-xs leading-6 text-[#96958f]">{f.copy}</p></div>})}</div>
  </section>
  <section className="rounded-3xl border border-[#e2a45e]/20 bg-gradient-to-r from-[#e2a45e]/10 via-[#15171c] to-[#7c5ce7]/10 px-6 py-12 text-center sm:px-10"><div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e2a45e] text-[#17130e]"><Mic className="h-7 w-7"/></div><h2 className="mt-5 font-display text-3xl font-bold text-white sm:text-4xl">Say it your way. Find it with SoundBox.</h2><p className="mx-auto mt-3 max-w-xl text-sm leading-7 text-[#a7a59f]">Music, videos and products are just a voice request away. Start exploring with Unified Voice Search.</p><button type="button" onClick={()=>onNavigate('discover')} className="mt-7 inline-flex items-center gap-2 rounded-xl bg-[#e2a45e] px-7 py-3.5 text-sm font-bold text-[#17130e] transition hover:bg-[#f0b875]">Explore SoundBox<ArrowRight className="h-4 w-4"/></button></section>
  </div>
 </div>;
}
