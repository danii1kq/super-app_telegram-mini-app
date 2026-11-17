import { useEffect, useState } from 'react';
import { useProfilePhoto } from './api';
import { Avatar } from '@/shared/ui';

/**
 * A private Tinder photo, loaded through the authenticated route as a blob.
 * A plain <img src> cannot work here because the bytes are behind auth.
 */
export function CardPhoto({ userId, name, version = '', height = 'h-72' }: {
  userId: string;
  name: string;
  version?: string;
  height?: string;
}) {
  const photo = useProfilePhoto(userId, version);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!photo.data) { setUrl(''); return; }
    const next = URL.createObjectURL(photo.data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo.data]);
  if (url) return <img src={url} alt={name} className={`${height} w-full object-cover`} />;
  return (
    <div className={`flex ${height} w-full items-center justify-center bg-neutral-soft`}>
      <Avatar name={name} size={96} />
    </div>
  );
}
