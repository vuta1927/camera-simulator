import { useCallback, useRef, useState, type ReactElement } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

/** Clipboard write with legacy fallback for non-secure contexts (http://LAN-IP). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to execCommand
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

interface CopyUrlFieldProps {
  url: string;
  /** e.g. "Copy RTSP URL" / "Copy publish URL". */
  copyLabel: string;
  className?: string;
}

/**
 * Mono URL field on `--muted` + copy icon button (§5.2 row 3). Feedback:
 * icon→check for 1.2s, toast, and an aria-live announcement. Clicking the
 * URL selects it for manual copy as an extra fallback.
 */
export function CopyUrlField({ url, copyLabel, className }: CopyUrlFieldProps): ReactElement {
  const [copied, setCopied] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleCopy = useCallback(async () => {
    const ok = await copyText(url);
    if (ok) {
      setCopied(true);
      setAnnouncement('RTSP URL copied to clipboard');
      toast.success('RTSP URL copied', { description: url });
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1200);
    } else {
      setAnnouncement('Copy failed');
      toast.error('Copy failed', { description: 'Select the URL and copy it manually.' });
    }
  }, [url]);

  return (
    <div className={cn('flex items-center gap-1 rounded-md bg-muted px-2.5 py-1.5', className)}>
      <code
        className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
        onClick={(e) => {
          const range = document.createRange();
          range.selectNodeContents(e.currentTarget);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(range);
        }}
      >
        {url}
      </code>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={copyLabel}
        className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-status-running" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}
