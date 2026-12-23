import { useState } from 'react';
import { Disc3 } from 'lucide-react';

interface ArtworkImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  accentColor?: string;
  label?: string;
}

export function ArtworkImage({
  src,
  alt,
  className = '',
  accentColor = '#c98f58',
  label,
}: ArtworkImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative flex flex-col items-center justify-center overflow-hidden bg-[#191c22] ${className}`}
        style={{
          backgroundImage: `radial-gradient(circle at 28% 22%, ${accentColor}38, transparent 62%), radial-gradient(circle at 80% 80%, rgba(243,242,238,0.06), transparent 55%)`,
        }}
      >
        <Disc3 className="h-7 w-7 text-[#f3f2ee]/45" strokeWidth={1.5} />
        {label && (
          <span className="mt-2 px-3 text-center text-[11px] font-medium text-[#f3f2ee]/65 line-clamp-2">
            {label}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
