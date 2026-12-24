import type { Photo } from '../lib/types';

export const Credit = ({ photo, text }: { photo: Photo; text?: string }) => (
  <p className="credit">Photo : <a href={photo.page} target="_blank" rel="noreferrer">{text ?? 'auteur et licence sur Wikimedia Commons'}</a></p>
);
