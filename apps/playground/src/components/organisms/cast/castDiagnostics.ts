/**
 * castDiagnostics.ts — Pure, testable platform & capability diagnostics for Cast.
 *
 * Classifies why Cast is active, loading, ready, or unavailable across mobile
 * and desktop browsers, and builds a copyable plain-text diagnostics report
 * without depending on React or services/ internals.
 */

export type CastDiagnosticCode =
    | 'ios-browser'
    | 'insecure-origin'
    | 'android-non-chrome'
    | 'desktop-non-chrome'
    | 'no-devices'
    | 'supported-ready'
    | 'loading'
    | 'active';

export interface CastEnvironmentInput {
    userAgent: string;
    /** navigator.platform (helps detect iPadOS desktop-mode Safari: MacIntel + maxTouchPoints > 1) */
    platform?: string;
    maxTouchPoints?: number;
    origin: string;
    protocol: string;
    hostname: string;
    isSecureContext: boolean;
    /** Current ICastBackendState */
    backendState: string;
    isCasting?: boolean;
    lastError?: string | null;
    appId?: string;
}

export interface CastDiagnosis {
    code: CastDiagnosticCode;
    title: string;
    summary: string;
    guidance: string[];
    detectedPlatform: string;
    detectedBrowser: string;
    canRetry: boolean;
}

const DEFAULT_DIAGNOSTICS_APP_ID = '38F01E0E';

export function resolveCastAppId(explicitAppId?: string): string {
    if (explicitAppId && explicitAppId.trim().length > 0) {
        return explicitAppId.trim();
    }
    const envAppId =
        typeof import.meta !== 'undefined' && import.meta.env?.VITE_CAST_APP_ID
            ? String(import.meta.env.VITE_CAST_APP_ID).trim()
            : '';
    return envAppId || DEFAULT_DIAGNOSTICS_APP_ID;
}

export function isLocalhostHostname(hostname: string): boolean {
    const normalized = hostname.trim().toLowerCase();
    return (
        normalized === 'localhost' ||
        normalized === '127.0.0.1' ||
        normalized === '[::1]' ||
        normalized === '::1' ||
        normalized.endsWith('.localhost')
    );
}

export function isIosEnvironment(env: Pick<CastEnvironmentInput, 'userAgent' | 'platform' | 'maxTouchPoints'>): boolean {
    const ua = env.userAgent ?? '';
    if (/iPhone|iPad|iPod/i.test(ua)) {
        return true;
    }
    const touchPoints = env.maxTouchPoints ?? 0;
    const platform = env.platform ?? '';
    if ((platform === 'MacIntel' || /Macintosh/i.test(ua)) && touchPoints > 1) {
        return true;
    }
    return false;
}

export function isAndroidEnvironment(userAgent: string): boolean {
    return /Android/i.test(userAgent);
}

export function detectPlatformName(env: Pick<CastEnvironmentInput, 'userAgent' | 'platform' | 'maxTouchPoints'>): string {
    const ua = env.userAgent ?? '';
    if (isIosEnvironment(env)) {
        if (/iPad/i.test(ua) || ((env.platform === 'MacIntel' || /Macintosh/i.test(ua)) && (env.maxTouchPoints ?? 0) > 1)) {
            return 'iPadOS';
        }
        return 'iOS';
    }
    if (isAndroidEnvironment(ua)) return 'Android';
    if (/CrOS/i.test(ua)) return 'ChromeOS';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
    if (/Linux/i.test(ua)) return 'Linux';
    return 'Unknown OS';
}

export function detectBrowserName(env: Pick<CastEnvironmentInput, 'userAgent' | 'platform' | 'maxTouchPoints'>): string {
    const ua = env.userAgent ?? '';
    if (isIosEnvironment(env)) {
        if (/CriOS/i.test(ua)) return 'Chrome on iOS (WebKit)';
        if (/FxiOS/i.test(ua)) return 'Firefox on iOS (WebKit)';
        if (/EdgiOS/i.test(ua)) return 'Edge on iOS (WebKit)';
        return 'Safari on iOS (WebKit)';
    }
    if (isAndroidEnvironment(ua)) {
        if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
        if (/Firefox/i.test(ua)) return 'Firefox on Android';
        if (/OPR\/|Opera/i.test(ua)) return 'Opera on Android';
        if (/EdgA\//i.test(ua)) return 'Edge on Android';
        if (/UCBrowser/i.test(ua)) return 'UC Browser';
        if (/DuckDuckGo/i.test(ua)) return 'DuckDuckGo Browser';
        if (/; wv\)/i.test(ua)) return 'Android WebView';
        if (/Chrome\//i.test(ua)) return 'Chrome on Android';
        return 'Android Browser';
    }
    if (/Firefox\//i.test(ua)) return 'Firefox';
    if (/Edg\//i.test(ua)) return 'Edge';
    if (/OPR\/|Opera/i.test(ua)) return 'Opera';
    if (/Brave/i.test(ua)) return 'Brave';
    if (/Chrome\/|Chromium\//i.test(ua)) return 'Chrome';
    if (/Safari\//i.test(ua)) return 'Safari';
    return 'Unknown Browser';
}

function isAndroidChrome(userAgent: string): boolean {
    if (!isAndroidEnvironment(userAgent)) return false;
    if (!/Chrome\//i.test(userAgent)) return false;
    if (/SamsungBrowser|Firefox|OPR\/|Opera|EdgA\/|UCBrowser|DuckDuckGo|; wv\)/i.test(userAgent)) {
        return false;
    }
    return true;
}

function isDesktopCastCapableBrowser(userAgent: string): boolean {
    if (isAndroidEnvironment(userAgent)) return false;
    // Desktop Chromium browsers (Chrome, Edge, Brave, Chromium) support the Cast Web Sender SDK.
    if (/Firefox\//i.test(userAgent)) return false;
    return /Chrome\/|Chromium\/|Edg\//i.test(userAgent) && !/OPR\/|Opera/i.test(userAgent);
}

function isOriginCastSecure(env: Pick<CastEnvironmentInput, 'protocol' | 'hostname' | 'isSecureContext'>): boolean {
    if (env.isSecureContext) return true;
    if (env.protocol === 'https:') return true;
    return isLocalhostHostname(env.hostname);
}

function isNoDevicesError(lastError?: string | null): boolean {
    if (!lastError) return false;
    return /receiver_unavailable|no_devices/i.test(lastError);
}

/**
 * Classify the current browser/network environment and return actionable,
 * platform-aware Cast diagnostics.
 */
export function diagnoseCastEnvironment(env: CastEnvironmentInput): CastDiagnosis {
    const detectedPlatform = detectPlatformName(env);
    const detectedBrowser = detectBrowserName(env);
    const state = env.backendState;

    if (state === 'session-active' || env.isCasting) {
        return {
            code: 'active',
            title: 'Casting to TV',
            summary: 'Connected to your Cast receiver. Your workout timer stays alive on the TV even if your phone locks.',
            guidance: [
                'Tap the Cast icon again when you want to disconnect the TV.',
            ],
            detectedPlatform,
            detectedBrowser,
            canRetry: false,
        };
    }

    if (state === 'loading') {
        return {
            code: 'loading',
            title: 'Loading Cast…',
            summary: 'Google Cast is still initializing. Wait a moment and tap Cast again.',
            guidance: [
                'Keep this page open while the Cast sender finishes loading.',
            ],
            detectedPlatform,
            detectedBrowser,
            canRetry: true,
        };
    }

    const trimmedError = env.lastError?.trim() ?? '';
    if (state === 'ready' && !trimmedError) {
        return {
            code: 'supported-ready',
            title: 'Ready to cast',
            summary: 'Your browser is ready to cast to a Chromecast or Google TV device.',
            guidance: [
                'Tap Cast and select your TV from the device picker.',
                'Make sure your phone or computer is on the same Wi-Fi network as the TV.',
            ],
            detectedPlatform,
            detectedBrowser,
            canRetry: true,
        };
    }

    if (state === 'ready' && trimmedError && !isNoDevicesError(trimmedError)) {
        return {
            code: 'no-devices',
            title: 'Unable to start Cast session',
            summary: `Google Cast reported an error while connecting (${trimmedError}).`,
            guidance: [
                'Confirm your Chromecast or Google TV is powered on and on the same Wi-Fi network.',
                'Try clicking Cast again or copy the diagnostics below if the issue persists.',
            ],
            detectedPlatform,
            detectedBrowser,
            canRetry: true,
        };
    }

    if (isIosEnvironment(env)) {
        return {
            code: 'ios-browser',
            title: 'Chromecast is not supported on iOS browsers',
            summary:
                'Apple WebKit browsers on iPhone and iPad (Safari and Chrome for iOS) do not support the Google Cast Web SDK. QR code TV pairing is planned for Phase 2 — use Android Chrome or Desktop Chrome today.',
            guidance: [
                'Open WOD Wiki in Chrome on an Android phone or in Chrome, Edge, or Brave on a laptop/desktop to cast today.',
                'QR code TV pairing (no Google Cast SDK required) is planned for Phase 2 so iOS Safari and Chrome will be able to pair directly with your TV.',
            ],
            detectedPlatform,
            detectedBrowser,
            canRetry: false,
        };
    }

    if (!isOriginCastSecure(env)) {
        return {
            code: 'insecure-origin',
            title: 'HTTPS is required to cast',
            summary: `Google Cast is blocked on insecure HTTP origins (${env.origin || 'http://'}). Open WOD Wiki over HTTPS (or localhost) to cast to a TV.`,
            guidance: [
                'Switch to the HTTPS URL for WOD Wiki (Chrome only loads the Cast SDK on secure HTTPS origins or localhost).',
                'For local LAN development, serve the app with HTTPS enabled rather than plain HTTP.',
            ],
            detectedPlatform,
            detectedBrowser,
            canRetry: false,
        };
    }

    if (isAndroidEnvironment(env.userAgent) && !isAndroidChrome(env.userAgent)) {
        return {
            code: 'android-non-chrome',
            title: 'Open in Chrome on Android to cast',
            summary: `${detectedBrowser} does not support the Google Cast Web SDK on Android. Open WOD Wiki in Google Chrome on Android to cast to your TV.`,
            guidance: [
                'Copy this page URL and open it in Google Chrome for Android.',
                'Ensure your Android phone and Chromecast/Google TV are on the same Wi-Fi network.',
            ],
            detectedPlatform,
            detectedBrowser,
            canRetry: false,
        };
    }

    if (!isAndroidEnvironment(env.userAgent) && !isDesktopCastCapableBrowser(env.userAgent)) {
        return {
            code: 'desktop-non-chrome',
            title: 'Use Chrome, Edge, or Brave to cast',
            summary: `${detectedBrowser} does not include the Google Cast sender. Open WOD Wiki in Chrome, Edge, or Brave on desktop to cast to your TV.`,
            guidance: [
                'Open this workout in Google Chrome, Microsoft Edge, or Brave.',
                'Make sure your computer and TV are connected to the same Wi-Fi network.',
            ],
            detectedPlatform,
            detectedBrowser,
            canRetry: false,
        };
    }

    return {
        code: 'no-devices',
        title: 'No Cast devices found',
        summary:
            'Your browser supports casting, but no Chromecast or Google TV devices were detected on this network.',
        guidance: [
            'Check that your phone/computer and TV are on the same Wi-Fi network (not cellular data or an isolated guest Wi-Fi).',
            'On Android Chrome, allow the "Nearby devices" permission (Settings → Apps → Chrome → Permissions → Nearby devices).',
            'Confirm your Chromecast or Google TV is powered on and awake, then try again.',
        ],
        detectedPlatform,
        detectedBrowser,
        canRetry: true,
    };
}

/**
 * Snapshot the live browser globals into a `CastEnvironmentInput` safely
 * (tolerant of JSDOM / SSR where some properties may be missing).
 */
export function readBrowserCastEnvironment(params: {
    backendState: string;
    isCasting?: boolean;
    lastError?: string | null;
    appId?: string;
}): CastEnvironmentInput {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const loc = typeof window !== 'undefined' ? window.location : undefined;
    const isSecure = typeof window !== 'undefined' && typeof window.isSecureContext === 'boolean'
        ? window.isSecureContext
        : loc?.protocol === 'https:' || isLocalhostHostname(loc?.hostname ?? '');

    return {
        userAgent: nav?.userAgent ?? '',
        platform: nav?.platform ?? '',
        maxTouchPoints: nav?.maxTouchPoints ?? 0,
        origin: loc?.origin ?? '',
        protocol: loc?.protocol ?? '',
        hostname: loc?.hostname ?? '',
        isSecureContext: isSecure,
        backendState: params.backendState,
        isCasting: params.isCasting ?? false,
        lastError: params.lastError ?? null,
        appId: resolveCastAppId(params.appId),
    };
}

function describeConnectionStatus(env: CastEnvironmentInput): string {
    if (env.isCasting || env.backendState === 'session-active') return 'connected';
    if (env.backendState === 'connecting') return 'connecting';
    if (env.backendState === 'loading') return 'loading';
    return 'disconnected';
}

/**
 * Build a copyable plain-text diagnostics report suitable for troubleshooting
 * or attaching to a bug report.
 */
export function formatCastDiagnosticsReport(
    env: CastEnvironmentInput,
    diagnosis: CastDiagnosis = diagnoseCastEnvironment(env),
): string {
    const appId = resolveCastAppId(env.appId);
    const lines = [
        'WOD Wiki Cast Diagnostics',
        '-------------------------',
        `Classification: ${diagnosis.code} (${diagnosis.title})`,
        `Origin: ${env.origin || '(unknown)'}`,
        `Secure Context: ${env.isSecureContext ? 'yes' : 'no'} (${env.protocol || 'unknown'})`,
        `Platform / Browser: ${diagnosis.detectedPlatform} / ${diagnosis.detectedBrowser}`,
        `Cast App ID: ${appId}`,
        `Backend State: ${env.backendState}`,
        `Connection Status: ${describeConnectionStatus(env)}`,
        `Last Error: ${env.lastError?.trim() ? env.lastError.trim() : 'none'}`,
        `User Agent: ${env.userAgent || '(empty)'}`,
    ];
    return lines.join('\n');
}
