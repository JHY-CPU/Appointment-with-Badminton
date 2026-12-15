import { describe, expect, it } from 'vitest';
import { isValidMeetupTime } from './meetup';

describe('isValidMeetupTime', () => {
  it('allows the last available start hour to end at closing time', () => {
    expect(isValidMeetupTime(21, 22)).toBe(true);
  });

  it('rejects an end time that is not later than the start', () => {
    expect(isValidMeetupTime(21, 21)).toBe(false);
    expect(isValidMeetupTime(21, 20)).toBe(false);
  });
});
