/**
 * config.test.ts - Cast application ID configuration checks.
 */
import { describe, it, expect } from 'vitest';
import {
    DEFAULT_CAST_APP_ID,
    DEFAULT_MEDIA_RECEIVER_APP_ID,
    isCustomCastAppId,
} from '../config';

describe('Cast App ID configuration', () => {
    it('treats the default WOD Wiki app ID as a custom receiver app', () => {
        expect(isCustomCastAppId(DEFAULT_CAST_APP_ID)).toBe(true);
    });

    it('rejects Google Default Media Receiver and empty strings', () => {
        expect(isCustomCastAppId(DEFAULT_MEDIA_RECEIVER_APP_ID)).toBe(false);
        expect(isCustomCastAppId('')).toBe(false);
    });

    it('accepts custom override app IDs', () => {
        expect(isCustomCastAppId('B82FCDD8')).toBe(true);
    });
});
