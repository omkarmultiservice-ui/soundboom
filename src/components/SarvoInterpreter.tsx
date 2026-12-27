import { useEffect, useRef, useState } from 'react';
import { Headphones, Loader2, Mic, RefreshCw, Send, Square, Volume2 } from 'lucide-react';
import { AUTO_LANGUAGE, SUPPORTED_LANGUAGES, type InterpreterTurn, type LocalLanguage } from '../types/music';

interface AudioDevice { deviceId: string; label: string; }
type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => BrowserSpeechRecognition;
  webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
};
export interface InterpreterActionPayload {
  action: string; query: string; categoryId: string; responseText: string; englishTranslation: string;
  transcript?: string; filterKeywords?: string; detectedLanguage?: string; wordCount?: number; engine?: string; sttEngine?: string;
}
interface Props {
  selectedLanguage: LocalLanguage; onLanguageChange: (language: LocalLanguage) => void;
  onExecuteAction: (payload: InterpreterActionPayload) => Promise<string | { matchingCount: number } | void> | string | { matchingCount: number } | void;
  onAudioOutputChange: (deviceId: string, label: string | null) => void;
  history: InterpreterTurn[]; onAddTurn: (turn: InterpreterTurn) => void; onClearHistory: () => void;
  title?: string; description?: string;
  sttEndpoint?: string; interpretEndpoint?: string;
}
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => { const value = typeof reader.result === 'string' ? reader.result : ''; resolve(value.slice(value.indexOf(',') + 1)); };
    reader.onerror = reject; reader.readAsDataURL(blob);
  });
}
const TTS_CODES = new Set(['en-IN','hi-IN','bn-IN','gu-IN','kn-IN','ml-IN','mr-IN','od-IN','pa-IN','ta-IN','te-IN']);
const LANGUAGE_CODES: Record<string,string> = { english:'en-IN', hindi:'hi-IN', marathi:'mr-IN', bengali:'bn-IN', gujarati:'gu-IN', kannada:'kn-IN', malayalam:'ml-IN', punjabi:'pa-IN', tamil:'ta-IN', telugu:'te-IN', odia:'od-IN' };
function matchingCountSpeech(count: number, language: string): { spoken: string; english: string } {
  const key = language.toLowerCase().replace(/-.*/, '').trim();
  const messages: Record<string, { found: (n: number) => string; none: string }> = {
    en: { found: n => `I found ${n} matching YouTube videos.`, none: 'I could not find any matching YouTube videos.' },
    hi: { found: n => `आपकी खोज से ${n} मिलते-जुलते YouTube वीडियो मिले हैं।`, none: 'आपकी खोज से कोई मिलता-जुलता YouTube वीडियो नहीं मिला।' },
    mr: { found: n => `तुमच्या शोधाशी जुळणारे ${n} YouTube व्हिडिओ सापडले आहेत।`, none: 'तुमच्या शोधाशी जुळणारे YouTube व्हिडिओ सापडले नाहीत।' },
    bn: { found: n => `আপনার অনুসন্ধানে ${n}টি মিলে যাওয়া YouTube ভিডিও পাওয়া গেছে।`, none: 'আপনার অনুসন্ধানে মিলে যাওয়া কোনো YouTube ভিডিও পাওয়া যায়নি।' },
    gu: { found: n => `તમારી શોધમાં ${n} મેળ ખાતા YouTube વિડિયો મળ્યા છે.`, none: 'તમારી શોધમાં મેળ ખાતો કોઈ YouTube વિડિયો મળ્યો નથી.' },
    kn: { found: n => `ನಿಮ್ಮ ಹುಡುಕಾಟಕ್ಕೆ ಹೊಂದುವ ${n} YouTube ವೀಡಿಯೊಗಳು ಸಿಕ್ಕಿವೆ.`, none: 'ನಿಮ್ಮ ಹುಡುಕಾಟಕ್ಕೆ ಹೊಂದುವ YouTube ವೀಡಿಯೊಗಳು ಸಿಗಲಿಲ್ಲ.' },
    ml: { found: n => `നിങ്ങളുടെ തിരച്ചിലിന് അനുയോജ്യമായ ${n} YouTube വീഡിയോകൾ കണ്ടെത്തി.`, none: 'നിങ്ങളുടെ തിരച്ചിലിന് അനുയോജ്യമായ YouTube വീഡിയോകൾ കണ്ടെത്താനായില്ല.' },
    pa: { found: n => `ਤੁਹਾਡੀ ਖੋਜ ਨਾਲ ਮਿਲਦੇ ${n} YouTube ਵੀਡੀਓ ਮਿਲੇ ਹਨ।`, none: 'ਤੁਹਾਡੀ ਖੋਜ ਨਾਲ ਮਿਲਦਾ ਕੋਈ YouTube ਵੀਡੀਓ ਨਹੀਂ ਮਿਲਿਆ।' },
    ta: { found: n => `உங்கள் தேடலுக்குப் பொருந்தும் ${n} YouTube காணொளிகள் கிடைத்துள்ளன.`, none: 'உங்கள் தேடலுக்குப் பொருந்தும் YouTube காணொளிகள் எதுவும் கிடைக்கவில்லை.' },
    te: { found: n => `మీ శోధనకు సరిపోలిన ${n} YouTube వీడియోలు దొరికాయి.`, none: 'మీ శోధనకు సరిపోలిన YouTube వీడియోలు ఏవీ దొరకలేదు.' },
    od: { found: n => `ଆପଣଙ୍କ ସନ୍ଧାନ ସହ ମେଳ ଖାଉଥିବା ${n}ଟି YouTube ଭିଡିଓ ମିଳିଛି।`, none: 'ଆପଣଙ୍କ ସନ୍ଧାନ ସହ ମେଳ ଖାଉଥିବା କୌଣସି YouTube ଭିଡିଓ ମିଳିଲା ନାହିଁ।' },
  };
  const english = count > 0 ? `I found ${count} matching YouTube videos.` : 'I could not find any matching YouTube videos.';
  const localized = messages[key];
  return { spoken: localized ? (count > 0 ? localized.found(count) : localized.none) : english, english };
}


export function SarvoInterpreter({ selectedLanguage, onLanguageChange, onExecuteAction, onAudioOutputChange, history, onAddTurn, onClearHistory, title = 'Play your favorite YouTube videos using Voice Search !!!', description = 'Speak naturally in your language and SoundBoom will find the right YouTube videos.', sttEndpoint = '/api/youtube/stt', interpretEndpoint = '/api/youtube/interpret' }: Props) {
  const [inputs,setInputs] = useState<AudioDevice[]>([]);
  const [outputs,setOutputs] = useState<AudioDevice[]>([]);
  const [inputId,setInputId] = useState('');
  const [outputId,setOutputId] = useState('');
  const [listening,setListening] = useState(false);
  const [processing,setProcessing] = useState(false);
  const [typedCommand,setTypedCommand] = useState('');
  const [transcript,setTranscript] = useState('');
  const [liveTranscript,setLiveTranscript] = useState('');
  const [liveInterim,setLiveInterim] = useState('');
  const [livePreviewAvailable,setLivePreviewAvailable] = useState(true);
  const [responseText,setResponseText] = useState('');
  const [error,setError] = useState('');
  const [status,setStatus] = useState('Voice service is ready');
  const [latency,setLatency] = useState<number|null>(null);
  const [audioUrl,setAudioUrl] = useState('');
  const [audioLevel,setAudioLevel] = useState(0);
  const recorderRef = useRef<MediaRecorder|null>(null);
  const streamRef = useRef<MediaStream|null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement|null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition|null>(null);
  const recordingActiveRef = useRef(false);
  const audioContextRef = useRef<AudioContext|null>(null);
  const animationFrameRef = useRef<number|null>(null);

  const refreshDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setInputs(list.filter(d=>d.kind==='audioinput').map((d,i)=>({deviceId:d.deviceId,label:d.label||`Microphone ${i+1}`})));
      setOutputs(list.filter(d=>d.kind==='audiooutput').map((d,i)=>({deviceId:d.deviceId,label:d.label||`Speaker ${i+1}`})));
    } catch { /* default audio devices remain available */ }
  };
  useEffect(() => {
    void refreshDevices();
    return () => {
      recordingActiveRef.current = false;
      if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
      audioContextRef.current?.close().catch(()=>{});
      streamRef.current?.getTracks().forEach(t=>t.stop());
      audioRef.current?.pause();
    };
  }, []);
  const stopLivePreview = () => {
    recordingActiveRef.current = false;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onend = null;
      try { recognition.stop(); } catch { /* already stopped */ }
    }
    setLiveInterim('');
  };

  const startLivePreview = () => {
    const SpeechRecognitionCtor = (window as SpeechRecognitionWindow).SpeechRecognition
      || (window as SpeechRecognitionWindow).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setLivePreviewAvailable(false);
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = selectedLanguage.code === 'auto' ? 'en-IN' : selectedLanguage.code;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event: any) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript || '';
          if (result?.isFinal) finalText += text + ' ';
          else interimText += text;
        }
        setLiveTranscript(finalText.trim());
        setLiveInterim(interimText.trim());
      };
      recognition.onerror = (event: any) => {
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setLivePreviewAvailable(false);
          recordingActiveRef.current = false;
        }
      };
      recognition.onend = () => {
        if (recordingActiveRef.current && recognitionRef.current === recognition) {
          try { recognition.start(); } catch { /* browser may already be restarting */ }
        }
      };
      recognitionRef.current = recognition;
      recognition.start();
      setLivePreviewAvailable(true);
    } catch {
      setLivePreviewAvailable(false);
    }
  };

  const stopStream = () => {
    if (animationFrameRef.current !== null) { cancelAnimationFrame(animationFrameRef.current); animationFrameRef.current=null; }
    audioContextRef.current?.close().catch(()=>{}); audioContextRef.current=null;
    setAudioLevel(0);
    streamRef.current?.getTracks().forEach(t=>t.stop()); streamRef.current=null;
  };

  const speak = async (spoken:string, lang:string, english:string) => {
    let code = lang;
    let text = spoken;
    if (!TTS_CODES.has(code)) { code = LANGUAGE_CODES[lang.toLowerCase()] || 'en-IN'; text = english || spoken; }
    const started = performance.now();
    const resp = await fetch('/api/sarvam/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,languageCode:code})});
    if (!resp.ok) { const body=await resp.json().catch(()=>({})) as {error?:string}; throw new Error(body.error||'Could not prepare the spoken response.'); }
    const blob = await resp.blob();
    const ready = Math.round(performance.now()-started);
    setLatency(ready);
    const url=URL.createObjectURL(blob); setAudioUrl(url);
    const audio=new Audio(url); audioRef.current?.pause(); audioRef.current=audio;
    const routed = audio as HTMLAudioElement & {setSinkId?:(id:string)=>Promise<void>};
    if(outputId && routed.setSinkId) { try { await routed.setSinkId(outputId); } catch { /* unsupported route */ } }
    audio.onended=()=>setStatus('Voice response played');
    try { await audio.play(); } catch { setStatus('Voice response ready — use the audio player below.'); }
    return ready;
  };

  const processTranscript = async (raw:string, code=selectedLanguage.code, engine='sarvam_saaras_v4') => {
    const clean=raw.trim();
    if(!clean) { setError('No speech was detected. Please speak clearly or type your request.'); setProcessing(false); return; }
    setTranscript(clean); setLiveTranscript(clean); setLiveInterim(''); setResponseText(''); setLatency(null); setError(''); setProcessing(true);
    setStatus('Understanding your request and preparing the search query…');
    try {
      const response=await fetch(interpretEndpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({transcript:clean,languageCode:code,languageName:selectedLanguage.label})});
      const interpreted=await response.json() as InterpreterActionPayload & {error?:string};
      if(!response.ok) throw new Error(interpreted.error||'Could not interpret your request.');
      setStatus('Searching the requested catalog…');
      const feedback=await onExecuteAction({...interpreted,transcript:clean,sttEngine:engine,wordCount:interpreted.wordCount??clean.split(/\\s+/).filter(Boolean).length});
      const matchingCount = feedback && typeof feedback === 'object' ? feedback.matchingCount : undefined;
      const countSpeech = typeof matchingCount === 'number'
        ? matchingCountSpeech(matchingCount, interpreted.detectedLanguage || selectedLanguage.label)
        : null;
      const feedbackText = typeof feedback === 'string' ? feedback : '';
      const spoken = countSpeech
        ? [interpreted.responseText, countSpeech.spoken].filter(Boolean).join(' ')
        : (feedbackText || interpreted.responseText || 'Your search is ready.');
      const spokenEnglish = countSpeech?.english || interpreted.englishTranslation || spoken;
      setResponseText(spoken); setStatus('Preparing your spoken response…');
      let voiceTime:number|undefined; let voiceEngine:InterpreterTurn['voiceEngine']='text';
      try {
        const detected=(interpreted.detectedLanguage||selectedLanguage.label).toLowerCase();
        const ttsCode=TTS_CODES.has(code)?code:(LANGUAGE_CODES[detected]||code);
        voiceTime=await speak(spoken,ttsCode,spokenEnglish);
        voiceEngine='sarvam'; setStatus('Voice response ready');
      } catch(e:any) { setError(e?.message||'Voice response failed. Written response is available.'); setStatus('Written response ready; voice generation failed.'); }
      onAddTurn({
        id:String(Date.now()),timestamp:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),
        languageName:selectedLanguage.nativeLabel,transcript:clean,action:interpreted.action||'youtube_search',
        query:interpreted.query,categoryId:interpreted.categoryId,responseText:spoken,
        englishTranslation:spokenEnglish,voiceEngine,
        ...(voiceTime===undefined?{}:{voiceLatencyMs:voiceTime}),
      });
    } catch(e:any) { setError(e?.message||'Interpreter request failed.'); setStatus('Interpreter request failed'); }
    finally { setProcessing(false); }
  };

  const startRecording = async () => {
    setError(''); setTranscript(''); setLiveTranscript(''); setLiveInterim(''); setResponseText(''); setStatus('Listening…'); chunksRef.current=[];
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:inputId?{deviceId:{exact:inputId}}:true});
      streamRef.current=stream; await refreshDevices();
      // Drive a lightweight live waveform from the microphone signal only.
      // This is visual feedback; recording and speech recognition remain unchanged.
      const AudioContextCtor = window.AudioContext;
      if (AudioContextCtor) {
        try {
          const context = new AudioContextCtor();
          audioContextRef.current = context;
          const source = context.createMediaStreamSource(stream);
          const analyser = context.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const samples = new Uint8Array(analyser.fftSize);
          const animate = () => {
            if (!recordingActiveRef.current) return;
            analyser.getByteTimeDomainData(samples);
            let sum = 0;
            for (let i = 0; i < samples.length; i += 1) { const value = (samples[i] - 128) / 128; sum += value * value; }
            setAudioLevel(Math.min(1, Math.sqrt(sum / samples.length) * 5));
            animationFrameRef.current = requestAnimationFrame(animate);
          };
          void context.resume().catch(()=>{});
          animationFrameRef.current = requestAnimationFrame(animate);
        } catch { setAudioLevel(0); }
      }
      const preferred=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg'];
      const mime=typeof MediaRecorder.isTypeSupported==='function'?preferred.find(t=>MediaRecorder.isTypeSupported(t)):undefined;
      const recorder=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);
      recorderRef.current=recorder;
      recorder.ondataavailable=e=>{if(e.data.size)chunksRef.current.push(e.data);};
      recorder.onstop=async()=>{
        stopLivePreview(); setListening(false); stopStream();
        const blob=new Blob(chunksRef.current,{type:recorder.mimeType||'audio/webm'});
        if(blob.size<150){setError('The recording was too short. Please try again.');return;}
        setProcessing(true);setStatus('Transcribing your voice…');
        try {
          const audioBase64=await blobToBase64(blob);
          const stt=await fetch(sttEndpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({audioBase64,mimeType:blob.type||'audio/webm',languageCode:selectedLanguage.code})});
          const data=await stt.json() as {text?:string;detectedLanguage?:string;error?:string};
          if(!stt.ok||!data.text?.trim()) throw new Error(data.error||'Could not transcribe the recording.');
          setLiveTranscript(data.text.trim()); setLiveInterim('');
          await processTranscript(data.text,data.detectedLanguage||selectedLanguage.code);
        } catch(e:any){setError(e?.message||'Speech recognition failed.');setStatus('Speech recognition failed');setProcessing(false);}
      };
      recorder.start(200);setListening(true);recordingActiveRef.current=true;startLivePreview();
    } catch(e:any){stopLivePreview();stopStream();setListening(false);setError(e?.name==='NotAllowedError'?'Microphone permission was denied. Please allow microphone access.':e?.message||'Unable to access the selected microphone.');setStatus('Microphone unavailable');}
  };
  const stopRecording=()=>{stopLivePreview();const r=recorderRef.current;if(r&&r.state!=='inactive')r.stop();};
  const submitTyped=async(e:React.FormEvent)=>{e.preventDefault();if(!typedCommand.trim()||processing)return;const command=typedCommand;setTypedCommand('');await processTranscript(command,selectedLanguage.code,'typed');};

  return <section className="space-y-6 rounded-2xl border border-[rgba(243,242,238,0.1)] bg-[#15171c] p-5 sm:p-7">
    <div className="space-y-2">
      <h1 className="font-display text-3xl font-bold tracking-tight text-[#f3f2ee] sm:text-4xl">{title}</h1>
      <p className="max-w-3xl text-sm leading-relaxed text-[#9b9a94]">{description}</p>
      <div className="flex flex-wrap gap-2 pt-1 text-xs">
        <span className="rounded-full border border-[#e2a45e]/30 bg-[#e2a45e]/10 px-3 py-1 text-[#e2a45e]">Voice capture & speech recognition</span>
        <span className="rounded-full border border-[rgba(243,242,238,0.12)] px-3 py-1 text-[#c5c2ba]">AI translation & search preparation</span>
        <span className="rounded-full border border-[rgba(243,242,238,0.12)] px-3 py-1 text-[#c5c2ba]">Spoken voice response</span>
      </div>
    </div>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)]">
      <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#0e0f12] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label htmlFor="sarvo-language" className="text-xs font-medium text-[#9b9a94]">Speak in</label>
          <select id="sarvo-language" value={selectedLanguage.code} onChange={e=>{const next=[AUTO_LANGUAGE,...SUPPORTED_LANGUAGES].find(l=>l.code===e.target.value);if(next)onLanguageChange(next);}} className="max-w-full rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#15171c] px-3 py-2 text-sm text-[#f3f2ee]">
            {[AUTO_LANGUAGE,...SUPPORTED_LANGUAGES].map(l=><option key={l.code} value={l.code}>{l.nativeLabel} · {l.label}</option>)}
          </select>
        </div>
        <div className="flex flex-col items-center py-8 text-center">
          <button type="button" onClick={listening?stopRecording:startRecording} disabled={processing} aria-label={listening?'Stop recording':'Start voice search'} className={`flex h-24 w-24 items-center justify-center rounded-full border transition-all disabled:opacity-60 ${listening?'border-[#e2a45e] bg-[#e2a45e]/20 text-[#e2a45e]':'border-[rgba(243,242,238,0.18)] bg-[#1c1f26] text-[#f3f2ee] hover:border-[#e2a45e] hover:text-[#e2a45e]'}`}>
            {processing?<Loader2 className="h-8 w-8 animate-spin text-[#e2a45e]"/>:listening?<Square className="h-7 w-7 fill-current"/>:<Mic className="h-9 w-9"/>}
          </button>
          <p className="mt-4 text-base font-medium text-[#f3f2ee]">{processing?'Processing your request…':listening?'Listening — tap to finish':'Tap the microphone and speak'}</p>
          <p className="mt-1 text-xs text-[#9b9a94]">{status}</p>
          <div className="mt-5 flex h-10 items-center justify-center gap-1.5" role="img" aria-label={listening ? 'Live microphone waveform' : 'Microphone waveform idle'}>
            {Array.from({length: 24}).map((_, index) => {
              const shape = 0.22 + Math.abs(Math.sin((index + 1) * 0.48)) * 0.78;
              const height = listening ? Math.max(5, Math.round((5 + audioLevel * 31 * shape))) : 5;
              return <span key={index} className={`w-1 rounded-full transition-[height] duration-100 ${listening ? 'bg-[#e2a45e]' : 'bg-[rgba(243,242,238,0.18)]'}`} style={{height:`${height}px`}}/>;
            })}
          </div>
        </div>
        <div className="mb-5 rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-4 text-left">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#c5c2ba]">Live speech-to-text</h2>
            <span className={`text-[10px] ${listening ? 'text-[#e2a45e]' : 'text-[#77766f]'}`}>{listening ? 'Listening' : transcript ? 'Final transcript' : 'Waiting for speech'}</span>
          </div>
          {livePreviewAvailable ? (
            <p aria-live="polite" className="min-h-12 whitespace-pre-wrap text-sm leading-relaxed text-[#f3f2ee]">
              {liveTranscript || liveInterim ? <>{liveTranscript}{liveTranscript && liveInterim ? ' ' : ''}<span className="text-[#e2a45e]">{liveInterim}</span></> : <span className="text-[#77766f]">{listening ? 'Speak now. Your recognised words will appear here…' : 'Your spoken words will appear here while recording.'}</span>}
            </p>
          ) : (
            <p className="min-h-12 text-xs leading-relaxed text-[#9b9a94]">Live preview is not supported by this browser. Saaras V4 will still provide the final transcript after you stop recording.</p>
          )}
          <p className="mt-2 text-[10px] text-[#77766f]">Live text is a preview; the final transcript is verified after recording.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-xs text-[#9b9a94]"><span className="flex items-center gap-1.5"><Mic className="h-3.5 w-3.5"/>Microphone</span>
            <select value={inputId} onChange={e=>setInputId(e.target.value)} className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#15171c] px-3 py-2 text-sm text-[#f3f2ee]"><option value="">System default</option>{inputs.map(d=><option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}</select>
          </label>
          <label className="space-y-1.5 text-xs text-[#9b9a94]"><span className="flex items-center gap-1.5"><Headphones className="h-3.5 w-3.5"/>Audio output</span>
            <select value={outputId} onChange={e=>{setOutputId(e.target.value);const d=outputs.find(x=>x.deviceId===e.target.value);onAudioOutputChange(e.target.value,d?.label||null);}} className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#15171c] px-3 py-2 text-sm text-[#f3f2ee]"><option value="">System default</option>{outputs.map(d=><option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}</select>
          </label>
        </div>
        <button type="button" onClick={()=>void refreshDevices()} className="mt-3 inline-flex items-center gap-1.5 text-xs text-[#9b9a94] hover:text-[#f3f2ee]"><RefreshCw className="h-3 w-3"/>Refresh audio devices</button>
        <form onSubmit={submitTyped} className="mt-5 flex gap-2 border-t border-[rgba(243,242,238,0.08)] pt-5">
          <input value={typedCommand} onChange={e=>setTypedCommand(e.target.value)} placeholder={selectedLanguage.samplePrompt||'Type a search request…'} className="min-w-0 flex-1 rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#15171c] px-3.5 py-2.5 text-sm text-[#f3f2ee] placeholder:text-[#6f6e69]"/>
          <button type="submit" disabled={processing||!typedCommand.trim()} className="inline-flex items-center gap-2 rounded-lg bg-[#e2a45e] px-4 py-2.5 text-sm font-semibold text-[#0e0f12] disabled:opacity-50"><Send className="h-4 w-4"/>Send</button>
        </form>
      </div>
      <div className="space-y-4">
        <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#0e0f12] p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#f3f2ee]"><Volume2 className="h-4 w-4 text-[#e2a45e]"/>Interpreter response</h2>
          {transcript&&<><p className="mt-4 text-xs text-[#9b9a94]">Captured speech</p><p className="mt-1 text-sm text-[#c5c2ba]">“{transcript}”</p></>}
          {responseText?<p className="mt-4 text-sm leading-relaxed text-[#f3f2ee]">{responseText}</p>:<p className="mt-4 text-sm text-[#77766f]">Your interpreted request and spoken confirmation will appear here.</p>}
          {latency!==null&&<p className="mt-3 text-xs text-[#e2a45e]">Voice response ready in <strong className="font-mono">{(latency/1000).toFixed(2)}s</strong></p>}
          {audioUrl&&<audio className="mt-3 w-full" controls src={audioUrl}/>}
        </div>
        {error&&<div role="alert" className="rounded-lg border border-red-400/30 bg-red-950/30 px-4 py-3 text-xs text-red-200">{error}</div>}
      </div>
    </div>
    <div className="space-y-3">
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-[#f3f2ee]">Recent voice instructions</h2>{history.length>0&&<button type="button" onClick={onClearHistory} className="text-xs text-[#9b9a94] hover:text-[#f3f2ee]">Clear history</button>}</div>
      {history.length===0?<p className="rounded-lg border border-[rgba(243,242,238,0.08)] px-4 py-5 text-center text-xs text-[#77766f]">Your voice instructions and spoken responses will be listed here.</p>:<div className="divide-y divide-[rgba(243,242,238,0.08)]">{history.map(t=><div key={t.id} className="space-y-1.5 py-3">
        <p className="text-[11px] text-[#8d8b84]">{t.timestamp} · {t.languageName} · {t.voiceEngine==='sarvam'?'Enhanced voice':'Text response'}{t.voiceLatencyMs!==undefined?` · ${(t.voiceLatencyMs/1000).toFixed(2)}s`:''}</p>
        <p className="text-xs text-[#c5c2ba]">“{t.transcript}”</p><p className="text-sm text-[#f3f2ee]">{t.responseText}</p>{t.query&&<p className="text-xs text-[#e2a45e]">YouTube query: {t.query}</p>}
      </div>)}</div>}
    </div>
  </section>;
}
