import { existsSync, readFileSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

import type { useAuthStore as UseAuthStore } from '../../src/store/authStore.ts';
import type { useLivestreamStore as UseLivestreamStore } from '../../src/store/livestreamStore.ts';
import type { usePaperStore as UsePaperStore } from '../../src/store/paperStore.ts';
import { loadStores, setFetchHandler } from './loadStore.ts';

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type LoadContext = { format?: string | null };
type LoadResult = { format: string; source: string | Uint8Array; shortCircuit?: boolean };
type NextLoad = (url: string, context: LoadContext) => LoadResult;
type RegisterHooks = (hooks: {
  resolve?: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
  load?: (url: string, context: LoadContext, nextLoad: NextLoad) => LoadResult;
}) => unknown;

export interface FakeParticipant {
  identity: string;
  name?: string;
  isLocal?: boolean;
  metadata?: string;
  permissions?: { canPublish: boolean };
}

export interface FakeTrackReference {
  participant: FakeParticipant;
  source: string;
  publication?: { trackSid: string; isMuted?: boolean };
}

export interface FakeChatMessage {
  id?: string;
  timestamp: number | Date;
  message: string;
  from?: { identity: string; name?: string };
}

export interface RecordedControlBarProps {
  controls?: {
    microphone?: boolean;
    camera?: boolean;
    screenShare?: boolean;
    chat?: boolean;
    leave?: boolean;
    settings?: boolean;
  };
  variation?: string;
  onDeviceError?: (error: { source: string; error: Error }) => void;
  [key: string]: unknown;
}

export interface RecordedLiveKitRoomProps {
  serverUrl?: string;
  token?: string;
  connect?: boolean;
  audio?: boolean;
  video?: boolean;
  onDisconnected?: () => void;
  children?: React.ReactNode;
  [key: string]: unknown;
}

export const TrackSource = {
  Camera: 'camera',
  Microphone: 'microphone',
  ScreenShare: 'screen_share',
  ScreenShareAudio: 'screen_share_audio',
  Unknown: 'unknown',
} as const;

const defaultLocalParticipant = (): FakeParticipant => ({
  identity: 'local-1',
  name: 'Local User',
  isLocal: true,
  permissions: { canPublish: false },
});

const livekitState = {
  tracks: [] as FakeTrackReference[],
  participants: [] as FakeParticipant[],
  room: {
    name: 'room-1',
    localParticipant: defaultLocalParticipant(),
  },
  localPermissions: undefined as { canPublish: boolean } | undefined,
  chatMessages: [] as FakeChatMessage[],
  isSending: false,
  controlBarCalls: [] as RecordedControlBarProps[],
  liveKitRoomCalls: [] as RecordedLiveKitRoomProps[],
};

const navigationState = {
  params: { roomId: 'room-1' } as Record<string, string>,
  pushed: [] as string[],
};

export const livekitFake = {
  setTracks(tracks: FakeTrackReference[]): void {
    livekitState.tracks = tracks;
  },
  setParticipants(participants: FakeParticipant[]): void {
    livekitState.participants = participants;
  },
  setRoom(room: { name: string; localParticipant: FakeParticipant }): void {
    livekitState.room = room;
  },
  setLocalPermissions(permissions: { canPublish: boolean } | undefined): void {
    livekitState.localPermissions = permissions;
  },
  setChatMessages(messages: FakeChatMessage[], isSending = false): void {
    livekitState.chatMessages = messages;
    livekitState.isSending = isSending;
  },
  get controlBarCalls(): RecordedControlBarProps[] {
    return livekitState.controlBarCalls;
  },
  get liveKitRoomCalls(): RecordedLiveKitRoomProps[] {
    return livekitState.liveKitRoomCalls;
  },
  reset(): void {
    livekitState.tracks = [];
    livekitState.participants = [];
    livekitState.room = {
      name: 'room-1',
      localParticipant: defaultLocalParticipant(),
    };
    livekitState.localPermissions = undefined;
    livekitState.chatMessages = [];
    livekitState.isSending = false;
    livekitState.controlBarCalls.length = 0;
    livekitState.liveKitRoomCalls.length = 0;
  },
};

export const navigationFake = {
  setParams(params: Record<string, string>): void {
    navigationState.params = params;
  },
  get pushed(): string[] {
    return navigationState.pushed;
  },
  reset(): void {
    navigationState.params = { roomId: 'room-1' };
    navigationState.pushed.length = 0;
  },
};

interface RoomTestHooks {
  livekit: {
    useTracks: () => FakeTrackReference[];
    useParticipants: () => FakeParticipant[];
    useRoomContext: () => { name: string; localParticipant: FakeParticipant };
    useLocalParticipantPermissions: () => { canPublish: boolean } | undefined;
    useChat: () => { chatMessages: FakeChatMessage[]; send: (message: string) => void; isSending: boolean };
    GridLayout: (props: { tracks?: FakeTrackReference[]; children?: React.ReactNode }) => React.ReactElement;
    ParticipantTile: () => null;
    LiveKitRoom: (props: RecordedLiveKitRoomProps) => React.ReactElement;
    LayoutContextProvider: (props: { children?: React.ReactNode }) => React.ReactElement;
    ControlBar: (props: RecordedControlBarProps) => React.ReactElement;
    RoomAudioRenderer: () => null;
    Track: { Source: typeof TrackSource };
  };
  navigation: {
    useParams: () => Record<string, string>;
    useRouter: () => {
      push: (url: string) => void;
    };
  };
}

const globalWithRoomHooks = globalThis as typeof globalThis & {
  __roomTestHooks?: RoomTestHooks;
};

globalWithRoomHooks.__roomTestHooks = {
  livekit: {
    useTracks: () => livekitState.tracks,
    useParticipants: () => livekitState.participants,
    useRoomContext: () => livekitState.room,
    useLocalParticipantPermissions: () => livekitState.localPermissions,
    useChat: () => ({
      chatMessages: livekitState.chatMessages,
      send: () => {},
      isSending: livekitState.isSending,
    }),
    GridLayout: ({ tracks, children }) =>
      React.createElement(
        'div',
        { 'data-lk-grid': 'true' },
        (tracks ?? []).map((track, index) =>
          React.createElement(
            'div',
            {
              key: `${track.participant.identity}-${track.source}-${index}`,
              'data-track-participant': track.participant.identity,
              'data-track-source': track.source,
            },
            `[track:${track.participant.identity}:${track.source}]`,
            children,
          ),
        ),
      ),
    ParticipantTile: () => null,
    LiveKitRoom: (props) => {
      livekitState.liveKitRoomCalls.push(props);
      return React.createElement('div', { 'data-lk-room': 'true' }, props.children);
    },
    LayoutContextProvider: ({ children }) => React.createElement(React.Fragment, null, children),
    ControlBar: (props) => {
      livekitState.controlBarCalls.push(props);
      return React.createElement('div', { 'data-lk-control-bar': 'true' }, 'ControlBar');
    },
    RoomAudioRenderer: () => null,
    Track: { Source: TrackSource },
  },
  navigation: {
    useParams: () => navigationState.params,
    useRouter: () => ({
      push: (url: string) => {
        navigationState.pushed.push(url);
      },
    }),
  },
};

const srcUrl = new URL('../../src/', import.meta.url).href;
const dataModule = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;

const UI_FAKES: Record<string, string> = {
  '@livekit/components-react': dataModule(
    [
      'ControlBar',
      'RoomAudioRenderer',
      'LiveKitRoom',
      'GridLayout',
      'ParticipantTile',
      'useTracks',
      'useChat',
      'useParticipants',
      'useRoomContext',
      'useLocalParticipantPermissions',
      'LayoutContextProvider',
    ]
      .map((name) => `export const ${name} = (...args) => globalThis.__roomTestHooks.livekit.${name}(...args);`)
      .join(''),
  ),
  'livekit-client': dataModule('export const Track = globalThis.__roomTestHooks.livekit.Track;'),
  '@livekit/components-styles': dataModule('export {};'),
  'next/link': dataModule('export default "a";'),
  'next/navigation': dataModule(
    'export const useParams = () => globalThis.__roomTestHooks.navigation.useParams();' +
      'export const useRouter = () => globalThis.__roomTestHooks.navigation.useRouter();',
  ),
};

let tsxHooksInstalled = false;

function installTsxHooks(): void {
  if (tsxHooksInstalled) return;
  tsxHooksInstalled = true;

  const { registerHooks } = nodeModule as unknown as { registerHooks: RegisterHooks };
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (UI_FAKES[specifier]) return { url: UI_FAKES[specifier], shortCircuit: true };
      let resolved = specifier.startsWith('@/') ? new URL(specifier.slice(2), srcUrl).href : specifier;
      if ((resolved.startsWith('./') || resolved.startsWith('../')) && context.parentURL?.startsWith(srcUrl)) {
        resolved = new URL(resolved, context.parentURL).href;
      }
      if (resolved.startsWith(srcUrl) && !resolved.endsWith('.ts') && !resolved.endsWith('.tsx')) {
        if (existsSync(fileURLToPath(`${resolved}.tsx`))) {
          resolved += '.tsx';
        } else if (existsSync(fileURLToPath(`${resolved}.ts`))) {
          resolved += '.ts';
        }
      }
      return nextResolve(resolved, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith(srcUrl) && url.endsWith('.tsx')) {
        const filePath = fileURLToPath(url);
        const source = readFileSync(filePath, 'utf8');
        const { outputText } = ts.transpileModule(source, {
          fileName: filePath,
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            jsx: ts.JsxEmit.ReactJSX,
            target: ts.ScriptTarget.ES2022,
          },
        });
        return { format: 'module', source: outputText, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}

let cachedStores: {
  useLivestreamStore: typeof UseLivestreamStore;
  useAuthStore: typeof UseAuthStore;
  usePaperStore: typeof UsePaperStore;
  initialLivestreamState: ReturnType<typeof UseLivestreamStore.getInitialState>;
  initialAuthState: ReturnType<typeof UseAuthStore.getInitialState>;
  initialPaperState: ReturnType<typeof UsePaperStore.getInitialState>;
} | null = null;

/** Installs the TSX/fake hooks and loads the stores used by room components. */
export async function loadRoomTestEnv(): Promise<{
  useLivestreamStore: typeof UseLivestreamStore;
  useAuthStore: typeof UseAuthStore;
  usePaperStore: typeof UsePaperStore;
}> {
  if (cachedStores) {
    return {
      useLivestreamStore: cachedStores.useLivestreamStore,
      useAuthStore: cachedStores.useAuthStore,
      usePaperStore: cachedStores.usePaperStore,
    };
  }

  const { usePaperStore, useAuthStore } = await loadStores();
  installTsxHooks();
  const { useLivestreamStore } = (await import(new URL('store/livestreamStore.ts', srcUrl).href)) as {
    useLivestreamStore: typeof UseLivestreamStore;
  };

  cachedStores = {
    useLivestreamStore,
    useAuthStore,
    usePaperStore,
    initialLivestreamState: { ...useLivestreamStore.getInitialState() },
    initialAuthState: { ...useAuthStore.getInitialState() },
    initialPaperState: { ...usePaperStore.getInitialState() },
  };

  return { useLivestreamStore, useAuthStore, usePaperStore };
}

/** Imports a .tsx module relative to frontend/src/ after the TSX hooks are installed. */
export async function importSrcModule<T>(relativePath: string): Promise<T> {
  await loadRoomTestEnv();
  return (await import(new URL(relativePath, srcUrl).href)) as T;
}

/** Resets all room stores, fakes and fetch handler to a clean initial state. */
export function resetRoomTestEnv(): void {
  if (cachedStores) {
    const {
      useLivestreamStore,
      useAuthStore,
      usePaperStore,
      initialLivestreamState,
      initialAuthState,
      initialPaperState,
    } = cachedStores;
    useLivestreamStore.setState(initialLivestreamState, true);
    Object.assign(useLivestreamStore.getInitialState(), initialLivestreamState);
    useAuthStore.setState(initialAuthState, true);
    Object.assign(useAuthStore.getInitialState(), initialAuthState);
    usePaperStore.setState(initialPaperState, true);
    Object.assign(usePaperStore.getInitialState(), initialPaperState);
  }
  livekitFake.reset();
  navigationFake.reset();
  setFetchHandler((url) => {
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

/** Syncs zustand's SSR snapshot with current store state and renders the element to HTML. */
export function renderComponent(element: React.ReactElement): string {
  if (cachedStores) {
    const { useLivestreamStore, useAuthStore, usePaperStore } = cachedStores;
    Object.assign(useLivestreamStore.getInitialState(), useLivestreamStore.getState());
    Object.assign(useAuthStore.getInitialState(), useAuthStore.getState());
    Object.assign(usePaperStore.getInitialState(), usePaperStore.getState());
  }
  return renderToStaticMarkup(element);
}

/** Strips HTML tags and normalises whitespace so assertions check visible text. */
export function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export { setFetchHandler };
