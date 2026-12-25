import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  Headphones,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import {
  AUTO_LANGUAGE,
  SUPPORTED_LANGUAGES,
  type AuthStatus,
  type ElevenLabsVoice,
  type InterpreterTurn,
  type LocalLanguage,
  type Track,
} from '../types/music';
import { SetupNotice } from './SetupNotice';

interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
  likelyBluetooth: boolean;
}

export interface InterpreterActionPayload {
  action: string;
  query: string;
  categoryId: string;
  responseText: string;
  englishTranslation: string;
  transcript?: string;
  filterKeywords?: string;
  detectedLanguage?: string;
  wordCount?: number;
  engine?: string;
  sttEngine?: string;
}

interface YouTubeInterpreterConsoleProps {
  authStatus: AuthStatus | null;
  selectedLanguage: LocalLanguage;
  onLanguageChange: (lang: LocalLanguage) => void;
  currentTrack: Track | null;
  onExecuteAction: (payload: InterpreterActionPayload) => Promise<string | void> | string | void;
  onAudioOutputChange: (deviceId: string, label: string | null) => void;
  history: InterpreterTurn[];
  onAddTurn: (turn: InterpreterTurn) => void;
  onClearHistory: () => void;
  title?: string;
  description?: string;
  sttEndpoint?: string;
  interpretEndpoint?: string;
  includeAutoLanguage?: boolean;
  allowCloudflareVoice?: boolean;
  hideHeader?: boolean;
  textPlaceholder?: string;
  inputLabel?: string;
  inputId?: string;
  setupNoticeMessage?: string;
  hideHistory?: boolean;
  onTranscriptCaptured?: (transcript: string) => void;
}

const BT_PATTERN = /bluetooth|airpods|buds|headset|hands-free|wh-|wf-|bose|jabra|sony|beats|marshall|sennheiser|earphone|wireless/i;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function YouTubeInterpreterConsole({
  authStatus,
  selectedLanguage,
  onLanguageChange,
  currentTrack,
  onExecuteAction,
  onAudioOutputChange,
  history,
  onAddTurn,
  onClearHistory,
  title,
  description,
  sttEndpoint = '/api/youtube/stt',
  interpretEndpoint = '/api/youtube/interpret',
  includeAutoLanguage = true,
  allowCloudflareVoice = true,
  hideHeader = false,
  textPlaceholder,
  inputLabel,
  inputId = 'interpreter-text-youtube',
  setupNoticeMessage,
  hideHistory = false,
  onTranscriptCaptured,
}: YouTubeInterpreterConsoleProps) {
  const languageOptions = includeAutoLanguage
    ? [AUTO_LANGUAGE, ...SUPPORTED_LANGUAGES]
    : SUPPORTED_LANGUAGES;

  const [inputs, setInputs] = useState<AudioDeviceOption[]>([]);
  const [outputs, setOutputs] = useState<AudioDeviceOption[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>('');
  const [selectedOutputId, setSelectedOutputId] = useState<string>('');
  const [btDeviceName, setBtDeviceName] = useState<string | null>(null);
  const [btStatusMessage, setBtStatusMessage] = useState<string | null>(null);

  const [voices, setVoices] = useState<ElevenLabsVoice[]>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('');
  const [useBrowserFallback, setUseBrowserFallback] = useState(false);

  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [typedCommand, setTypedCommand] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const recognitionRef = useRef<any>(null);
  const speechTranscriptRef = useRef<string>('');
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  const enumerateAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inList: AudioDeviceOption[] = [];
      const outList: AudioDeviceOption[] = [];

      devices.forEach((d, idx) => {
        const cleanLabel =
          d.label ||
          (d.kind === 'audioinput' ? `Microphone ${idx + 1}` : `Speaker ${idx + 1}`);
        const opt: AudioDeviceOption = {
          deviceId: d.deviceId,
          label: cleanLabel,
          kind: d.kind,
          likelyBluetooth: BT_PATTERN.test(cleanLabel),
        };
        if (d.kind === 'audioinput') inList.push(opt);
        if (d.kind === 'audiooutput') outList.push(opt);
      });

      setInputs(inList);
      setOutputs(outList);

      const btIn = inList.find((d) => d.likelyBluetooth);
      const inputStillExists = Boolean(
        selectedInputId && inList.some((d) => d.deviceId === selectedInputId),
      );
      if (!inputStillExists) {
        if (btIn) {
          setSelectedInputId(btIn.deviceId);
          setBtDeviceName(btIn.label);
        } else {
          setSelectedInputId(inList[0]?.deviceId || '');
          setBtDeviceName(null);
        }
      }

      const btOut = outList.find((d) => d.likelyBluetooth);
      const outputStillExists = Boolean(
        selectedOutputId && outList.some((d) => d.deviceId === selectedOutputId),
      );
      if (!outputStillExists) {
        if (btOut) {
          setSelectedOutputId(btOut.deviceId);
          onAudioOutputChange(btOut.deviceId, btOut.label);
        } else if (outList[0]) {
          setSelectedOutputId(outList[0].deviceId);
          onAudioOutputChange(outList[0].deviceId, btIn?.label || null);
        } else {
          setSelectedOutputId('');
        }
      }
    } catch {
      // Ignore enumeration errors before permission
    }
  }, [onAudioOutputChange, selectedInputId, selectedOutputId]);

  useEffect(() => {
    enumerateAudioDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', enumerateAudioDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', enumerateAudioDevices);
    };
  }, [enumerateAudioDevices]);

  // Load ElevenLabs voices
  useEffect(() => {
    let active = true;
    fetch('/api/elevenlabs/voices')
      .then((r) => r.json())
      .then((data: { configured?: boolean; voices?: ElevenLabsVoice[] }) => {
        if (!active) return;
        if (Array.isArray(data.voices) && data.voices.length > 0) {
          setVoices(data.voices);
          setSelectedVoiceId((prev) => prev || data.voices![0].id);
        }
      })
      .catch(() => {
        // Handled cleanly via authStatus notice
      });
    return () => {
      active = false;
    };
  }, []);

  const stopMeterAndStream = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setLevel(0);
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already stopped
      }
      recognitionRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopMeterAndStream();
      ttsAudioRef.current?.pause();
    };
  }, [stopMeterAndStream]);

  const handleScanBluetooth = async () => {
    setBtStatusMessage(null);
    const nav = navigator as Navigator & {
      bluetooth?: {
        requestDevice: (opts: {
          acceptAllDevices: boolean;
          optionalServices: string[];
        }) => Promise<{ name?: string; id: string }>;
      };
    };

    if (!nav.bluetooth?.requestDevice) {
      setBtStatusMessage(
        'Pair your Bluetooth headset in your device settings, then click Refresh Devices to select its microphone and audio output.',
      );
      await enumerateAudioDevices();
      return;
    }

    try {
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['battery_service', 'generic_access'],
      });
      const label = device.name || 'Paired Bluetooth Audio';
      setBtDeviceName(label);
      setBtStatusMessage(`Paired with ${label}. Refreshing audio routes…`);
      onAudioOutputChange(selectedOutputId, label);
      await enumerateAudioDevices();
    } catch (err: any) {
      if (err?.name === 'NotFoundError') {
        setBtStatusMessage('Bluetooth scan cancelled.');
      } else {
        setBtStatusMessage(
          'Browser Bluetooth picker is restricted here — pair your headset in OS settings and click Refresh Devices.',
        );
      }
    }
  };

  const speakResponse = useCallback(
    async (text: string): Promise<'elevenlabs' | 'browser' | 'text'> => {
      if (!text.trim()) return 'text';
      setSpeaking(true);

      // Prefer ElevenLabs API
      if (authStatus?.elevenLabsConfigured) {
        try {
          const resp = await fetch('/api/elevenlabs/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text,
              voiceId: selectedVoiceId || undefined,
            }),
          });
          if (!resp.ok) {
            const errData = await resp.json().catch(() => ({}));
            throw new Error(errData?.error || 'ElevenLabs TTS failed');
          }
          const audioBlob = await resp.blob();
          const url = URL.createObjectURL(audioBlob);
          const audio = new Audio(url) as HTMLAudioElement & {
            setSinkId?: (id: string) => Promise<void>;
          };
          ttsAudioRef.current = audio;

          if (selectedOutputId && typeof audio.setSinkId === 'function') {
            await audio.setSinkId(selectedOutputId).catch(() => {});
          }

          await new Promise<void>((resolve) => {
            audio.onended = () => {
              URL.revokeObjectURL(url);
              resolve();
            };
            audio.onerror = () => {
              URL.revokeObjectURL(url);
              resolve();
            };
            audio.play().catch(() => {
              URL.revokeObjectURL(url);
              resolve();
            });
          });
          setSpeaking(false);
          return 'elevenlabs';
        } catch (err: any) {
          setError(err?.message || 'ElevenLabs audio synthesis failed.');
        }
      }

      // Explicit optional browser voice fallback
      if (useBrowserFallback && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        await new Promise<void>((resolve) => {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = selectedLanguage.code;
          utterance.onend = () => resolve();
          utterance.onerror = () => resolve();
          window.speechSynthesis.speak(utterance);
        });
        setSpeaking(false);
        return 'browser';
      }

      setSpeaking(false);
      return 'text';
    },
    [authStatus?.elevenLabsConfigured, selectedLanguage.code, selectedOutputId, selectedVoiceId, useBrowserFallback],
  );

  const processTranscript = useCallback(
    async (transcriptText: string, meta?: { sttEngine?: string; detectedLanguage?: string }) => {
      const cleaned = transcriptText.trim();
      if (!cleaned) {
        setError('No speech was detected in the recording. Check your microphone volume and try speaking clearly for 2-3 seconds, or type your request below.');
        return;
      }

      onTranscriptCaptured?.(cleaned);
      setProcessing(true);
      setError(null);
      try {
        const resp = await fetch(interpretEndpoint, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: cleaned,
            languageCode: selectedLanguage.code,
            languageName: selectedLanguage.label,
            currentTrack: currentTrack
              ? { name: currentTrack.name, artists: currentTrack.artists }
              : null,
          }),
        });
        const data = (await resp.json()) as InterpreterActionPayload & { error?: string };
        if (!resp.ok) {
          throw new Error(data.error || 'Could not interpret instruction.');
        }

        const actionFeedback = await onExecuteAction({
          ...data,
          transcript: cleaned,
          detectedLanguage: data.detectedLanguage || meta?.detectedLanguage,
          sttEngine: meta?.sttEngine,
          wordCount: data.wordCount ?? cleaned.split(/\s+/).filter(Boolean).length,
        });
        const finalResponseText = actionFeedback || data.responseText;
        const voiceEngine = await speakResponse(finalResponseText);

        onAddTurn({
          id: `${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          languageName: selectedLanguage.nativeLabel,
          transcript: cleaned,
          action: data.action,
          query: data.query,
          categoryId: data.categoryId,
          responseText: finalResponseText,
          englishTranslation: data.englishTranslation,
          voiceEngine,
        });
      } catch (err: any) {
        setError(err?.message || 'Interpreter request failed.');
      } finally {
        setProcessing(false);
        setLiveTranscript('');
      }
    },
    [currentTrack, interpretEndpoint, onAddTurn, onExecuteAction, selectedLanguage, speakResponse],
  );

  const startListening = async () => {
    setError(null);
    setLiveTranscript('');
    speechTranscriptRef.current = '';
    chunksRef.current = [];

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone access is not available in this browser.');
      return;
    }

    try {
      let stream: MediaStream;
      if (selectedInputId && selectedInputId !== 'default') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: { exact: selectedInputId } },
          });
        } catch (deviceErr: any) {
          if (
            deviceErr?.name === 'NotFoundError' ||
            deviceErr?.name === 'OverconstrainedError' ||
            deviceErr?.name === 'DevicesNotFoundError'
          ) {
            // Selected mic/Bluetooth device disconnected or changed ID — fall back to system default mic automatically.
            setSelectedInputId('');
            setBtDeviceName(null);
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          } else {
            throw deviceErr;
          }
        }
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      streamRef.current = stream;

      // Refresh labels once mic permission is granted
      enumerateAudioDevices();

      // Live audio level meter
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const buffer = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteTimeDomainData(buffer);
          let sum = 0;
          for (let i = 0; i < buffer.length; i += 1) {
            const v = (buffer[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buffer.length);
          setLevel(Math.min(1, rms * 4.5));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }

      // Parallel browser speech recognition for instant live preview & fallback STT
      const SpeechRec =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRec) {
        const rec = new SpeechRec();
        if (selectedLanguage.code !== 'auto') {
          rec.lang = selectedLanguage.code;
        }
        rec.interimResults = true;
        rec.continuous = true;
        rec.onresult = (event: any) => {
          let combined = '';
          for (let i = 0; i < event.results.length; i += 1) {
            combined += event.results[i][0].transcript;
          }
          speechTranscriptRef.current = combined;
          setLiveTranscript(combined);
          if (combined.trim()) {
            onTranscriptCaptured?.(combined.trim());
          }
        };
        rec.onerror = () => {
          // ElevenLabs Scribe / Cloudflare Whisper handles recording even if browser SpeechRecognition errors
        };
        try {
          rec.start();
          recognitionRef.current = rec;
        } catch {
          // Safe to ignore
        }
      }

      // Pick best supported audio recording MIME type across browsers
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t))
          : undefined;
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' });

        // Give browser SpeechRecognition a brief moment to emit its final result before stopping it.
        const activeRec = recognitionRef.current;
        if (activeRec) {
          recognitionRef.current = null;
          try {
            activeRec.stop();
          } catch {
            // Ignore already stopped
          }
          await new Promise((resolve) => window.setTimeout(resolve, 350));
        }

        stopMeterAndStream();
        setListening(false);

        let sttErrorDetail = '';
        // Always attempt server STT (ElevenLabs Scribe primary + Cloudflare Workers AI Whisper fallback)
        if (blob.size > 150) {
          setProcessing(true);
          try {
            const audioBase64 = await blobToBase64(blob);
            const sttResp = await fetch(sttEndpoint, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64,
                mimeType: blob.type || 'audio/webm',
                languageCode: selectedLanguage.code,
              }),
            });
            const sttData = (await sttResp.json().catch(() => ({}))) as {
              text?: string;
              detectedLanguage?: string;
              engine?: string;
              error?: string;
              code?: string;
            };
            if (sttResp.ok && sttData.text?.trim()) {
              await processTranscript(sttData.text.trim(), {
                sttEngine: sttData.engine,
                detectedLanguage: sttData.detectedLanguage,
              });
              return;
            }
            if (sttData.error && sttData.code !== 'VOICE_STT_NOT_CONFIGURED') {
              sttErrorDetail = sttData.error;
            }
          } catch {
            sttErrorDetail = 'Could not reach the voice transcription service.';
          }
          setProcessing(false);
        }

        if (speechTranscriptRef.current.trim()) {
          await processTranscript(speechTranscriptRef.current, { sttEngine: 'browser_speech' });
          return;
        }

        if (sttErrorDetail) {
          setError(sttErrorDetail);
          return;
        }

        await processTranscript('', { sttEngine: 'browser_speech' });
      };

      recorder.start(200);
      setListening(true);
    } catch (err: any) {
      stopMeterAndStream();
      setListening(false);
      setSelectedInputId('');
      setBtDeviceName(null);
      const isNotFound =
        err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError';
      setError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access to listen over Bluetooth.'
          : isNotFound
            ? 'No active microphone was detected. Connect a microphone or Bluetooth headset and click Refresh Devices, or type your request below.'
            : err?.message || 'Unable to open selected audio input.',
      );
    }
  };

  const stopListening = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.requestData();
      } catch {
        // Ignore if unsupported
      }
      rec.stop();
    } else {
      stopMeterAndStream();
      setListening(false);
    }
  };

  const handleTypedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedCommand.trim() || processing) return;
    const text = typedCommand;
    setTypedCommand('');
    await processTranscript(text);
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      {!hideHeader && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight leading-[1.08] text-[#f3f2ee] sm:text-5xl">
              {title || 'Play your favorite You tube videos using Voice Search !!!'}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#9b9a94]">
              {description ||
                'Use local language interpreter to play your favorite You tube videos.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleScanBluetooth}
              className="inline-flex items-center gap-2 rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#15171c] px-4 py-2 text-xs font-medium text-[#f3f2ee] hover:border-[#e2a45e]/60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bluetooth className="h-3.5 w-3.5 text-[#e2a45e]" />
              Pair Bluetooth
            </button>
            <button
              type="button"
              onClick={enumerateAudioDevices}
              aria-label="Refresh audio devices"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#15171c] text-[#9b9a94] hover:text-[#f3f2ee] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {hideHeader && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleScanBluetooth}
            className="inline-flex items-center gap-2 rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#15171c] px-4 py-2 text-xs font-medium text-[#f3f2ee] hover:border-[#e2a45e]/60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Bluetooth className="h-3.5 w-3.5 text-[#e2a45e]" />
            Pair Bluetooth
          </button>
          <button
            type="button"
            onClick={enumerateAudioDevices}
            aria-label="Refresh audio devices"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[rgba(243,242,238,0.14)] bg-[#15171c] text-[#9b9a94] hover:text-[#f3f2ee] transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {(!authStatus?.elevenLabsConfigured || !authStatus?.cloudflareAIConfigured) && (
        <SetupNotice
          title="Enable enhanced voice features for full voice translation"
          message={
            setupNoticeMessage ||
            'Enhanced multilingual speech capture, voice replies, and local-language query translation are available when voice services are configured. Browser speech capture and direct YouTube search work right away.'
          }
          missingSecrets={[]}
        />
      )}

      {btStatusMessage && (
        <div className="rounded-lg border border-[rgba(243,242,238,0.1)] bg-[#15171c] px-4 py-3 text-xs text-[#c5c2ba]">
          {btStatusMessage}
        </div>
      )}

      {/* Main 2-column interpreter workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.15fr_0.85fr] items-start">
        {/* Left: Live voice trigger & instruction input */}
        <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-6 sm:p-8 space-y-7">
          {/* Active listening centerpiece */}
          <div className="flex flex-col items-center text-center py-4">
            <button
              type="button"
              onClick={listening ? stopListening : startListening}
              disabled={processing}
              className={`relative flex h-24 w-24 items-center justify-center rounded-full border transition-all cursor-pointer disabled:opacity-60 ${
                listening
                  ? 'border-[#e2a45e] bg-[#e2a45e]/20 text-[#e2a45e]'
                  : 'border-[rgba(243,242,238,0.16)] bg-[#1c1f26] text-[#f3f2ee] hover:border-[#e2a45e] hover:text-[#e2a45e]'
              }`}
              aria-label={listening ? 'Stop listening' : 'Start listening'}
            >
              {listening && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full border border-[#e2a45e]/60 animate-ping"
                />
              )}
              {processing ? (
                <Loader2 className="h-8 w-8 animate-spin text-[#e2a45e]" />
              ) : listening ? (
                <Square className="h-7 w-7 fill-current" />
              ) : (
                <Mic className="h-8 w-8" />
              )}
            </button>

            <p className="mt-5 font-display text-lg font-medium text-[#f3f2ee]">
              {processing
                ? 'Interpreting your instruction…'
                : speaking
                  ? 'Speaking response over audio…'
                  : listening
                    ? `Listening in ${selectedLanguage.nativeLabel}`
                    : `Tap to speak in ${selectedLanguage.nativeLabel}`}
            </p>
            <p className="mt-1 text-xs text-[#9b9a94]">
              {listening
                ? 'Click the square button when you finish speaking.'
                : btDeviceName
                  ? `Routed for ${btDeviceName}`
                  : 'Uses your selected Bluetooth or system microphone'}
            </p>

            {/* Live audio level bars */}
            <div className="mt-5 flex h-7 items-end justify-center gap-1.5" aria-hidden="true">
              {Array.from({ length: 12 }).map((_, i) => {
                const factor = Math.sin(((i + 1) / 13) * Math.PI);
                const barHeight = listening ? Math.max(4, Math.round((level * factor * 28) + 4)) : 4;
                return (
                  <span
                    key={i}
                    className={`w-1 rounded-full transition-all duration-100 ${
                      listening ? 'bg-[#e2a45e]' : 'bg-[rgba(243,242,238,0.16)]'
                    }`}
                    style={{ height: `${barHeight}px` }}
                  />
                );
              })}
            </div>

            {liveTranscript && (
              <p className="mt-4 max-w-md text-sm text-[#f3f2ee] italic">“{liveTranscript}”</p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-400/30 bg-red-950/30 px-4 py-3 text-xs text-red-200 flex items-center gap-2"
            >
              <MicOff className="h-4 w-4 shrink-0" />
              <span>{error.replace(/ElevenLabs|Cloudflare(?: Workers)? AI|Cloudflare Whisper/gi, 'voice service').replace(/ELEVENLABS_[A-Z_]+|CLOUDFLARE_[A-Z_]+/g, 'required voice configuration')}</span>
            </div>
          )}

          {/* Typed instruction fallback */}
          <form onSubmit={handleTypedSubmit} className="space-y-2.5 border-t border-[rgba(243,242,238,0.08)] pt-6">
            <label htmlFor={inputId} className="block text-xs font-medium text-[#9b9a94]">
              {inputLabel || `Or type an instruction in ${selectedLanguage.label}`}
            </label>
            <div className="flex items-center gap-2">
              <input
                id={inputId}
                type="text"
                value={typedCommand}
                onChange={(e) => setTypedCommand(e.target.value)}
                placeholder={textPlaceholder || selectedLanguage.samplePrompt}
                className="min-w-0 flex-1 rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] px-4 py-2.5 text-sm text-[#f3f2ee] placeholder:text-[#6f6e69] focus:border-[#e2a45e] focus:outline-none"
              />
              <button
                type="submit"
                disabled={processing || !typedCommand.trim()}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#e2a45e] px-4 text-xs font-semibold text-[#0e0f12] hover:bg-[#ebb474] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </div>
            {!textPlaceholder && (
              <button
                type="button"
                onClick={() => processTranscript(selectedLanguage.samplePrompt)}
                disabled={processing}
                className="text-xs text-[#9b9a94] hover:text-[#e2a45e] transition-colors cursor-pointer"
              >
                Try sample: “{selectedLanguage.samplePrompt}”
              </button>
            )}
          </form>
        </div>

        {/* Right: Language, ElevenLabs Voice & Bluetooth Audio Routing */}
        <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] p-6 space-y-6">
          <h2 className="font-display text-lg font-medium text-[#f3f2ee]">
            Audio &amp; Language Settings
          </h2>

          {/* Local Language */}
          <div className="space-y-2">
            <label htmlFor="local-language-select-youtube" className="block text-xs font-medium text-[#9b9a94]">
              Local Language
            </label>
            <select
              id="local-language-select-youtube"
              value={selectedLanguage.code}
              onChange={(e) => {
                const next = languageOptions.find((l) => l.code === e.target.value);
                if (next) onLanguageChange(next);
              }}
              className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] px-3.5 py-2.5 text-sm text-[#f3f2ee] focus:border-[#e2a45e] focus:outline-none"
            >
              {languageOptions.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeLabel} · {lang.label}
                </option>
              ))}
            </select>
          </div>

          {/* ElevenLabs Voice */}
          <div className="space-y-2">
            <label htmlFor="elevenlabs-voice-select-youtube" className="block text-xs font-medium text-[#9b9a94]">
              Interpreter Voice
            </label>
            <select
              id="elevenlabs-voice-select-youtube"
              value={selectedVoiceId}
              onChange={(e) => setSelectedVoiceId(e.target.value)}
              disabled={voices.length === 0}
              className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] px-3.5 py-2.5 text-sm text-[#f3f2ee] disabled:opacity-60 focus:border-[#e2a45e] focus:outline-none"
            >
              {voices.length === 0 ? (
                <option value="">Default Multilingual Voice</option>
              ) : (
                voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} {v.accent ? `· ${v.accent}` : ''}
                  </option>
                ))
              )}
            </select>
            <label className="flex items-center gap-2 pt-1 text-xs text-[#9b9a94] cursor-pointer">
              <input
                type="checkbox"
                checked={useBrowserFallback}
                onChange={(e) => setUseBrowserFallback(e.target.checked)}
                className="accent-[#e2a45e]"
              />
              Use browser voice when enhanced voice is unavailable
            </label>
          </div>

          {/* Bluetooth Microphone Input */}
          <div className="space-y-2 border-t border-[rgba(243,242,238,0.08)] pt-5">
            <label htmlFor="bt-input-select-youtube" className="flex items-center gap-1.5 text-xs font-medium text-[#9b9a94]">
              <Headphones className="h-3.5 w-3.5 text-[#e2a45e]" />
              Bluetooth / Mic Input
            </label>
            <select
              id="bt-input-select-youtube"
              value={selectedInputId}
              onChange={(e) => {
                setSelectedInputId(e.target.value);
                const chosen = inputs.find((i) => i.deviceId === e.target.value);
                if (chosen) setBtDeviceName(chosen.label);
              }}
              className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] px-3.5 py-2.5 text-sm text-[#f3f2ee] focus:border-[#e2a45e] focus:outline-none"
            >
              {inputs.length === 0 ? (
                <option value="">Default microphone</option>
              ) : (
                inputs.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.likelyBluetooth ? `[Bluetooth] ${dev.label}` : dev.label}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Audio Output */}
          <div className="space-y-2">
            <label htmlFor="bt-output-select-youtube" className="flex items-center gap-1.5 text-xs font-medium text-[#9b9a94]">
              <Volume2 className="h-3.5 w-3.5 text-[#e2a45e]" />
              Audio Output Route
            </label>
            <select
              id="bt-output-select-youtube"
              value={selectedOutputId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedOutputId(nextId);
                const chosen = outputs.find((o) => o.deviceId === nextId);
                onAudioOutputChange(nextId, chosen?.label || btDeviceName);
              }}
              className="w-full rounded-lg border border-[rgba(243,242,238,0.12)] bg-[#0e0f12] px-3.5 py-2.5 text-sm text-[#f3f2ee] focus:border-[#e2a45e] focus:outline-none"
            >
              {outputs.length === 0 ? (
                <option value="">System default speakers / headset</option>
              ) : (
                outputs.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.likelyBluetooth ? `[Bluetooth] ${dev.label}` : dev.label}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {/* Conversation History */}
      {!hideHistory && (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-medium text-[#f3f2ee]">Recent Instructions</h2>
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="text-xs text-[#9b9a94] hover:text-[#f3f2ee] cursor-pointer"
            >
              Clear history
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="rounded-xl border border-[rgba(243,242,238,0.08)] bg-[#15171c] px-6 py-10 text-center text-sm text-[#9b9a94]">
            Your spoken instructions and translated replies will appear here.
          </div>
        ) : (
          <div className="divide-y divide-[rgba(243,242,238,0.06)] border-y border-[rgba(243,242,238,0.08)]">
            {history.map((turn) => (
              <div key={turn.id} className="py-4 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9b9a94]">
                  <span className="font-mono tabular-nums">{turn.timestamp}</span>
                  <span aria-hidden="true">·</span>
                  <span>{turn.languageName}</span>
                  <span aria-hidden="true">·</span>
                  <span>Action: {turn.action.replace('_', ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Voice:{' '}
                    {turn.voiceEngine === 'elevenlabs'
                      ? 'Enhanced voice'
                      : turn.voiceEngine === 'browser'
                        ? 'Browser'
                        : 'Text only'}
                  </span>
                </div>
                <p className="text-sm text-[#c5c2ba]">“{turn.transcript}”</p>
                <p className="text-sm font-medium text-[#f3f2ee]">{turn.responseText}</p>
                {turn.englishTranslation && turn.englishTranslation !== turn.responseText && (
                  <p className="text-xs text-[#9b9a94]">{turn.englishTranslation}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
