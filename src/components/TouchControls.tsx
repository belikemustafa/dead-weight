import { useRef, useState } from 'react';
import type { PlayerInput, PlayerSlot } from '../../shared/protocol';

type ActionKey = keyof PlayerInput;

interface TouchControlsProps {
  mode: 'local' | 'online';
  onlineSlot?: PlayerSlot;
  onInputChange: (slot: PlayerSlot, action: ActionKey, pressed: boolean) => void;
  onEmote?: (text: string) => void;
}

interface PadButtonProps {
  slot: PlayerSlot;
  action: ActionKey;
  label: string;
  sublabel?: string;
  variant: 'crimson' | 'gold' | 'neutral';
  size?: 'normal' | 'tall';
  onChange: (slot: PlayerSlot, action: ActionKey, pressed: boolean) => void;
}

function PadButton({ slot, action, label, sublabel, variant, size = 'normal', onChange }: PadButtonProps) {
  const activePointers = useRef<Set<number>>(new Set());
  const [pressed, setPressed] = useState(false);

  const releasePointer = (pointerId: number) => {
    if (!activePointers.current.has(pointerId)) return;
    activePointers.current.delete(pointerId);
    if (activePointers.current.size === 0) {
      setPressed(false);
      onChange(slot, action, false);
    }
  };

  return (
    <button
      type="button"
      className={`touch-btn touch-btn--${variant} ${size === 'tall' ? 'touch-btn--tall' : ''} ${pressed ? 'is-pressed' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        activePointers.current.add(e.pointerId);
        if (!pressed) {
          setPressed(true);
          onChange(slot, action, true);
        }
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        releasePointer(e.pointerId);
      }}
      onPointerCancel={(e) => {
        releasePointer(e.pointerId);
      }}
      onLostPointerCapture={(e) => {
        releasePointer(e.pointerId);
      }}
      aria-label={`${slot.toUpperCase()} ${action}`}
    >
      <span className="touch-btn-glyph">{label}</span>
      {sublabel ? <span className="touch-btn-sub">{sublabel}</span> : null}
    </button>
  );
}

export function TouchControls({ mode, onlineSlot = 'p1', onInputChange, onEmote }: TouchControlsProps) {
  if (mode === 'local') {
    // Same-phone Landscape 2-Player split controls:
    // Left edge = P1 (Rear, Crimson), Right edge = P2 (Front, Gold)
    return (
      <div className="touch-layer touch-layer--local" aria-label="Two-player touch controls">
        {/* Player 1 (Left side — Rear Pallbearer) */}
        <div className="pad-cluster pad-cluster--left">
          <div className="pad-badge pad-badge--crimson">P1 · REAR</div>
          <div className="pad-row">
            <PadButton slot="p1" action="left" label="◀" variant="crimson" onChange={onInputChange} />
            <PadButton slot="p1" action="right" label="▶" variant="crimson" onChange={onInputChange} />
            <PadButton slot="p1" action="crouch" label="▼" sublabel="DUCK" variant="crimson" onChange={onInputChange} />
            <PadButton slot="p1" action="jump" label="▲" sublabel="JUMP" variant="crimson" onChange={onInputChange} />
          </div>
        </div>

        {/* Player 2 (Right side — Front Pallbearer) */}
        <div className="pad-cluster pad-cluster--right">
          <div className="pad-badge pad-badge--gold">P2 · FRONT</div>
          <div className="pad-row">
            <PadButton slot="p2" action="crouch" label="▼" sublabel="DUCK" variant="gold" onChange={onInputChange} />
            <PadButton slot="p2" action="jump" label="▲" sublabel="JUMP" variant="gold" onChange={onInputChange} />
            <PadButton slot="p2" action="left" label="◀" variant="gold" onChange={onInputChange} />
            <PadButton slot="p2" action="right" label="▶" variant="gold" onChange={onInputChange} />
          </div>
        </div>
      </div>
    );
  }

  // Online mode: ergonomic single-player handheld controls + quick co-op callouts!
  const variant = onlineSlot === 'p1' ? 'crimson' : 'gold';
  return (
    <div className="touch-layer touch-layer--online" aria-label="Online pallbearer touch controls">
      <div className="pad-cluster pad-cluster--left">
        <div className={`pad-badge pad-badge--${variant}`}>
          {onlineSlot === 'p1' ? 'YOU · P1 REAR' : 'YOU · P2 FRONT'}
        </div>
        <div className="pad-row">
          <PadButton slot={onlineSlot} action="left" label="◀" variant={variant} onChange={onInputChange} />
          <PadButton slot={onlineSlot} action="right" label="▶" variant={variant} onChange={onInputChange} />
        </div>
      </div>

      {onEmote ? (
        <div className="emote-dock" aria-label="Quick co-op callouts">
          {['JUMP!', 'DUCK!', 'WAIT!', 'GO!'].map((phrase) => (
            <button
              key={phrase}
              type="button"
              className="emote-pill"
              onClick={() => onEmote(phrase)}
            >
              {phrase}
            </button>
          ))}
        </div>
      ) : null}

      <div className="pad-cluster pad-cluster--right">
        <div className="pad-row">
          <PadButton slot={onlineSlot} action="crouch" label="▼" sublabel="DUCK" variant={variant} onChange={onInputChange} />
          <PadButton slot={onlineSlot} action="jump" label="▲" sublabel="JUMP" variant={variant} onChange={onInputChange} />
        </div>
      </div>
    </div>
  );
}
