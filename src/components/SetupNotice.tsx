import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';

interface SetupNoticeProps {
  title: string;
  message: string;
  missingSecrets: string[];
  showCallbackUrl?: boolean;
  redirectUri?: string;
  onDismiss?: () => void;
}

export function SetupNotice({
  title,
  message,
  missingSecrets,
  showCallbackUrl = false,
  redirectUri,
  onDismiss,
}: SetupNoticeProps) {
  const [copied, setCopied] = useState(false);
  const callbackUrl =
    redirectUri ||
    (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '');

  const copyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="rounded-xl border border-[#e2a45e]/30 bg-[#171614] p-5 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <h3 className="font-display text-base font-semibold text-[#f3f2ee]">{title}</h3>
          <p className="text-[#c5c2ba] leading-relaxed">{message}</p>

          {missingSecrets.length > 0 && (
            <div className="pt-1 text-xs text-[#9b9a94]">
              Required secrets in <span className="text-[#f3f2ee]">Settings &gt; Secrets</span>:{' '}
              <span className="font-mono text-[#e2a45e]">{missingSecrets.join(', ')}</span>
            </div>
          )}

          {showCallbackUrl && callbackUrl && (
            <div className="pt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#9b9a94]">Redirect URI:</span>
              <code className="rounded bg-[#0e0f12] px-2.5 py-1 font-mono text-xs text-[#f3f2ee] border border-[rgba(243,242,238,0.1)] break-all">
                {callbackUrl}
              </code>
              <button
                type="button"
                onClick={copyCallback}
                className="inline-flex items-center gap-1.5 rounded-md border border-[rgba(243,242,238,0.14)] bg-[#1c1f26] px-2.5 py-1 text-xs text-[#f3f2ee] hover:border-[#e2a45e]/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-3 w-3 text-[#e2a45e]" /> : <Copy className="h-3 w-3" />}
                {copied ? 'Copied' : 'Copy URI'}
              </button>
            </div>
          )}
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notice"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#9b9a94] hover:text-[#f3f2ee] hover:bg-[#1c1f26] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
