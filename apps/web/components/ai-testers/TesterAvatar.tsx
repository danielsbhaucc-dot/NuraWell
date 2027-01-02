import { cn } from '@/lib/cn';
import { tToneAvatar, type TesterTone } from './styles';

/** The agent's picture, or its first letter on the status color. Ring color follows the status too. */
export function TesterAvatar({
  name,
  url,
  tone,
  size = 'md',
  className,
}: {
  name: string;
  url: string | null;
  tone: TesterTone;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const box = size === 'sm' ? 'size-8 text-sm rounded-xl' : size === 'lg' ? 'size-16 text-2xl rounded-3xl' : 'size-12 text-xl rounded-2xl';
  const ring = tone === 'active' ? 'ring-primary-600' : tone === 'paused' ? 'ring-accent-500' : 'ring-ink-300';
  if (url) {
    return <img src={url} alt={`התמונה של ${name}`} className={cn(box, 'shrink-0 object-cover ring-2', ring, className)} />;
  }
  return (
    <span aria-hidden className={cn(box, 'grid shrink-0 place-items-center font-extrabold ring-2', ring, tToneAvatar[tone], className)}>
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
