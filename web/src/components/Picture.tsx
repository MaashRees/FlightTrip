import { useState } from 'react';
import type { Photo } from '../lib/types';

/** Photo de ville. Si la miniature n'existe pas à cette taille, on prend l'original. */
export function Picture({ photo, alt, large = false }: { photo: Photo | null; alt: string; large?: boolean }) {
  const sources = photo ? [large ? photo.large : photo.small, photo.original] : [];
  const [state, setState] = useState({ file: photo?.file, tries: 0 });
  const tries = state.file === photo?.file ? state.tries : 0;
  if (tries >= sources.length) return <div className="picture picture-none" role={alt ? 'img' : undefined} aria-label={alt || undefined} />;
  return (
    <img
      className="picture" src={sources[tries]} alt={alt} loading="lazy" decoding="async" crossOrigin="anonymous"
      onError={() => setState({ file: photo?.file, tries: tries + 1 })}
    />
  );
}
