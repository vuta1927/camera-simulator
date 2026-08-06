import { useRef, useState, type DragEvent, type ReactElement } from 'react';
import { Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useUploadVideo } from '@/hooks/use-videos';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';

const ALLOWED_EXTENSIONS = ['.mp4', '.mkv', '.mov', '.avi'];
const ACCEPT = ALLOWED_EXTENSIONS.join(',');

function hasAllowedExtension(name: string): boolean {
  const lower = name.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

interface UploadDropzoneProps {
  maxUploadBytes?: number;
  className?: string;
}

/**
 * Drag/drop + file-picker upload zone with XHR progress (§ uploads wireframe).
 * Extension is pre-checked client-side; the server re-validates and probes.
 */
export function UploadDropzone({ maxUploadBytes, className }: UploadDropzoneProps): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const { file, percent, uploading, upload, cancel } = useUploadVideo();

  const startUpload = (candidate: File | undefined): void => {
    if (!candidate) return;
    if (!hasAllowedExtension(candidate.name)) {
      toast.error('Unsupported file type', { description: `Allowed: ${ALLOWED_EXTENSIONS.join(' · ')}` });
      return;
    }
    if (maxUploadBytes && candidate.size > maxUploadBytes) {
      toast.error('File too large', { description: `Maximum upload size is ${formatBytes(maxUploadBytes)}.` });
      return;
    }
    upload(candidate);
  };

  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    setDragOver(false);
    if (!uploading) startUpload(event.dataTransfer.files[0]);
  };

  if (uploading && file) {
    return (
      <div className={cn('flex items-center gap-4 rounded-lg border border-primary/30 bg-primary/5 px-4 py-4', className)}>
        <Upload className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-[13px] font-medium">{file.name}</p>
            <p className="shrink-0 font-mono text-[11px] text-primary">{percent}%</p>
          </div>
          <Progress value={percent} className="mt-2" aria-label={`Uploading ${file.name}`} />
          <p className="mt-1 font-mono text-[11px] text-muted-foreground/70">{formatBytes(file.size)}</p>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={cancel} aria-label={`Cancel upload of ${file.name}`}>
          <X className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Upload video files"
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      className={cn(
        'flex cursor-pointer items-center justify-center gap-3 rounded-lg border border-dashed px-4 py-5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        dragOver ? 'border-primary/60 bg-primary/10' : 'border-input bg-card/50 hover:border-primary/50 hover:bg-primary/5',
        className,
      )}
    >
      <Upload className="h-5 w-5 text-muted-foreground" aria-hidden />
      <p className="text-[13px]">
        <span className="font-medium text-primary">Choose files</span>{' '}
        <span className="text-muted-foreground">or drag &amp; drop here</span>
        <span className="ml-2 font-mono text-[11px] text-muted-foreground/60">
          mp4 · mkv · mov · avi{maxUploadBytes ? ` — up to ${formatBytes(maxUploadBytes)}` : ''}
        </span>
      </p>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          startUpload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
