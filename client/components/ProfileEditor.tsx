import { useState } from 'react';
import { Camera, UserRound, X } from 'lucide-react';
import { Button } from '@/components/Button';
import { avatarSize, displayNameLimit, type Settings } from '@shared/model';

type Details = Pick<Settings, 'displayName' | 'avatar'>;

// Redraw the center square so only the thumbnail, never the source file or its metadata, leaves the device.
async function thumbnail(file: File) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = avatarSize;
    const ctx = canvas.getContext('2d')!;
    const side = Math.min(image.width, image.height);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-background-neutral');
    ctx.fillRect(0, 0, avatarSize, avatarSize);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, avatarSize, avatarSize);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    image.close();
  }
}

export function ProfileEditor({ displayName = '', avatar = '', disabled, save }: Details & {
  disabled: boolean;
  save: (changes: Details) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Details>({});
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const name = draft.displayName ?? displayName;
  const photo = draft.avatar ?? avatar;
  const locked = disabled || reading;
  const upload = photo ? 'Replace avatar' : 'Upload avatar';
  const changes: Details = {};
  if (name.trim() !== displayName) changes.displayName = name.trim();
  if (photo !== avatar) changes.avatar = photo;
  const dirty = changes.displayName !== undefined || changes.avatar !== undefined;

  async function choose(file: File) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP up to 10 MB.');
      return;
    }
    setReading(true);
    setError('');
    try {
      const avatar = await thumbnail(file);
      setDraft((prev) => ({ ...prev, avatar }));
    } catch {
      setError('Could not read this image. Choose another photo.');
    } finally {
      setReading(false);
    }
  }

  function reset() {
    setDraft({});
    setError('');
  }

  return (
    <form
      className="profile-editor"
      aria-label="Profile details"
      onSubmit={async (event) => {
        event.preventDefault();
        if (dirty && !locked && await save(changes)) reset();
      }}
    >
      <div className="row">
        <div className="avatar-picker">
          <label className="file-btn" title={upload}>
            {photo ? <img src={photo} width="64" height="64" alt="Avatar preview" /> : <UserRound size={30} aria-hidden />}
            <input
              type="file"
              aria-label={upload}
              accept="image/jpeg,image/png,image/webp"
              disabled={locked}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void choose(file);
              }}
            />
          </label>
          {photo ? (
            <button
              type="button"
              aria-label="Remove avatar"
              title="Remove avatar"
              disabled={locked}
              onClick={() => {
                setDraft({ ...draft, avatar: '' });
                setError('');
              }}
            >
              <X size={15} aria-hidden />
            </button>
          ) : <span><Camera size={14} aria-hidden /></span>}
        </div>
        <label className="field">
          Display name
          <input
            autoComplete="nickname"
            placeholder="Optional"
            value={name}
            maxLength={displayNameLimit}
            disabled={locked}
            onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
          />
        </label>
      </div>
      <small className="muted">Shown on your profile and shared trip links.</small>
      {error && <small className="error" role="alert">{error}</small>}
      {dirty && (
        <div className="row profile-actions">
          <Button variant="quiet" disabled={locked} onClick={reset}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={locked}>Save</Button>
        </div>
      )}
    </form>
  );
}
