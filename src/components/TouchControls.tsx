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
  size?: 'local' | 'online';
  onChange: (slot: PlayerSlot, action: ActionKey, pressed: boolean) => void;
}

function PadButton({ slot, action, label, sublabel, variant, size = 'local', onChange }: PadButtonProps) {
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
      className={`touch-btn touch-btn--${variant} touch-btn--${size} ${pressed ? 'is-pressed' : ''}`}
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
          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            try {
              navigator.vibrate(10);
            } catch {
              // ignore
            }
          }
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
    // Same-Phone Landscape 2-Player Mode:
    // Ergonomic LARGE 2x2 arcade clusters on left (P1) and right (P2)!
    return (
      <div className="touch-layer touch-layer--local" aria-label="Two-player touch controls">
        {/* Player 1 (Left — Rear Pallbearer) */}
        <div className="pad-cluster pad-cluster--left">
          <div className="pad-badge pad-badge--crimson">P1 · REAR</div>
          <div className="pad-grid-2x2">
            <PadButton slot="p1" action="jump" label="▲" sublabel="JUMP" variant="crimson" size="local" onChange={onInputChange} />
            <PadButton slot="p1" action="crouch" label="▼" sublabel="DUCK" variant="crimson" size="local" onChange={onInputChange} />
            <PadButton slot="p1" action="left" label="◀" sublabel="LEFT" variant="crimson" size="local" onChange={onInputChange} />
            <PadButton slot="p1" action="right" label="▶" sublabel="RIGHT" variant="crimson" size="local" onChange={onInputChange} />
          </div>
        </div>

        {/* Player 2 (Right — Front Pallbearer) */}
        <div className="pad-cluster pad-cluster--right">
          <div className="pad-badge pad-badge--gold">P2 · FRONT</div>
          <div className="pad-grid-2x2">
            <PadButton slot="p2" action="crouch" label="▼" sublabel="DUCK" variant="gold" size="local" onChange={onInputChange} />
            <PadButton slot="p2" action="jump" label="▲" sublabel="JUMP" variant="gold" size="local" onChange={onInputChange} />
            <PadButton slot="p2" action="left" label="◀" sublabel="LEFT" variant="gold" size="local" onChange={onInputChange} />
            <PadButton slot="p2" action="right" label="▶" sublabel="RIGHT" variant="gold" size="local" onChange={onInputChange} />
          </div>
        </div>
      </div>
    );
  }

  // Online 1-Player-Per-Phone Mode: HUGE comfortable thumb pads!
  const variant = onlineSlot === 'p1' ? 'crimson' : 'gold';
  return (
    <div className="touch-layer touch-layer--online" aria-label="Online pallbearer touch controls">
      <div className="pad-cluster pad-cluster--left">
        <div className={`pad-badge pad-badge--${variant}`}>
          {onlineSlot === 'p1' ? 'YOU · P1 REAR' : 'YOU · P2 FRONT'}
        </div>
        <div className="pad-row pad-row--online">
          <PadButton slot={onlineSlot} action="left" label="◀" sublabel="LEFT" variant={variant} size="online" onChange={onInputChange} />
          <PadButton slot={onlineSlot} action="right" label="▶" sublabel="RIGHT" variant={variant} size="online" onChange={onInputChange} />
        </div>
      </div>

      {onEmote ? (
        <div className="emote-dock" aria-label="Quick co-op callouts">
          {['JUMP!', 'DUCK!', 'WAIT!'].map((phrase) => (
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
        <div className="pad-row pad-row--online">
          <PadButton slot={onlineSlot} action="crouch" label="▼" sublabel="DUCK" variant={variant} size="online" onChange={onInputChange} />
          <PadButton slot={onlineSlot} action="jump" label="▲" sublabel="JUMP" variant={variant} size="online" onChange={onInputChange} />
        </div>
      </div>
    </div>
  );
}
