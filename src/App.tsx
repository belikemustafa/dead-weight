import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  decodeInput,
  encodeInput,
  parseValidRoomCode,
  type GameSnapshot,
  type PlayerInput,
  type PlayerSlot,
  type RoomLobbyState
} from '../shared/protocol';
import { QrCode } from './components/QrCode';
import { TouchControls } from './components/TouchControls';
import { DeadWeightEngine, lerpSnapshot } from './game/engine';
import { renderGame, type ActiveEmote } from './game/renderer';
import { soundEngine } from './game/sound';
import { STAGES } from './game/stages';
import { createRoom, RoomClient } from './net/roomClient';

type ScreenMode = 'home' | 'lobby' | 'playing';
type PlayMode = 'local' | 'online';

function emptyInput(): PlayerInput {
  return { left: false, right: false, jump: false, crouch: false };
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const tenths = Math.floor((sec % 1) * 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
}

function calcStars(drops: number, catches: number): number {
  if (drops === 0) return 3;
  if (drops <= 2 || catches >= 2) return 2;
  return 1;
}

export function App() {
  const [screen, setScreen] = useState<ScreenMode>('home');
  const [playMode, setPlayMode] = useState<PlayMode>('local');
  const [stageIndex, setStageIndex] = useState(0);
  const [muted, setMuted] = useState(false);

  // Portrait orientation check for Same-Phone Landscape 2P mode
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const [dismissPortraitWarn, setDismissPortraitWarn] = useState(false);

  // Online room state
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [playerName, setPlayerName] = useState(() => {
    try {
      return localStorage.getItem('dead_weight_name') || '';
    } catch {
      return '';
    }
  });
  const [roomCode, setRoomCode] = useState('');
  const [lobby, setLobby] = useState<RoomLobbyState | null>(null);
  const [mySlot, setMySlot] = useState<PlayerSlot>('p1');
  const [isHost, setIsHost] = useState(true);
  const [connStatus, setConnStatus] = useState<'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'>('idle');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);

  // Live HUD state (throttled updates so React never slows down 60fps canvas)
  const [hud, setHud] = useState({
    progress: 0,
    tiltDeg: 0,
    stress: 0,
    elapsed: 0,
    drops: 0,
    catches: 0,
    status: 'playing' as 'playing' | 'dropped' | 'finished',
    dropReason: '',
    corpseAirborne: false
  });
  const [banner, setBanner] = useState<{ id: number; text: string; tone: 'gold' | 'red' | 'mist' } | null>(null);

  // Mutable refs for 60fps game loop
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasSizeRef = useRef({ width: 920, height: 520 });
  const prefersReducedMotionRef = useRef(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const myPlayerIdRef = useRef<string | null>(null);
  const engineRef = useRef<DeadWeightEngine>(new DeadWeightEngine(0));
  const roomClientRef = useRef<RoomClient | null>(null);

  // Inputs (split keyboard & touch so releasing one doesn't cancel the other)
  const kbP1 = useRef<PlayerInput>(emptyInput());
  const kbP2 = useRef<PlayerInput>(emptyInput());
  const touchP1 = useRef<PlayerInput>(emptyInput());
  const touchP2 = useRef<PlayerInput>(emptyInput());
  const remoteInputRef = useRef<PlayerInput>(emptyInput());
  const peerInputDirtyRef = useRef(false);
  const lastSentMaskRef = useRef(-1);
  const lastInputHeartbeatRef = useRef(0);
  const guestPredRef = useRef({ crouch: 0, jumpBoost: 0, jumpPrev: false });

  // Network snapshot interpolation refs (for online guest)
  const prevSnapRef = useRef<GameSnapshot | null>(null);
  const currSnapRef = useRef<GameSnapshot | null>(null);
  const snapReceivedAtRef = useRef(0);
  const lastSentStateAtRef = useRef(0);

  // Sound & callout deduplication
  const lastSoundIdRef = useRef(0);
  const lastCalloutIdRef = useRef(0);
  const emotesRef = useRef<ActiveEmote[]>([]);

  // Mirror React state for RAF loop
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const playModeRef = useRef(playMode);
  playModeRef.current = playMode;
  const isHostRef = useRef(isHost);
  isHostRef.current = isHost;
  const mySlotRef = useRef(mySlot);
  mySlotRef.current = mySlot;

  const inviteUrl = useMemo(() => {
    if (!roomCode || typeof window === 'undefined') return '';
    return `${window.location.origin}/?room=${roomCode}`;
  }, [roomCode]);

  const currentStage = STAGES[stageIndex] || STAGES[0];

  // Track viewport orientation, canvas dimensions (ResizeObserver -> zero RAF layout reads!), and reduced-motion preference
  useEffect(() => {
    const onResize = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const onMotionChange = (ev: MediaQueryListEvent) => {
      prefersReducedMotionRef.current = ev.matches;
    };
    if (mql) {
      prefersReducedMotionRef.current = mql.matches;
      mql.addEventListener('change', onMotionChange);
    }

    const canvas = canvasRef.current;
    let ro: ResizeObserver | null = null;
    if (canvas) {
      const syncSize = () => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          canvasSizeRef.current = { width: rect.width, height: rect.height };
        }
      };
      syncSize();
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver((entries) => {
          const box = entries[0]?.contentRect;
          if (box && box.width > 0 && box.height > 0) {
            canvasSizeRef.current = { width: box.width, height: box.height };
          }
        });
        ro.observe(canvas);
      }
    }

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      mql?.removeEventListener('change', onMotionChange);
      ro?.disconnect();
    };
  }, []);

  // Save player name
  useEffect(() => {
    try {
      if (playerName) localStorage.setItem('dead_weight_name', playerName);
    } catch {
      // ignore
    }
  }, [playerName]);

  const requestLandscapeLock = useCallback(() => {
    const docEl = document.documentElement;
    if (docEl.requestFullscreen && window.innerWidth < 1024) {
      docEl.requestFullscreen().catch(() => {});
    }
    const orient = window.screen?.orientation as unknown as { lock?: (mode: string) => Promise<void> } | undefined;
    if (orient?.lock) {
      orient.lock('landscape').catch(() => {});
    }
  }, []);

  const connectToRoom = useCallback((code: string, customName?: string) => {
    const valid = parseValidRoomCode(code);
    if (!valid) {
      setErrorMsg('Enter a valid 4-character room code.');
      return;
    }

    roomClientRef.current?.disconnect();
    setErrorMsg('');
    setRoomCode(valid);
    setPlayMode('online');
    setScreen('lobby');

    const chosenName = (customName ?? playerName).trim() || 'Pallbearer';
    const client = new RoomClient(valid, chosenName, {
      onWelcome: ({ playerId, slot, isHost: hostFlag, lobby: initialLobby }) => {
        myPlayerIdRef.current = playerId;
        setMySlot(slot);
        setIsHost(hostFlag);
        setLobby(initialLobby);
        setStageIndex(initialLobby.stageIndex);
        if (initialLobby.phase === 'playing') {
          engineRef.current.resetStage(initialLobby.stageIndex);
          setScreen('playing');
        }
      },
      onLobby: (updated) => {
        setLobby(updated);
        setStageIndex(updated.stageIndex);
        const exactMe = myPlayerIdRef.current
          ? updated.players.find((p) => p.playerId === myPlayerIdRef.current)
          : undefined;
        if (exactMe) {
          setMySlot(exactMe.slot);
          setIsHost(exactMe.isHost);
        }
      },
      onGameStarted: (idx) => {
        setStageIndex(idx);
        engineRef.current.resetStage(idx);
        prevSnapRef.current = null;
        currSnapRef.current = null;
        lastSoundIdRef.current = 0;
        lastCalloutIdRef.current = 0;
        setScreen('playing');
        soundEngine.unlock();
      },
      onReturnedLobby: () => {
        setScreen('lobby');
      },
      onRestartedStage: () => {
        engineRef.current.resetStage(engineRef.current.stage.index);
        prevSnapRef.current = null;
        currSnapRef.current = null;
      },
      onPeerInput: (_slot, mask) => {
        remoteInputRef.current = decodeInput(mask);
        peerInputDirtyRef.current = true;
      },
      onState: (snapshot) => {
        prevSnapRef.current = currSnapRef.current || snapshot;
        currSnapRef.current = snapshot;
        snapReceivedAtRef.current = performance.now();
        if (snapshot.stageIndex !== stageIndex) {
          setStageIndex(snapshot.stageIndex);
        }
      },
      onEmote: (slot, text) => {
        emotesRef.current = [
          ...emotesRef.current.filter((e) => e.slot !== slot),
          { slot, text, expiresAt: Date.now() + 2300 }
        ];
        soundEngine.play('emote');
      },
      onLatency: (ms) => setLatencyMs(ms),
      onError: (msg) => setErrorMsg(msg),
      onConnectionChange: (st) => setConnStatus(st)
    });

    roomClientRef.current = client;
    client.connect();

    // Update browser URL cleanly so refreshing stays in the same room
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('room', valid);
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // ignore
    }
  }, [playerName, stageIndex]);

  // Auto-join if URL has ?room=XXXX
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramRoom = parseValidRoomCode(params.get('room'));
    if (paramRoom) {
      connectToRoom(paramRoom);
    }
    return () => {
      roomClientRef.current?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateOnlineRoom = async () => {
    setCreatingRoom(true);
    setErrorMsg('');
    soundEngine.unlock();
    try {
      const code = await createRoom();
      connectToRoom(code);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleStartLocal = (idx = stageIndex) => {
    soundEngine.unlock();
    roomClientRef.current?.disconnect();
    roomClientRef.current = null;
    setPlayMode('local');
    setStageIndex(idx);
    setDismissPortraitWarn(false);
    engineRef.current.resetStage(idx);
    lastSoundIdRef.current = 0;
    lastCalloutIdRef.current = 0;
    setScreen('playing');
    requestLandscapeLock();
  };

  const handleLeaveToHome = () => {
    roomClientRef.current?.disconnect();
    roomClientRef.current = null;
    setLobby(null);
    setRoomCode('');
    setConnStatus('idle');
    setErrorMsg('');
    setScreen('home');
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('room');
      window.history.replaceState({}, '', cleanUrl.toString());
    } catch {
      // ignore
    }
  };

  const handleTouchInput = useCallback((slot: PlayerSlot, action: keyof PlayerInput, pressed: boolean) => {
    soundEngine.unlock();
    if (slot === 'p1') {
      touchP1.current[action] = pressed;
    } else {
      touchP2.current[action] = pressed;
    }
    if (playModeRef.current === 'online' && !isHostRef.current && screenRef.current === 'playing') {
      const kb = mySlotRef.current === 'p1' ? kbP1.current : kbP2.current;
      const tc = mySlotRef.current === 'p1' ? touchP1.current : touchP2.current;
      const mask = encodeInput({
        left: kb.left || tc.left,
        right: kb.right || tc.right,
        jump: kb.jump || tc.jump,
        crouch: kb.crouch || tc.crouch
      });
      if (mask !== lastSentMaskRef.current) {
        lastSentMaskRef.current = mask;
        lastInputHeartbeatRef.current = performance.now();
        roomClientRef.current?.sendInputMask(mask);
      }
    }
  }, []);

  const handleSendEmote = useCallback((text: string) => {
    soundEngine.unlock();
    roomClientRef.current?.send({ type: 'emote', text });
  }, []);

  // Keyboard controls
  useEffect(() => {
    const mapKey = (e: KeyboardEvent, down: boolean) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      const code = e.code;
      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        if (screenRef.current === 'playing') {
          e.preventDefault();
        }
      }

      if (down && code === 'KeyR' && screenRef.current === 'playing') {
        if (playModeRef.current === 'local') {
          engineRef.current.respawnAtCheckpoint(false);
        } else if (isHostRef.current) {
          engineRef.current.respawnAtCheckpoint(false);
        }
        return;
      }

      if (playModeRef.current === 'online') {
        // In online mode, BOTH WASD and Arrow keys control YOUR pallbearer!
        const target = mySlotRef.current === 'p1' ? kbP1.current : kbP2.current;
        if (code === 'KeyA' || code === 'ArrowLeft') target.left = down;
        if (code === 'KeyD' || code === 'ArrowRight') target.right = down;
        if (code === 'KeyW' || code === 'ArrowUp' || code === 'Space') target.jump = down;
        if (code === 'KeyS' || code === 'ArrowDown') target.crouch = down;
      } else {
        // Local 2P keyboard: P1 = WASD, P2 = Arrows
        if (code === 'KeyA') kbP1.current.left = down;
        if (code === 'KeyD') kbP1.current.right = down;
        if (code === 'KeyW') kbP1.current.jump = down;
        if (code === 'KeyS') kbP1.current.crouch = down;

        if (code === 'ArrowLeft') kbP2.current.left = down;
        if (code === 'ArrowRight') kbP2.current.right = down;
        if (code === 'ArrowUp') kbP2.current.jump = down;
        if (code === 'ArrowDown') kbP2.current.crouch = down;
      }
    };

    const onDown = (e: KeyboardEvent) => mapKey(e, true);
    const onUp = (e: KeyboardEvent) => mapKey(e, false);
    const onBlur = () => {
      kbP1.current = emptyInput();
      kbP2.current = emptyInput();
      touchP1.current = emptyInput();
      touchP2.current = emptyInput();
    };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Main 60Hz Simulation + Render Loop (also renders animated gothic attract mode on Home/Lobby!)
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let hudAccum = 0;

    const combine = (a: PlayerInput, b: PlayerInput): PlayerInput => ({
      left: a.left || b.left,
      right: a.right || b.right,
      jump: a.jump || b.jump,
      crouch: a.crouch || b.crouch
    });

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const engine = engineRef.current;
      let snapToRender: GameSnapshot;

      if (screenRef.current !== 'playing') {
        // Live Victorian attract-mode march behind the title/lobby (paused under prefers-reduced-motion)
        if (engine.stage.index !== stageIndex) {
          engine.resetStage(stageIndex);
        }
        if (!prefersReducedMotionRef.current) {
          const walkDemo: PlayerInput = {
            left: false,
            right: true,
            jump: Math.sin(engine.t * 1.1) > 0.96,
            crouch: false
          };
          engine.step(dt * 0.75, walkDemo, walkDemo);
          if (engine.coffin.x > engine.stage.finishX - 350 || engine.status !== 'playing') {
            engine.resetStage(stageIndex);
          }
        }
        snapToRender = engine.toSnapshot();
      } else if (playModeRef.current === 'local') {
        const in1 = combine(kbP1.current, touchP1.current);
        const in2 = combine(kbP2.current, touchP2.current);
        engine.step(dt, in1, in2);
        snapToRender = engine.toSnapshot();
      } else if (isHostRef.current) {
        // Online Host: runs authoritative physics with local input + peer input
        const localRaw =
          mySlotRef.current === 'p1'
            ? combine(kbP1.current, touchP1.current)
            : combine(kbP2.current, touchP2.current);
        const in1 = mySlotRef.current === 'p1' ? localRaw : remoteInputRef.current;
        const in2 = mySlotRef.current === 'p2' ? localRaw : remoteInputRef.current;
        engine.step(dt, in1, in2);
        snapToRender = engine.toSnapshot();

        // Stream compact ~180B snapshots at 25Hz, or IMMEDIATELY on peer input!
        const sinceLast = now - lastSentStateAtRef.current;
        if (sinceLast >= 40 || (peerInputDirtyRef.current && sinceLast >= 16)) {
          lastSentStateAtRef.current = now;
          peerInputDirtyRef.current = false;
          roomClientRef.current?.sendSnapshot(snapToRender);
        }
      } else {
        // Online Guest: send tiny 4-byte input bitmask immediately on change + heartbeat
        const localRaw =
          mySlotRef.current === 'p1'
            ? combine(kbP1.current, touchP1.current)
            : combine(kbP2.current, touchP2.current);
        const mask = encodeInput(localRaw);
        if (mask !== lastSentMaskRef.current || now - lastInputHeartbeatRef.current > 160) {
          lastSentMaskRef.current = mask;
          lastInputHeartbeatRef.current = now;
          roomClientRef.current?.sendInputMask(mask);
        }

        // Responsive local visual prediction for guest's own crouch/jump
        const gp = guestPredRef.current;
        const targetCrouch = localRaw.crouch ? 1 : 0;
        gp.crouch += (targetCrouch - gp.crouch) * Math.min(1, dt * 16);
        if (localRaw.jump && !gp.jumpPrev) {
          gp.jumpBoost = 12;
        }
        gp.jumpPrev = localRaw.jump;
        gp.jumpBoost *= Math.max(0, 1 - dt * 10);

        if (prevSnapRef.current && currSnapRef.current) {
          const alpha = Math.min(1.12, (now - snapReceivedAtRef.current) / 42);
          const interp = lerpSnapshot(prevSnapRef.current, currSnapRef.current, alpha);
          const mine = mySlotRef.current === 'p1' ? interp.p1 : interp.p2;
          // Blend instant local crouch/jump cue so controls feel snappy even on 80-120ms mobile networks
          const blended = {
            ...mine,
            crouch: mine.crouch + (gp.crouch - mine.crouch) * 0.55,
            y: mine.grounded ? mine.y - gp.jumpBoost : mine.y
          };
          snapToRender =
            mySlotRef.current === 'p1'
              ? { ...interp, p1: blended }
              : { ...interp, p2: blended };
        } else {
          snapToRender = engine.toSnapshot();
        }
      }

      // Trigger sound cues & floating banners only when actively playing
      if (screenRef.current === 'playing') {
        if (snapToRender.soundCue && snapToRender.soundCue.id !== lastSoundIdRef.current) {
          lastSoundIdRef.current = snapToRender.soundCue.id;
          soundEngine.play(snapToRender.soundCue.kind);
        }
        if (snapToRender.callout && snapToRender.callout.id !== lastCalloutIdRef.current) {
          lastCalloutIdRef.current = snapToRender.callout.id;
          setBanner(snapToRender.callout);
        }
      }

      // Render canvas at crisp devicePixelRatio (zero DOM layout reads per frame!)
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const { width: cssW, height: cssH } = canvasSizeRef.current;
        const targetW = Math.max(1, Math.floor(cssW * dpr));
        const targetH = Math.max(1, Math.floor(cssH * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderGame(ctx, cssW, cssH, snapToRender, {
            highlightSlot: screenRef.current === 'playing' && playModeRef.current === 'online' ? mySlotRef.current : null,
            emotes: emotesRef.current,
            nowMs: Date.now()
          });
        }
      }

      // Update React HUD at ~15Hz
      hudAccum += dt;
      if (screenRef.current === 'playing' && hudAccum >= 0.065) {
        hudAccum = 0;
        const stg = STAGES[snapToRender.stageIndex] || STAGES[0];
        const progress = Math.max(
          0,
          Math.min(1, (snapToRender.coffin.x - stg.startX) / Math.max(1, stg.finishX - stg.startX))
        );
        setHud({
          progress,
          tiltDeg: Math.round((snapToRender.coffin.angle * 180) / Math.PI),
          stress: snapToRender.coffin.stress,
          elapsed: snapToRender.elapsed,
          drops: snapToRender.drops,
          catches: snapToRender.catches,
          status: snapToRender.status,
          dropReason: snapToRender.dropReason,
          corpseAirborne: !snapToRender.corpse.inCoffin
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [stageIndex]);

  // Clear banner smoothly after 2.2s
  useEffect(() => {
    if (!banner) return;
    const timer = window.setTimeout(() => setBanner(null), 2200);
    return () => window.clearTimeout(timer);
  }, [banner]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Fallback
    }
  };

  const handleShareInvite = async () => {
    if (!inviteUrl || !navigator.share) {
      handleCopyInvite();
      return;
    }
    try {
      await navigator.share({
        title: 'Dead Weight — Carry the Coffin With Me!',
        text: `Grab your end of the coffin! Join room ${roomCode} in Dead Weight:`,
        url: inviteUrl
      });
    } catch {
      // User canceled
    }
  };

  const handleNextAct = () => {
    const nextIdx = (stageIndex + 1) % STAGES.length;
    if (playMode === 'local') {
      handleStartLocal(nextIdx);
    } else if (isHost) {
      roomClientRef.current?.send({ type: 'start_game', stageIndex: nextIdx });
    }
  };

  const handleReplayAct = () => {
    if (playMode === 'local') {
      engineRef.current.resetStage(stageIndex);
      setHud((h) => ({ ...h, status: 'playing', drops: 0, catches: 0, elapsed: 0 }));
    } else if (isHost) {
      roomClientRef.current?.send({ type: 'restart_stage' });
      engineRef.current.resetStage(stageIndex);
    }
  };

  const onlinePlayersConnected = lobby?.players.filter((p) => p.connected).length ?? 0;

  return (
    <div className="app-shell">
      {/* Full-Bleed Victorian Gothic Canvas */}
      <canvas ref={canvasRef} className="game-canvas" />

      {/* =================================================================
          HOME SCREEN
         ================================================================= */}
      {screen === 'home' ? (
        <div className="overlay-backdrop">
          <main className="gothic-card home-card">
            <div className="crest-kicker">VICTORIAN CO-OP PHYSICS · 2 PLAYERS</div>
            <h1 className="title-serif">DEAD WEIGHT</h1>
            <p className="subtitle-prose">
              Carry Lord Pendelton&rsquo;s casket across cobblestone steps, snowy ski slopes, stormy
              seas, and flooded crypts. Keep the coffin level—or catch him before he hits the dirt.
            </p>

            {/* Stage Selector Strip */}
            <div className="stage-strip" role="radiogroup" aria-label="Choose an Act">
              {STAGES.map((stg) => (
                <button
                  key={stg.id}
                  type="button"
                  className={`stage-chip ${stageIndex === stg.index ? 'is-active' : ''}`}
                  onClick={() => setStageIndex(stg.index)}
                >
                  <span className="stage-chip-num">ACT {stg.index + 1}</span>
                  <span className="stage-chip-name">{stg.name}</span>
                  <span className="stage-chip-tag">
                    {stg.biome === 'village'
                      ? 'Cobblestones'
                      : stg.biome === 'snow'
                      ? 'Ski Slope'
                      : stg.biome === 'sea'
                      ? 'Steamboat'
                      : 'Flooded Crypt'}
                  </span>
                </button>
              ))}
            </div>

            <div className="stage-tip-bar">
              <strong>{currentStage.subtitle}:</strong> {currentStage.tip}
            </div>

            {/* Primary Two Modes */}
            <div className="mode-grid">
              <button
                type="button"
                className="btn-primary btn-crimson"
                onClick={() => handleStartLocal(stageIndex)}
              >
                <span className="btn-title">Same Phone · 2P Landscape</span>
                <span className="btn-sub">Split-screen touch or WASD + Arrows on one device</span>
              </button>

              <button
                type="button"
                className="btn-primary btn-gold"
                onClick={handleCreateOnlineRoom}
                disabled={creatingRoom}
              >
                <span className="btn-title">
                  {creatingRoom ? 'Preparing Telegraph…' : 'Play With Friend · Link / QR'}
                </span>
                <span className="btn-sub">Host a live room and invite a friend on another phone</span>
              </button>
            </div>

            {/* Join Existing Room */}
            <form
              className="join-row"
              onSubmit={(e) => {
                e.preventDefault();
                connectToRoom(joinCodeInput);
              }}
            >
              <input
                type="text"
                maxLength={4}
                placeholder="ROOM CODE"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                className="code-input"
                aria-label="Enter 4-character room code"
              />
              <button type="submit" className="btn-outline">
                Join Room
              </button>
            </form>

            {errorMsg ? <div className="error-pill">{errorMsg}</div> : null}

            <div className="controls-footnote">
              <span>P1 Rear: A/D Move · W Jump · S Duck</span>
              <span>·</span>
              <span>P2 Front: ◀/▶ Move · ▲ Jump · ▼ Duck</span>
            </div>
          </main>
        </div>
      ) : null}

      {/* =================================================================
          ONLINE MULTIPLAYER LOBBY (LINK + QR CODE)
         ================================================================= */}
      {screen === 'lobby' ? (
        <div className="overlay-backdrop">
          <main className="gothic-card lobby-card">
            <div className="lobby-header">
              <div>
                <div className="crest-kicker">ONLINE PROCESSION ROOM</div>
                <h2 className="lobby-code-title">
                  CODE: <span className="gold-text">{roomCode}</span>
                </h2>
              </div>
              <button type="button" className="btn-ghost" onClick={handleLeaveToHome}>
                ← Back
              </button>
            </div>

            <div className="lobby-columns">
              {/* Left: QR Code & Invite Link */}
              <div className="qr-panel">
                <div className="qr-frame">
                  {inviteUrl ? <QrCode value={inviteUrl} size={168} /> : null}
                </div>
                <div className="qr-caption">Scan with your friend&rsquo;s phone camera</div>
                <div className="share-actions">
                  <button type="button" className="btn-outline" onClick={handleCopyInvite}>
                    {copiedLink ? '✓ Link Copied!' : 'Copy Invite Link'}
                  </button>
                  <button type="button" className="btn-outline" onClick={handleShareInvite}>
                    Share
                  </button>
                </div>
              </div>

              {/* Right: Pallbearer Roster & Stage Picker */}
              <div className="roster-panel">
                <div className="roster-label">
                  PALLBEARERS ({onlinePlayersConnected}/2 READY)
                  <span className={`conn-dot conn-dot--${connStatus}`} />
                </div>

                <div className="slot-list">
                  {(['p1', 'p2'] as PlayerSlot[]).map((slot) => {
                    const occupant = lobby?.players.find((p) => p.slot === slot);
                    const isMine = mySlot === slot;
                    return (
                      <div key={slot} className={`slot-card ${occupant?.connected ? 'is-ready' : ''}`}>
                        <span className={`slot-swatch slot-swatch--${slot}`} />
                        <div className="slot-info">
                          <div className="slot-role">
                            {slot === 'p1' ? 'Rear Pallbearer (P1)' : 'Front Pallbearer (P2)'}
                            {isMine ? ' · YOU' : ''}
                          </div>
                          <div className="slot-name">
                            {occupant
                              ? `${occupant.name}${occupant.connected ? '' : ' (Reconnecting…)'}`
                              : 'Waiting for friend to scan QR…'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {isHost ? (
                  <>
                    <div className="lobby-stage-select">
                      <label htmlFor="stage-select">ACT:</label>
                      <select
                        id="stage-select"
                        value={stageIndex}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          setStageIndex(idx);
                          roomClientRef.current?.send({ type: 'select_stage', stageIndex: idx });
                        }}
                      >
                        {STAGES.map((s) => (
                          <option key={s.id} value={s.index}>
                            Act {s.index + 1}: {s.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => roomClientRef.current?.send({ type: 'swap_roles' })}
                      >
                        ⇄ Swap P1/P2
                      </button>
                    </div>

                    <button
                      type="button"
                      className="btn-primary btn-gold"
                      onClick={() =>
                        roomClientRef.current?.send({ type: 'start_game', stageIndex })
                      }
                    >
                      <span className="btn-title">
                        {onlinePlayersConnected >= 2
                          ? 'Begin Procession!'
                          : 'Start Now (Friend Can Join Live)'}
                      </span>
                    </button>
                  </>
                ) : (
                  <div className="waiting-host-note">
                    Waiting for host to begin <strong>{currentStage.name}</strong>…
                  </div>
                )}

                <div className="name-row">
                  <input
                    type="text"
                    maxLength={16}
                    placeholder="Your nickname (optional)"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    className="name-input"
                  />
                </div>
              </div>
            </div>

            {errorMsg ? <div className="error-pill">{errorMsg}</div> : null}
          </main>
        </div>
      ) : null}

      {/* =================================================================
          ACTIVE GAMEPLAY HUD + TOUCH CONTROLS + PORTRAIT GUARD + VICTORY
         ================================================================= */}
      {screen === 'playing' ? (
        <>
          {/* Top Minimalist Gothic HUD */}
          <header className="hud-bar">
            <div className="hud-group">
              <button
                type="button"
                className="hud-btn"
                aria-label={playMode === 'online' ? 'Back to room lobby' : 'Back to main menu'}
                onClick={() => {
                  if (playMode === 'online' && isHost) {
                    roomClientRef.current?.send({ type: 'return_lobby' });
                  } else if (playMode === 'online') {
                    setScreen('lobby');
                  } else {
                    setScreen('home');
                  }
                }}
              >
                <span aria-hidden="true">✕</span>
              </button>
              <div className="hud-stage">
                <span className="hud-stage-name">{currentStage.name}</span>
                <div className="progress-track" aria-label="Procession progress">
                  <div
                    className="progress-fill"
                    style={{ transform: `scaleX(${hud.progress})` }}
                  />
                </div>
              </div>
            </div>

            {/* Spirit Level Tilt Meter */}
            <div className="hud-level-wrap" aria-label="Coffin tilt indicator">
              <span className={`level-angle ${hud.stress > 0.72 ? 'is-danger' : ''}`}>
                {hud.corpseAirborne ? 'AIRBORNE!' : `${Math.abs(hud.tiltDeg)}°`}
              </span>
              <div className="level-rail">
                <div
                  className={`level-bubble ${hud.stress > 0.72 ? 'is-danger' : ''}`}
                  style={{
                    transform: `translateX(${Math.max(-24, Math.min(24, hud.tiltDeg * 0.8))}px)`
                  }}
                />
              </div>
            </div>

            <div className="hud-group hud-stats">
              <span className="hud-stat" title="Elapsed time">
                ⏱ {formatTime(hud.elapsed)}
              </span>
              <span className="hud-stat" title="Drops">
                ☠ {hud.drops}
              </span>
              <span className="hud-stat hud-stat--gold" title="Mid-air catches">
                ✦ {hud.catches}
              </span>
              {playMode === 'online' && latencyMs !== null ? (
                <span className="hud-ping">{latencyMs}ms</span>
              ) : null}
              <button
                type="button"
                className="hud-btn"
                aria-label="Respawn at last lantern"
                onClick={() => {
                  if (playMode === 'local' || isHost) {
                    engineRef.current.respawnAtCheckpoint(false);
                  }
                }}
                title="Respawn at last lantern (R)"
              >
                <span aria-hidden="true">↺</span>
              </button>
              <button
                type="button"
                className="hud-btn"
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                onClick={handleToggleMute}
                title={muted ? 'Unmute audio' : 'Mute audio'}
              >
                <span aria-hidden="true">{muted ? '🔇' : '🔊'}</span>
              </button>
            </div>
          </header>

          {/* Floating Dramatic Callout Banner */}
          {banner ? (
            <div className={`callout-banner callout-banner--${banner.tone}`} role="status">
              {banner.text}
            </div>
          ) : null}

          {/* Multi-Touch Controls */}
          {hud.status !== 'finished' ? (
            <TouchControls
              mode={playMode}
              onlineSlot={mySlot}
              onInputChange={handleTouchInput}
              onEmote={playMode === 'online' ? handleSendEmote : undefined}
            />
          ) : null}

          {/* Landscape Rotation Prompt for Same-Phone 2P on Portrait Mobile */}
          {playMode === 'local' && isPortrait && !dismissPortraitWarn ? (
            <div className="rotate-overlay">
              <div className="gothic-card rotate-card">
                <div className="rotate-icon" aria-hidden="true">
                  📱 ↻
                </div>
                <h2 className="title-serif rotate-title">Rotate to Landscape</h2>
                <p className="subtitle-prose">
                  Turn your phone sideways so Player 1 holds the left end and Player 2 holds the
                  right end!
                </p>
                <div className="rotate-actions">
                  <button type="button" className="btn-primary btn-gold" onClick={requestLandscapeLock}>
                    Lock Landscape
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setDismissPortraitWarn(true)}
                  >
                    Play in Portrait Anyway
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Victorian Funeral Certificate — Victory Modal */}
          {hud.status === 'finished' ? (
            <div className="overlay-backdrop">
              <div className="gothic-card victory-card">
                <div className="crest-kicker">CERTIFICATE OF INTERMENT</div>
                <h2 className="title-serif">LAID TO REST</h2>
                <p className="subtitle-prose">
                  Lord Pendelton has safely arrived at <strong>{currentStage.name}</strong>!
                </p>

                <div className="stars-row" aria-label={`Rating ${calcStars(hud.drops, hud.catches)} of 3`}>
                  {[1, 2, 3].map((n) => (
                    <span
                      key={n}
                      className={`star-emblem ${n <= calcStars(hud.drops, hud.catches) ? 'is-earned' : ''}`}
                    >
                      ★
                    </span>
                  ))}
                </div>

                <div className="cert-stats">
                  <div>
                    <span className="cert-label">TIME</span>
                    <span className="cert-val">{formatTime(hud.elapsed)}</span>
                  </div>
                  <div>
                    <span className="cert-label">DROPS</span>
                    <span className="cert-val">{hud.drops}</span>
                  </div>
                  <div>
                    <span className="cert-label">AIR CATCHES</span>
                    <span className="cert-val gold-text">{hud.catches}</span>
                  </div>
                </div>

                <div className="victory-actions">
                  {playMode === 'local' || isHost ? (
                    <>
                      <button type="button" className="btn-primary btn-gold" onClick={handleNextAct}>
                        Next Act: {STAGES[(stageIndex + 1) % STAGES.length].name} →
                      </button>
                      <button type="button" className="btn-outline" onClick={handleReplayAct}>
                        Replay Act
                      </button>
                    </>
                  ) : (
                    <div className="waiting-host-note">Waiting for host to choose next act…</div>
                  )}
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      if (playMode === 'online' && isHost) {
                        roomClientRef.current?.send({ type: 'return_lobby' });
                      } else if (playMode === 'online') {
                        setScreen('lobby');
                      } else {
                        setScreen('home');
                      }
                    }}
                  >
                    {playMode === 'online' ? 'Back to Room' : 'Main Menu'}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
