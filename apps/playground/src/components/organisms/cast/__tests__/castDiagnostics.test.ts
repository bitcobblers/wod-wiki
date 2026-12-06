import { describe, expect, it } from 'vitest';
import {
    diagnoseCastEnvironment,
    formatCastDiagnosticsReport,
    type CastEnvironmentInput,
} from '../castDiagnostics';

function makeEnv(overrides: Partial<CastEnvironmentInput> = {}): CastEnvironmentInput {
    return {
        userAgent:
            'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv81',
        maxTouchPoints: 5,
        origin: 'https://wod.wiki',
        protocol: 'https:',
        hostname: 'wod.wiki',
        isSecureContext: true,
        backendState: 'unavailable',
        isCasting: false,
        lastError: null,
        appId: '38F01E0E',
        ...overrides,
    };
}

describe('diagnoseCastEnvironment', () => {
    it('classifies iPhone Safari as ios-browser and mentions WebKit + Phase 2 QR pairing', () => {
        const diag = diagnoseCastEnvironment(
            makeEnv({
                userAgent:
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
                platform: 'iPhone',
                backendState: 'unavailable',
            }),
        );

        expect(diag.code).toBe('ios-browser');
        expect(diag.detectedPlatform).toBe('iOS');
        expect(diag.detectedBrowser).toContain('Safari');
        expect(diag.summary).toMatch(/WebKit/i);
        expect(diag.summary).toMatch(/QR.*Phase 2/i);
        expect(diag.summary).toMatch(/Android Chrome/i);
    });

    it('classifies Chrome on iOS (CriOS) and iPadOS desktop-mode Safari as ios-browser', () => {
        const chromeIos = diagnoseCastEnvironment(
            makeEnv({
                userAgent:
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1',
                platform: 'iPhone',
                backendState: 'unavailable',
            }),
        );
        expect(chromeIos.code).toBe('ios-browser');
        expect(chromeIos.detectedBrowser).toContain('Chrome on iOS');

        const ipadDesktopMode = diagnoseCastEnvironment(
            makeEnv({
                userAgent:
                    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
                platform: 'MacIntel',
                maxTouchPoints: 5,
                backendState: 'unavailable',
            }),
        );
        expect(ipadDesktopMode.code).toBe('ios-browser');
        expect(ipadDesktopMode.detectedPlatform).toBe('iPadOS');
    });

    it('classifies non-HTTPS non-localhost origins as insecure-origin', () => {
        const diag = diagnoseCastEnvironment(
            makeEnv({
                origin: 'http://192.168.1.42:5173',
                protocol: 'http:',
                hostname: '192.168.1.42',
                isSecureContext: false,
                backendState: 'unavailable',
            }),
        );

        expect(diag.code).toBe('insecure-origin');
        expect(diag.summary).toMatch(/HTTPS/i);
    });

    it('classifies Android Firefox and Samsung Internet as android-non-chrome', () => {
        const firefoxAndroid = diagnoseCastEnvironment(
            makeEnv({
                userAgent:
                    'Mozilla/5.0 (Android 14; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0',
                backendState: 'unavailable',
            }),
        );
        expect(firefoxAndroid.code).toBe('android-non-chrome');
        expect(firefoxAndroid.summary).toMatch(/Chrome/i);

        const samsungInternet = diagnoseCastEnvironment(
            makeEnv({
                userAgent:
                    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
                backendState: 'unavailable',
            }),
        );
        expect(samsungInternet.code).toBe('android-non-chrome');
        expect(samsungInternet.detectedBrowser).toBe('Samsung Internet');
    });

    it('classifies Desktop Firefox and Desktop Safari as desktop-non-chrome', () => {
        const desktopFirefox = diagnoseCastEnvironment(
            makeEnv({
                userAgent:
                    'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0',
                platform: 'Linux x86_64',
                maxTouchPoints: 0,
                backendState: 'unavailable',
            }),
        );
        expect(desktopFirefox.code).toBe('desktop-non-chrome');
        expect(desktopFirefox.summary).toMatch(/Chrome, Edge, or Brave/i);

        const desktopSafari = diagnoseCastEnvironment(
            makeEnv({
                userAgent:
                    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
                platform: 'MacIntel',
                maxTouchPoints: 0,
                backendState: 'unavailable',
            }),
        );
        expect(desktopSafari.code).toBe('desktop-non-chrome');
        expect(desktopSafari.detectedBrowser).toBe('Safari');
    });

    it('classifies supported browser with no receivers as no-devices with Wi-Fi + Nearby Devices guidance', () => {
        const diag = diagnoseCastEnvironment(
            makeEnv({
                backendState: 'unavailable',
            }),
        );
        expect(diag.code).toBe('no-devices');
        expect(diag.guidance.join(' ')).toMatch(/Wi-Fi/i);
        expect(diag.guidance.join(' ')).toMatch(/Nearby devices/i);

        const readyWithNoDeviceError = diagnoseCastEnvironment(
            makeEnv({
                backendState: 'ready',
                lastError: 'receiver_unavailable',
            }),
        );
        expect(readyWithNoDeviceError.code).toBe('no-devices');
    });

    it('classifies ready, loading, and active states', () => {
        expect(diagnoseCastEnvironment(makeEnv({ backendState: 'ready' })).code).toBe('supported-ready');
        expect(diagnoseCastEnvironment(makeEnv({ backendState: 'loading' })).code).toBe('loading');
        expect(diagnoseCastEnvironment(makeEnv({ backendState: 'session-active', isCasting: true })).code).toBe('active');
    });
});

describe('formatCastDiagnosticsReport', () => {
    it('includes origin, isSecureContext, platform/browser, app id, backend state, connection status, and last error', () => {
        const env = makeEnv({
            origin: 'https://app.wod.wiki',
            isSecureContext: true,
            appId: 'B82FCDD8',
            backendState: 'ready',
            isCasting: false,
            lastError: 'receiver_unavailable: No devices found',
        });
        const report = formatCastDiagnosticsReport(env);

        expect(report).toContain('Origin: https://app.wod.wiki');
        expect(report).toContain('Secure Context: yes');
        expect(report).toContain('Platform / Browser: Android / Chrome on Android');
        expect(report).toContain('Cast App ID: B82FCDD8');
        expect(report).toContain('Backend State: ready');
        expect(report).toContain('Connection Status: disconnected');
        expect(report).toContain('Last Error: receiver_unavailable: No devices found');
    });
});
