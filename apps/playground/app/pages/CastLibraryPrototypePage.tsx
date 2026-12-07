/**
 * CastLibraryPrototypePage — Interactive 16:9 Chromecast TV & Remote simulator
 * mounted at `/proto/cast-library`.
 *
 * Wires the real `ReceiverLibraryPanel`, `ReceiverPreviewPanel`,
 * `useSpatialNavigation`, `createReceiverSession`, `buildNotebookBrowseState`,
 * and `parseLibraryBrowsePayload` over an in-memory bidirectional Cast RPC
 * loopback so D-pad navigation, browser-sync, and 64 KB wire telemetry are
 * exercised end-to-end without physical Cast hardware.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    CheckCircle2,
    ChevronLeft,
    CircleDot,
    Database,
    Home,
    Monitor,
    RotateCcw,
    Tv,
} from 'lucide-react';
import { useTheme } from '@/contexts/ThemeProvider';
import { useSpatialNavigation } from '@/hooks/useSpatialNavigation';
import { useSubscribedCastLibrary } from '@/hooks/useLibraryList';
import { ReceiverLibraryPanel } from '@/panels/library-panel-chromecast';
import { ReceiverPreviewPanel } from '@/panels/preview-panel-chromecast';
import type { IRpcTransport, RpcUnsubscribe } from '@/services/cast/rpc/IRpcTransport';
import { createReceiverSession } from '@/services/cast/rpc/ReceiverSessionManager';
import {
    buildNotebookBrowseState,
    defaultLibrarySortForNotes,
    extractNoteCastSummary,
    resolveRouteNotebookSlug,
    resolveRouteParentNotebookSlug,
    type CastLibraryNoteInput,
    type CastLibraryQuery,
} from '@/services/cast/rpc/castLibraryModel';
import {
    parseLibraryBrowsePayload,
    type RpcLibraryEntry,
    type RpcLibraryState,
    type RpcMessage,
    type WorkbenchDisplayState,
} from '@/services/cast/rpc/RpcMessages';

const CAST_WIRE_LIMIT_BYTES = 65_536;

interface WireLogEntry {
    id: string;
    direction: 'Browser → TV' | 'TV → Browser';
    summary: string;
    bytes: number;
}

interface SyntheticBlock {
    id: string;
    title: string;
    statementCount: number;
    contentPreview: string;
    timerHint?: string;
    dialect: 'time';
}

interface SyntheticNote extends CastLibraryNoteInput {
    blocks: SyntheticBlock[];
}

interface SyntheticCorpus {
    entries: RpcLibraryEntry[];
    notesBySlug: Record<string, SyntheticNote[]>;
}

const GIRLS_TITLES = [
    'Amanda', 'Angie', 'Annie', 'Barbara', 'Chelsea', 'Cindy', 'Diane',
    'Elizabeth', 'Eva', 'Fran', 'Grace', 'Gwen', 'Helen', 'Isabel',
    'Jackie', 'Karen', 'Kelly', 'Linda', 'Lynne', 'Maggie', 'Mary',
    'Nancy', 'Nicole', 'Niki', 'Open 11.1', 'Zebra Finisher',
];

const PROGRAMMING_TEMPLATES = [
    {
        title: 'Threshold Engine Intervals',
        tags: ['metcon', 'erg'],
        timerHint: '20:00',
        body: '20:00 EMOM\n1: 18/14 Cal Row\n2: 15 Wall Balls 20/14 lb\n3: 12 Box Jump Overs 24/20 in\n4: Rest 1:00',
    },
    {
        title: 'Heavy Front Squat + Sprint',
        tags: ['strength', 'barbell'],
        timerHint: '12:00',
        body: '12:00 Cap\n5x3 Front Squat @ 80%\nThen 3 Rounds:\n10 Thrusters 95/65 lb\n10 Pull-Ups',
    },
    {
        title: 'Gymnastics Density Chipper',
        tags: ['bodyweight', 'metcon'],
        timerHint: '15:00',
        body: '15:00 AMRAP\n12 Chest-to-Bar Pull-Ups\n24 Push-Ups\n36 Air Squats',
    },
    {
        title: 'Olympic Complex + Run',
        tags: ['barbell', 'emom'],
        timerHint: '16:00',
        body: '16:00 EMOM\n1 Clean + 2 Hang Squat Cleans\n200m Run every 4th minute',
    },
    {
        title: 'Active Recovery & Mobility Notes',
        tags: ['recovery'],
        timerHint: undefined,
        body: 'Rest day coach notes: 20 min easy nasal-only Zone 2 spin plus hip flexor & thoracic mobility.',
    },
];

function makeSyntheticCorpus(): SyntheticCorpus {
    const notesBySlug: Record<string, SyntheticNote[]> = {};

    // 1. 240-note archive spanning 2024–2026 (stresses Year jump rail + pagination)
    const progNotes: SyntheticNote[] = [];
    const baseTime = Date.UTC(2026, 11, 1);
    for (let i = 0; i < 240; i += 1) {
        const d = new Date(baseTime - i * 4 * 86_400_000);
        const date = d.toISOString().slice(0, 10);
        const tpl = PROGRAMMING_TEMPLATES[i % PROGRAMMING_TEMPLATES.length]!;
        const isRest = tpl.tags[0] === 'recovery';
        const slugId = `session-${String(240 - i).padStart(3, '0')}`;
        const rawContent = isRest
            ? `# ${tpl.title} (${date})\n\n${tpl.body}`
            : `# ${tpl.title} #${240 - i}\n\n\`\`\`wod\n${tpl.body}\n\`\`\``;
        progNotes.push({
            id: `crossfit-programming/${slugId}`,
            title: `${tpl.title} #${240 - i}`,
            href: `/notebook/crossfit-programming/${date}/${slugId}`,
            rawContent,
            date,
            createdAt: d.getTime(),
            tags: tpl.tags,
            blocks: isRest
                ? []
                : [
                    {
                        id: `${slugId}-b1`,
                        title: tpl.title,
                        statementCount: tpl.body.split('\n').length,
                        contentPreview: tpl.body.split('\n').slice(0, 3).join('\n'),
                        timerHint: tpl.timerHint,
                        dialect: 'time',
                    },
                ],
        });
    }
    notesBySlug['crossfit-programming'] = progNotes;

    // 2. 26 Girls Benchmarks (undated A–Z, stresses A–Z jump rail)
    notesBySlug['girls'] = GIRLS_TITLES.map((name, idx) => {
        const idSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const body =
            name === 'Fran'
                ? 'For Time\n21-15-9\nThrusters 95/65 lb\nPull-Ups'
                : name === 'Cindy'
                    ? '20:00 AMRAP\n5 Pull-Ups\n10 Push-Ups\n15 Air Squats'
                    : `${10 + (idx % 12)}:00 For Time\n21-15-9\n${name} Benchmark Effort`;
        const secondaryBody = '5:00 Cool-Down\nEasy Row + Shoulder Stretch';
        const blocks: SyntheticBlock[] = [
            {
                id: `${idSlug}-main`,
                title: `${name} Main WOD`,
                statementCount: body.split('\n').length,
                contentPreview: body,
                timerHint: name === 'Cindy' ? '20:00' : `${10 + (idx % 12)}:00`,
                dialect: 'time',
            },
        ];
        if (name === 'Fran' || name === 'Cindy') {
            blocks.push({
                id: `${idSlug}-cooldown`,
                title: 'Post-WOD Cool-Down',
                statementCount: 2,
                contentPreview: secondaryBody,
                timerHint: '5:00',
                dialect: 'time',
            });
        }
        return {
            id: `girls/${idSlug}`,
            title: name,
            href: `/notebook/girls/${idSlug}`,
            rawContent: `# ${name}\n\n\`\`\`wod\n${body}\n\`\`\``,
            tags: idx % 2 === 0 ? ['benchmark', 'girl'] : ['benchmark', 'classic'],
            createdAt: 1000 + idx,
            blocks,
        };
    });

    // 3. 42 Hero WODs
    notesBySlug['heroes'] = Array.from({ length: 42 }, (_, idx) => {
        const names = ['Murph', 'DT', 'Badger', 'Chad', 'Kalsu', 'Holleyman', 'Manion'];
        const label = `${names[idx % names.length]!} Variant ${Math.floor(idx / names.length) + 1}`;
        const slugId = `hero-${idx + 1}`;
        const body = 'For Time\n1 Mile Run\n100 Pull-Ups\n200 Push-Ups\n300 Air Squats';
        return {
            id: `heroes/${slugId}`,
            title: label,
            href: `/notebook/heroes/${slugId}`,
            rawContent: `# ${label}\n\n\`\`\`wod\n${body}\n\`\`\``,
            tags: idx % 3 === 0 ? ['hero', 'weighted-vest'] : ['hero', 'chipper'],
            createdAt: 2000 + idx,
            blocks: [
                {
                    id: `${slugId}-b1`,
                    title: label,
                    statementCount: 5,
                    contentPreview: body,
                    timerHint: '45:00',
                    dialect: 'time',
                },
            ],
        };
    });

    // 4. 18 Kettlebell Conditioning notes within 2026 (stresses Month jump rail)
    notesBySlug['kettlebell'] = Array.from({ length: 18 }, (_, idx) => {
        const month = 11 - Math.floor((idx / 18) * 10);
        const day = 28 - (idx % 20);
        const d = new Date(Date.UTC(2026, month, day));
        const date = d.toISOString().slice(0, 10);
        const slugId = `kb-${idx + 1}`;
        const body = '10:00 EMOM\n10 Two-Hand KB Swings 24/16 kg\n5 Turkish Get-Ups (Alternating)';
        return {
            id: `kettlebell/${slugId}`,
            title: `Simple & Sinister Density #${18 - idx}`,
            href: `/notebook/kettlebell/${date}/${slugId}`,
            rawContent: `# Simple & Sinister Density\n\n\`\`\`wod\n${body}\n\`\`\``,
            date,
            createdAt: d.getTime(),
            tags: ['kettlebell', 'emom'],
            blocks: [
                {
                    id: `${slugId}-b1`,
                    title: 'KB Density EMOM',
                    statementCount: 3,
                    contentPreview: body,
                    timerHint: '10:00',
                    dialect: 'time',
                },
            ],
        };
    });

    // 5. 14 Personal Garage Journal notes
    notesBySlug['journal'] = Array.from({ length: 14 }, (_, idx) => {
        const d = new Date(Date.UTC(2026, 11, 7) - idx * 2 * 86_400_000);
        const date = d.toISOString().slice(0, 10);
        const body = '15:00 AMRAP\n12 Dumbbell Snatches\n12 Burpees Over DB';
        return {
            id: `journal/${date}`,
            title: `Garage Session (${date})`,
            href: `/day/${date}`,
            rawContent: `# Garage Session\n\n\`\`\`wod\n${body}\n\`\`\``,
            date,
            createdAt: d.getTime(),
            tags: ['garage', 'dumbbell'],
            blocks: [
                {
                    id: `journal-${date}-b1`,
                    title: 'Garage AMRAP',
                    statementCount: 3,
                    contentPreview: body,
                    timerHint: '15:00',
                    dialect: 'time',
                },
            ],
        };
    });

    const meta: Array<{
        slug: string;
        title: string;
        href: string;
        description: string;
        sourceLabel: string;
        origin: 'core' | 'feed' | 'user';
        categories: string[];
    }> = [
        {
            slug: 'crossfit-programming',
            title: 'CrossFit Daily Programming',
            href: '/notebook/crossfit-programming',
            description: '240 daily sessions from 2024–2026 with strength, conditioning, and recovery notes.',
            sourceLabel: 'CrossFit Feed',
            origin: 'feed',
            categories: ['programs', 'daily'],
        },
        {
            slug: 'girls',
            title: 'The Girls Benchmarks',
            href: '/notebook/girls',
            description: 'Classic named benchmark workouts arranged alphabetically for quick floor selection.',
            sourceLabel: 'Core',
            origin: 'core',
            categories: ['benchmarks'],
        },
        {
            slug: 'heroes',
            title: 'Hero WODs',
            href: '/notebook/heroes',
            description: 'Longer chipper and endurance tribute workouts with vest and running tags.',
            sourceLabel: 'CrossFit Feed',
            origin: 'feed',
            categories: ['heroes'],
        },
        {
            slug: 'kettlebell',
            title: 'Kettlebell Conditioning',
            href: '/notebook/kettlebell',
            description: '2026 monthly EMOM and swing progressions designed for single-bell garage sessions.',
            sourceLabel: 'Kettlebell Feed',
            origin: 'feed',
            categories: ['kettlebell'],
        },
        {
            slug: 'journal',
            title: 'My Garage Journal',
            href: '/journal',
            description: 'Personal daily training log synced from your browser IndexedDB.',
            sourceLabel: 'Personal',
            origin: 'user',
            categories: ['journal'],
        },
    ];

    const entries: RpcLibraryEntry[] = meta.map((m) => {
        const list = notesBySlug[m.slug] ?? [];
        const summarized = list.map(extractNoteCastSummary);
        const dates = summarized.map((n) => n.date).filter((d): d is string => Boolean(d)).sort();
        return {
            notebookId: m.slug,
            title: m.title,
            href: m.href,
            itemCount: list.length,
            description: m.description,
            sourceLabel: m.sourceLabel,
            origin: m.origin,
            runnableCount: summarized.filter((n) => n.runnableCount > 0).length,
            ...(dates.length > 0 ? { firstDate: dates[0], latestDate: dates[dates.length - 1] } : {}),
            categories: m.categories,
            previewTitles: summarized.slice(0, 4).map((n) => n.title),
        };
    });

    return { entries, notesBySlug };
}

class LoopbackEndpoint implements IRpcTransport {
    connected = true;
    readonly needsClockSync = false;
    private readonly handlers = new Set<(message: RpcMessage) => void>();
    private readonly connectHandlers = new Set<() => void>();
    private readonly disconnectHandlers = new Set<() => void>();
    peer: LoopbackEndpoint | null = null;
    private readonly onTransmit?: (msg: RpcMessage, bytes: number) => void;

    constructor(onTransmit?: (msg: RpcMessage, bytes: number) => void) {
        this.onTransmit = onTransmit;
    }

    async connect(): Promise<void> {
        this.connected = true;
        for (const h of [...this.connectHandlers]) h();
    }

    send(message: RpcMessage): void {
        if (!this.connected || !this.peer) return;
        const wire = JSON.stringify(message);
        const bytes = new TextEncoder().encode(wire).length;
        this.onTransmit?.(message, bytes);
        const cloned = JSON.parse(wire) as RpcMessage;
        this.peer.deliver(cloned);
    }

    deliver(message: RpcMessage): void {
        for (const h of [...this.handlers]) h(message);
    }

    onMessage(handler: (message: RpcMessage) => void): RpcUnsubscribe {
        this.handlers.add(handler);
        return () => this.handlers.delete(handler);
    }

    onConnected(handler: () => void): RpcUnsubscribe {
        this.connectHandlers.add(handler);
        return () => this.connectHandlers.delete(handler);
    }

    onDisconnected(handler: () => void): RpcUnsubscribe {
        this.disconnectHandlers.add(handler);
        return () => this.disconnectHandlers.delete(handler);
    }

    dispose(): void {
        this.connected = false;
        this.handlers.clear();
        this.connectHandlers.clear();
        this.disconnectHandlers.clear();
    }
}

export default function CastLibraryPrototypePage() {
    const { theme, setTheme } = useTheme();
    const prevThemeRef = useRef(theme);
    prevThemeRef.current = theme;
    const [dataMode, setDataMode] = useState<'synthetic' | 'live'>('synthetic');
    const liveLibrary = useSubscribedCastLibrary();
    const syntheticCorpus = useMemo(() => makeSyntheticCorpus(), []);

    const [browserPath, setBrowserPath] = useState<string>('/');
    const [activeBlockRun, setActiveBlockRun] = useState<{ title: string; blockTitle: string } | null>(null);
    const [workbenchState, setWorkbenchState] = useState<WorkbenchDisplayState>({ mode: 'idle' });
    const [library, setLibrary] = useState<RpcLibraryState | null>(null);
    const [wireLog, setWireLog] = useState<WireLogEntry[]>([]);
    const [activeRemoteKey, setActiveRemoteKey] = useState<string | null>(null);

    const queryByNotebookRef = useRef<Map<string, CastLibraryQuery>>(new Map());
    const [queryVersion, setQueryVersion] = useState(0);
    const lastNotebookSlugRef = useRef<string | null>(null);
    const logSeqRef = useRef(0);
    const lastLibFingerprintRef = useRef('');
    const lastWbFingerprintRef = useRef('');

    // Enforce Root-Host Dark Mode Rule for the Arctic Frost TV stage while mounted
    useEffect(() => {
        const initialTheme = prevThemeRef.current;
        if (initialTheme !== 'dark') {
            setTheme('dark');
        }
        return () => {
            if (initialTheme !== 'dark') {
                setTheme(initialTheme);
            }
        };
    }, [setTheme]);

    const appendWireLog = useCallback(
        (direction: WireLogEntry['direction'], msg: RpcMessage, bytes: number) => {
            logSeqRef.current += 1;
            const entryId = `${logSeqRef.current}-${direction}`;
            const summary =
                msg.type === 'rpc-library-state'
                    ? `rpc-library-state (${msg.view ?? 'notebooks'}, ${msg.activeNotebook ? `${msg.activeNotebook.items.length}/${msg.activeNotebook.filteredCount} items` : `${msg.entries.length} notebooks`})`
                    : msg.type === 'rpc-event'
                        ? `rpc-event:${msg.name}${typeof msg.data === 'object' && msg.data && 'action' in msg.data ? `:${String((msg.data as { action: unknown }).action)}` : ''}`
                        : msg.type === 'rpc-workbench-update'
                            ? `rpc-workbench-update (${msg.mode})`
                            : msg.type;
            setWireLog((prev) => [
                { id: entryId, direction, summary, bytes },
                ...prev.slice(0, 5),
            ]);
        },
        [],
    );

    const { senderTransport, receiverTransport } = useMemo(() => {
        const sender = new LoopbackEndpoint((msg, bytes) => appendWireLog('Browser → TV', msg, bytes));
        const receiver = new LoopbackEndpoint((msg, bytes) => appendWireLog('TV → Browser', msg, bytes));
        sender.peer = receiver;
        receiver.peer = sender;
        return { senderTransport: sender, receiverTransport: receiver };
    }, [appendWireLog]);

    useEffect(() => {
        const handle = createReceiverSession(receiverTransport, {
            audio: false,
            disposeTransportOnDisconnect: false,
            senderStaleTimeoutMs: 0,
        });
        const unsubWb = handle.onWorkbenchUpdate(setWorkbenchState);
        const unsubLib = handle.onLibraryUpdate(setLibrary);
        return () => {
            unsubWb();
            unsubLib();
            handle.dispose();
            lastLibFingerprintRef.current = '';
            lastWbFingerprintRef.current = '';
        };
    }, [receiverTransport]);

    const entries = dataMode === 'synthetic' ? syntheticCorpus.entries : liveLibrary.entries;

    const getNotesForSlug = useCallback(
        (slug: string): CastLibraryNoteInput[] => {
            if (dataMode === 'synthetic') {
                return syntheticCorpus.notesBySlug[slug] ?? [];
            }
            return liveLibrary.getNotesForNotebook(slug);
        },
        [dataMode, syntheticCorpus, liveLibrary],
    );

    const findSyntheticNoteByHref = useCallback(
        (href: string): SyntheticNote | null => {
            for (const list of Object.values(syntheticCorpus.notesBySlug)) {
                const match = list.find((n) => n.href === href);
                if (match) return match;
            }
            return null;
        },
        [syntheticCorpus],
    );

    // Push sender state over the real RPC wire whenever browser route or query changes
    useEffect(() => {
        const sendWorkbenchIfChanged = (msg: Extract<RpcMessage, { type: 'rpc-workbench-update' }>) => {
            const fp = JSON.stringify(msg);
            if (fp === lastWbFingerprintRef.current) return;
            lastWbFingerprintRef.current = fp;
            senderTransport.send(msg);
        };
        const sendLibraryIfChanged = (msg: RpcLibraryState) => {
            const fp = JSON.stringify(msg);
            if (fp === lastLibFingerprintRef.current) return;
            lastLibFingerprintRef.current = fp;
            senderTransport.send(msg);
        };

        const activeSlug = resolveRouteNotebookSlug(browserPath);
        const parentSlug = resolveRouteParentNotebookSlug(browserPath);
        if (activeSlug) lastNotebookSlugRef.current = activeSlug;
        else if (parentSlug) lastNotebookSlugRef.current = parentSlug;

        if (activeSlug) {
            const notes = getNotesForSlug(activeSlug);
            const entry = entries.find((e) => e.notebookId === activeSlug) ?? {
                notebookId: activeSlug,
                title: activeSlug,
                href: activeSlug === 'journal' ? '/journal' : `/notebook/${encodeURIComponent(activeSlug)}`,
                itemCount: notes.length,
            };
            const query = queryByNotebookRef.current.get(activeSlug) ?? {
                sort: defaultLibrarySortForNotes(notes),
                filter: {},
            };
            sendWorkbenchIfChanged({
                type: 'rpc-workbench-update',
                mode: 'idle',
            });
            sendLibraryIfChanged({
                type: 'rpc-library-state',
                entries,
                view: 'notebook',
                activeNotebook: buildNotebookBrowseState({ notebook: entry, notes, query }),
            });
            return;
        }

        // Check if browser is on a specific note route
        const synNote = dataMode === 'synthetic' ? findSyntheticNoteByHref(browserPath) : null;
        if (synNote) {
            if (activeBlockRun) {
                sendWorkbenchIfChanged({
                    type: 'rpc-workbench-update',
                    mode: 'active',
                    previewData: { title: synNote.title, blocks: synNote.blocks },
                });
            } else {
                sendWorkbenchIfChanged({
                    type: 'rpc-workbench-update',
                    mode: 'preview',
                    previewData: {
                        title: synNote.title,
                        blocks: synNote.blocks,
                    },
                });
            }
            return;
        }

        sendWorkbenchIfChanged({
            type: 'rpc-workbench-update',
            mode: 'idle',
        });
        sendLibraryIfChanged({
            type: 'rpc-library-state',
            entries,
            view: 'notebooks',
            activeNotebook: null,
        });
    }, [
        browserPath,
        entries,
        getNotesForSlug,
        dataMode,
        findSyntheticNoteByHref,
        activeBlockRun,
        queryVersion,
        senderTransport,
    ]);

    // Sender-side RPC event handler (mirrors LibraryCastBridge + EditorCastBridge)
    useEffect(() => {
        return senderTransport.onMessage((msg) => {
            if (msg.type !== 'rpc-event') return;
            if (msg.name === 'select-block') {
                const { blockId } = (msg.data ?? {}) as { blockId?: string };
                const synNote = findSyntheticNoteByHref(browserPath);
                const block = synNote?.blocks.find((b) => b.id === blockId) ?? synNote?.blocks[0];
                if (synNote && block) {
                    setActiveBlockRun({ title: synNote.title, blockTitle: block.title });
                }
                return;
            }
            if (msg.name !== 'library-browse') return;
            const payload = parseLibraryBrowsePayload(msg.data);
            if (!payload) return;

            const activeSlug = resolveRouteNotebookSlug(browserPath);
            const parentSlug = resolveRouteParentNotebookSlug(browserPath);

            switch (payload.action) {
                case 'list-notebooks':
                    setActiveBlockRun(null);
                    setBrowserPath('/notebooks');
                    return;
                case 'open-notebook': {
                    setActiveBlockRun(null);
                    const href =
                        payload.href ??
                        (payload.notebookId === 'journal'
                            ? '/journal'
                            : `/notebook/${encodeURIComponent(payload.notebookId!)}`);
                    setBrowserPath(href);
                    return;
                }
                case 'set-query': {
                    const targetSlug = payload.notebookId ?? activeSlug ?? lastNotebookSlugRef.current;
                    if (!targetSlug) return;
                    const prev = queryByNotebookRef.current.get(targetSlug) ?? {
                        sort: defaultLibrarySortForNotes(getNotesForSlug(targetSlug)),
                        filter: {},
                    };
                    queryByNotebookRef.current.set(targetSlug, {
                        sort: payload.sort ?? prev.sort,
                        filter: payload.filter ?? prev.filter,
                        offset: payload.offset,
                    });
                    setQueryVersion((v) => v + 1);
                    return;
                }
                case 'open-note':
                    setActiveBlockRun(null);
                    if (payload.href) setBrowserPath(payload.href);
                    return;
                case 'back': {
                    setActiveBlockRun(null);
                    if (activeSlug) {
                        setBrowserPath('/notebooks');
                        return;
                    }
                    const fallbackSlug = parentSlug ?? lastNotebookSlugRef.current;
                    setBrowserPath(
                        fallbackSlug
                            ? fallbackSlug === 'journal'
                                ? '/journal'
                                : `/notebook/${encodeURIComponent(fallbackSlug)}`
                            : '/notebooks',
                    );
                    return;
                }
            }
        });
    }, [senderTransport, browserPath, findSyntheticNoteByHref, getNotesForSlug]);

    const sendTvEvent = useCallback(
        (name: string, data?: unknown) => {
            receiverTransport.send({
                type: 'rpc-event',
                name,
                timestamp: Date.now(),
                data,
            });
        },
        [receiverTransport],
    );

    const libraryVisible =
        library !== null &&
        (library.entries.length > 0 || (library.view === 'notebook' && library.activeNotebook != null)) &&
        (workbenchState.mode === 'idle' ||
            (workbenchState.mode === 'preview' &&
                (!workbenchState.previewData || workbenchState.previewData.blocks.length === 0)));

    const libraryRef = useRef(library);
    libraryRef.current = library;
    const libraryVisibleRef = useRef(libraryVisible);
    libraryVisibleRef.current = libraryVisible;
    const workbenchRef = useRef(workbenchState);
    workbenchRef.current = workbenchState;

    const { focusedId, getFocusProps, setFocusedId, reset } = useSpatialNavigation({
        enabled: true,
        initialFocusId: 'library-0',
        onClockAction: useCallback(
            (action) => {
                if (action.kind === 'cancel') {
                    if (workbenchRef.current.mode === 'active') {
                        setActiveBlockRun(null);
                    } else if (workbenchRef.current.mode === 'preview') {
                        sendTvEvent('library-browse', { action: 'back' });
                    } else if (libraryVisibleRef.current && libraryRef.current?.view === 'notebook') {
                        sendTvEvent('library-browse', { action: 'list-notebooks' });
                    }
                }
            },
            [sendTvEvent],
        ),
        onSelect: useCallback(
            (elementId, element) => {
                if (elementId.startsWith('preview-block-')) {
                    const idx = Number(elementId.slice('preview-block-'.length));
                    const block = workbenchRef.current.previewData?.blocks[idx];
                    if (block) {
                        sendTvEvent('select-block', { blockId: block.id, index: idx });
                    }
                    return;
                }
                element.click();
            },
            [sendTvEvent],
        ),
    });

    // Surface focus reset when switching between Level 1, Level 2, Level 3, and Active
    const surfaceKey = activeBlockRun
        ? 'active'
        : libraryVisible
            ? library?.view === 'notebook' && library.activeNotebook
                ? `notebook:${library.activeNotebook.notebookId}`
                : 'notebooks'
            : `wb:${workbenchState.mode}`;
    const prevSurfaceKeyRef = useRef<string | null>(null);
    const focusedIdRef = useRef<string | null>(focusedId);
    focusedIdRef.current = focusedId;

    useEffect(() => {
        if (prevSurfaceKeyRef.current !== surfaceKey) {
            prevSurfaceKeyRef.current = surfaceKey;
            if (activeBlockRun) {
                reset('proto-active-back');
            } else if (libraryVisible) {
                if (library?.view === 'notebook' && library.activeNotebook) {
                    reset(library.activeNotebook.items.length > 0 ? 'lib-note-0' : 'lib-empty-clear');
                } else {
                    reset('library-0');
                }
            } else if (workbenchState.mode === 'preview') {
                reset('preview-block-0');
            }
            return;
        }
        if (libraryVisible && library?.view === 'notebook' && library.activeNotebook) {
            const nb = library.activeNotebook;
            const cur = focusedIdRef.current;
            if (nb.items.length === 0 && (cur?.startsWith('lib-note-') || cur?.startsWith('lib-page-'))) {
                setFocusedId('lib-empty-clear');
            } else if (cur === 'lib-page-prev' && nb.offset === 0) {
                setFocusedId(nb.items.length > 0 ? 'lib-note-0' : 'lib-back');
            } else if (cur === 'lib-page-next' && nb.offset + nb.items.length >= nb.filteredCount) {
                setFocusedId(nb.items.length > 0 ? 'lib-note-0' : 'lib-back');
            }
        }
    }, [surfaceKey, activeBlockRun, libraryVisible, library, workbenchState.mode, reset, setFocusedId]);

    // Highlight virtual remote buttons on physical keyboard presses
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            setActiveRemoteKey(e.key);
            const timer = window.setTimeout(() => setActiveRemoteKey(null), 160);
            return () => window.clearTimeout(timer);
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, []);

    const pressRemoteKey = (key: string) => {
        setActiveRemoteKey(key);
        window.setTimeout(() => setActiveRemoteKey(null), 160);
        document.dispatchEvent(
            new KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
            }),
        );
    };

    const tvStage = (() => {
        if (activeBlockRun) {
            return (
                <div className="flex h-full w-full flex-col items-center justify-center bg-background px-12 text-foreground">
                    <div className="flex max-w-xl flex-col items-center rounded-2xl border border-border bg-card p-10 text-center">
                        <CheckCircle2 className="h-10 w-10 text-signal-positive" aria-hidden="true" />
                        <h2 className="mt-4 text-3xl font-bold tracking-tight text-foreground">
                            {activeBlockRun.title}
                        </h2>
                        <p className="mt-2 font-mono text-sm text-primary">
                            Running block: {activeBlockRun.blockTitle}
                        </p>
                        <p className="mt-3 text-sm text-muted-foreground">
                            Handed off to the live Timer projection (`Active` mode). Press Back on the remote to return to block selection.
                        </p>
                        <button
                            type="button"
                            {...getFocusProps('proto-active-back')}
                            onClick={() => setActiveBlockRun(null)}
                            className="tv-focusable mt-6 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-primary bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
                        >
                            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                            <span>Back to block preview</span>
                        </button>
                    </div>
                </div>
            );
        }

        if (libraryVisible && library) {
            return (
                <ReceiverLibraryPanel
                    library={library}
                    focusedId={focusedId}
                    onOpenNotebook={(href) => sendTvEvent('open-notebook', { href })}
                    onLibraryBrowse={(payload) => sendTvEvent('library-browse', payload)}
                    getFocusProps={getFocusProps}
                />
            );
        }

        if (workbenchState.mode === 'preview' && workbenchState.previewData) {
            return (
                <ReceiverPreviewPanel
                    previewData={workbenchState.previewData}
                    getFocusProps={getFocusProps}
                    onBlockSelect={(blockId, index) => sendTvEvent('select-block', { blockId, index })}
                    onBack={() => sendTvEvent('library-browse', { action: 'back' })}
                    backLabel={library?.activeNotebook?.title ?? 'Library'}
                />
            );
        }

        return (
            <div className="flex h-full w-full flex-col items-center justify-center bg-background text-muted-foreground">
                <Tv className="h-10 w-10 text-primary" aria-hidden="true" />
                <p className="mt-3 font-mono text-sm">Waiting for library state…</p>
            </div>
        );
    })();

    const remoteBtnClass = (key: string) =>
        `inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
            activeRemoteKey === key
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-foreground hover:border-primary/60'
        }`;

    return (
        <div className="min-h-screen bg-background text-foreground">
            {/* Compact Top Bar */}
            <header className="border-b border-border bg-card px-6 py-3.5">
                <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <Link
                            to="/"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/60"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>App</span>
                        </Link>
                        <h1 className="text-lg font-bold tracking-tight text-foreground">
                            Chromecast Remote Library Prototype
                        </h1>
                        <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                            {dataMode === 'synthetic' ? 'Synthetic prototype data (340 notes)' : 'Live local library'}
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                setActiveBlockRun(null);
                                setBrowserPath('/');
                            }}
                            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/60 cursor-pointer"
                        >
                            Connect from Home
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveBlockRun(null);
                                setDataMode('synthetic');
                                setBrowserPath('/notebook/girls');
                            }}
                            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/60 cursor-pointer"
                        >
                            Connect from Girls (A–Z)
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveBlockRun(null);
                                setDataMode('synthetic');
                                setBrowserPath('/notebook/crossfit-programming');
                            }}
                            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/60 cursor-pointer"
                        >
                            Connect from 240-Note Archive
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveBlockRun(null);
                                setDataMode('synthetic');
                                setBrowserPath('/notebook/girls/fran');
                            }}
                            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/60 cursor-pointer"
                        >
                            Connect from Fran
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                setActiveBlockRun(null);
                                setBrowserPath('/');
                                setDataMode((m) => (m === 'synthetic' ? 'live' : 'synthetic'));
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/50 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary cursor-pointer"
                        >
                            <Database className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{dataMode === 'synthetic' ? 'Use Live Local' : 'Use Synthetic 340'}</span>
                        </button>
                    </div>
                </div>
            </header>

            {/* Main Workspace: 16:9 TV Stage + Remote & Telemetry Rail */}
            <main className="mx-auto grid max-w-[1600px] grid-cols-1 gap-6 p-6 xl:grid-cols-[minmax(0,1fr)_360px]">
                {/* Left: 16:9 TV Viewport */}
                <section aria-label="16:9 Chromecast TV stage" className="flex flex-col gap-3">
                    <div className="aspect-video w-full overflow-hidden rounded-2xl border border-border bg-background shadow-2xl">
                        {tvStage}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                        <span>
                            Focused D-Pad target:{' '}
                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                                {focusedId ?? 'none'}
                            </code>
                        </span>
                        <span>
                            Keyboard shortcuts active: Arrow keys, Enter (Select), Escape (Back)
                        </span>
                    </div>
                </section>

                {/* Right: Remote + Connected Browser Mirror + Wire Telemetry */}
                <aside className="flex flex-col gap-4">
                    {/* Interactive Chromecast Remote */}
                    <section className="rounded-2xl border border-border bg-card p-5">
                        <div className="flex items-center justify-between">
                            <h2 className="text-sm font-bold text-foreground">Chromecast Remote</h2>
                            <span className="font-mono text-[11px] text-muted-foreground">D-Pad + Select</span>
                        </div>

                        <div className="mt-4 flex flex-col items-center gap-2">
                            <button
                                type="button"
                                aria-label="Remote Up"
                                onClick={() => pressRemoteKey('ArrowUp')}
                                className={`${remoteBtnClass('ArrowUp')} h-11 w-14`}
                            >
                                <ArrowUp className="h-5 w-5" aria-hidden="true" />
                            </button>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    aria-label="Remote Left"
                                    onClick={() => pressRemoteKey('ArrowLeft')}
                                    className={`${remoteBtnClass('ArrowLeft')} h-12 w-12`}
                                >
                                    <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                                </button>
                                <button
                                    type="button"
                                    aria-label="Remote Select"
                                    onClick={() => pressRemoteKey('Enter')}
                                    className={`${remoteBtnClass('Enter')} h-14 w-16 font-semibold text-xs gap-1`}
                                >
                                    <CircleDot className="h-4 w-4 text-primary" aria-hidden="true" />
                                    <span>OK</span>
                                </button>
                                <button
                                    type="button"
                                    aria-label="Remote Right"
                                    onClick={() => pressRemoteKey('ArrowRight')}
                                    className={`${remoteBtnClass('ArrowRight')} h-12 w-12`}
                                >
                                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
                                </button>
                            </div>

                            <button
                                type="button"
                                aria-label="Remote Down"
                                onClick={() => pressRemoteKey('ArrowDown')}
                                className={`${remoteBtnClass('ArrowDown')} h-11 w-14`}
                            >
                                <ArrowDown className="h-5 w-5" aria-hidden="true" />
                            </button>
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-2.5">
                            <button
                                type="button"
                                onClick={() => pressRemoteKey('Escape')}
                                className={`${remoteBtnClass('Escape')} h-10 gap-1.5 px-3 text-xs font-semibold`}
                            >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Back</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => sendTvEvent('library-browse', { action: 'list-notebooks' })}
                                className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:border-primary/60"
                            >
                                <Home className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Library</span>
                            </button>
                        </div>
                    </section>

                    {/* Connected Browser Mirror */}
                    <section className="rounded-2xl border border-border bg-card p-5">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <Monitor className="h-4 w-4 text-primary" aria-hidden="true" />
                                <h2 className="text-sm font-bold text-foreground">Connected Browser</h2>
                            </div>
                            <span className="rounded-full bg-signal-positive/15 px-2.5 py-0.5 text-[11px] font-medium text-signal-positive">
                                Live-synced
                            </span>
                        </div>

                        <div className="mt-3 rounded-xl border border-border bg-background px-3.5 py-2.5">
                            <div className="text-[11px] text-muted-foreground">Current route</div>
                            <div className="mt-0.5 truncate font-mono text-xs text-foreground">
                                {browserPath}
                            </div>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-1.5">
                            {entries.slice(0, 4).map((entry) => (
                                <button
                                    key={entry.notebookId}
                                    type="button"
                                    onClick={() => {
                                        setActiveBlockRun(null);
                                        setBrowserPath(entry.href);
                                    }}
                                    className="cursor-pointer rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary/60 hover:text-foreground"
                                >
                                    {entry.title}
                                </button>
                            ))}
                        </div>
                    </section>

                    {/* RPC Wire Telemetry */}
                    <section className="rounded-2xl border border-border bg-card p-5">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="text-sm font-bold text-foreground">Cast RPC Wire Log</h2>
                            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                                Limit {(CAST_WIRE_LIMIT_BYTES / 1024).toFixed(0)} KB
                            </span>
                        </div>
                        <div className="mt-3 flex flex-col gap-2">
                            {wireLog.map((item) => (
                                <div
                                    key={item.id}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-[11px]"
                                >
                                    <div className="min-w-0">
                                        <div className="text-muted-foreground">{item.direction}</div>
                                        <div className="truncate font-mono text-foreground">{item.summary}</div>
                                    </div>
                                    <span className="shrink-0 font-mono tabular-nums text-primary">
                                        {item.bytes.toLocaleString()} B
                                    </span>
                                </div>
                            ))}
                        </div>
                    </section>
                </aside>
            </main>
        </div>
    );
}
