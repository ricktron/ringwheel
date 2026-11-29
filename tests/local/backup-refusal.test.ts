/**
 * What the teacher is told when no backup file is made.
 * A complete backup that needs several files, and no complete backup at all,
 * are different situations and must never read the same.
 */
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/data/local/schema';
import { BackupTooLargeError, CSV_IS_NOT_A_BACKUP, describeBackupRefusal, type BackupMeasure } from '../../src/data/local/workspaces';

const MB = 1024 * 1024;
const measure = (...classes: [string, number][]): BackupMeasure => {
  const bytes = classes.reduce((sum, [, size]) => sum + size, 0);
  return {
    bytes,
    limit: LIMITS.backupBytes,
    restorable: bytes <= LIMITS.backupBytes,
    classes: classes.map(([name, size], i) => ({ id: `class-${i}`, name, bytes: size, restorable: size <= LIMITS.backupBytes })),
  };
};

describe('a backup that was not made', () => {
  it('classes that only fit one at a time: a complete backup is still available, and the page says how', () => {
    const refusal = describeBackupRefusal(measure(['Period 1', 9 * MB], ['Period 2', 9 * MB], ['Period 3', 9 * MB]));
    expect(refusal.completeBackupAvailable).toBe(true);
    expect(refusal.headline).toBe('No backup file was made. Nothing in your classes changed.');
    expect(refusal.detail).toEqual([
      'These 3 classes together would make a file of 27.0 MB, and RingWheel can restore at most 25.0 MB in one file.',
      'A complete, restorable backup of every class is still available: back up each class on its own. Each one fits.',
    ]);
    expect(refusal.tooLarge).toEqual([]);
    expect(refusal.fits).toEqual(['Period 1', 'Period 2', 'Period 3']);
    // Nothing here suggests a spreadsheet export instead: it is not needed and it is not a backup.
    expect(refusal.detail.join(' ')).not.toMatch(/CSV/);
  });

  it('one class too large by itself: says plainly that no complete, restorable backup of it is available', () => {
    const refusal = describeBackupRefusal(measure(['Very long history', 26.4 * MB]));
    expect(refusal.completeBackupAvailable).toBe(false);
    expect(refusal.headline).toBe('No complete, restorable backup is available for "Very long history". No file was made. Nothing in your classes changed.');
    expect(refusal.detail).toEqual(['The backup of "Very long history" would be 26.4 MB, and RingWheel can restore at most 25.0 MB in one file.', CSV_IS_NOT_A_BACKUP]);
    expect(refusal.tooLarge).toEqual(['Very long history']);
  });

  it('a CSV export is never described as a backup or as a substitute for one', () => {
    expect(CSV_IS_NOT_A_BACKUP).toMatch(/they are not a backup/);
    expect(CSV_IS_NOT_A_BACKUP).toMatch(/cannot restore from them/);
    expect(CSV_IS_NOT_A_BACKUP).toMatch(/do not include settings, ring weights or presentation draws/);
    expect(CSV_IS_NOT_A_BACKUP).not.toMatch(/instead|alternative|partial backup|use the CSV/i);
  });

  it('all classes, where one is too large by itself: names the class with no backup and the ones that can still be backed up', () => {
    const refusal = describeBackupRefusal(measure(['Period 1', 2 * MB], ['Very long history', 30 * MB], ['Period 3', 1 * MB]));
    expect(refusal.completeBackupAvailable).toBe(false);
    expect(refusal.headline).toMatch(/^No complete, restorable backup is available for "Very long history"\./);
    expect(refusal.detail[refusal.detail.length - 1]).toBe('These classes can each still be backed up on their own: "Period 1", "Period 3".');
    expect(refusal.detail).toContain(CSV_IS_NOT_A_BACKUP);
    expect(refusal.fits).toEqual(['Period 1', 'Period 3']);
  });

  it('the error raised by the checked export carries the measurement these words are built from', () => {
    const m = measure(['Period 1', 20 * MB], ['Period 2', 20 * MB]);
    const error = new BackupTooLargeError(m);
    expect(error.measure).toBe(m);
    expect(describeBackupRefusal(error.measure).completeBackupAvailable).toBe(true);
  });
});
