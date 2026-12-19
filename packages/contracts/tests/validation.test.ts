import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertNonEmptyString,
  assertNotCriticalOsPath,
  assertOptionalBoolean,
  assertSafeFilePath,
  assertStringArray,
} from '@nexus/contracts';

describe('@nexus/contracts validation', () => {
  it('validates non-empty strings and trims whitespace', () => {
    expect(assertNonEmptyString('  hello  ', 'name')).toBe('hello');
    expect(() => assertNonEmptyString('', 'name')).toThrow(RangeError);
    expect(() => assertNonEmptyString('   ', 'name')).toThrow(RangeError);
    expect(() => assertNonEmptyString(123, 'name')).toThrow(TypeError);
    expect(() => assertNonEmptyString('abc', 'name', 2)).toThrow(RangeError);
  });

  it('validates file paths, rejects null bytes, and blocks critical OS roots', () => {
    const resolved = assertSafeFilePath('./sample/file.txt', 'filePath');
    expect(path.isAbsolute(resolved)).toBe(true);
    expect(() => assertSafeFilePath('bad\0path', 'filePath')).toThrow(RangeError);
    expect(() => assertNotCriticalOsPath(path.parse(resolved).root)).toThrow();
    if (process.platform === 'linux') {
      expect(() => assertNotCriticalOsPath('/etc/passwd')).toThrow();
      expect(() => assertNotCriticalOsPath('/lib64/libc.so.6')).toThrow();
      expect(() => assertNotCriticalOsPath('/root/.bashrc')).toThrow();
      expect(assertNotCriticalOsPath('/tmp/safe-nexus-file.txt')).toBe('/tmp/safe-nexus-file.txt');
    } else if (process.platform === 'win32') {
      expect(() => assertNotCriticalOsPath('C:\\Windows\\System32\\cmd.exe')).toThrow();
      expect(() => assertNotCriticalOsPath('C:\\Program Files\\Common Files\\test.dll')).toThrow();
      expect(() => assertNotCriticalOsPath('C:\\Program Files (x86)\\App\\app.exe')).toThrow();
      expect(() => assertNotCriticalOsPath('C:\\Users')).toThrow();
    }
  });

  it('validates string arrays and enforces bounds', () => {
    expect(assertStringArray([' a ', 'b'], 'ids')).toEqual(['a', 'b']);
    expect(() => assertStringArray('not-array', 'ids')).toThrow(TypeError);
    expect(() => assertStringArray(['a', 'b', 'c'], 'ids', 2)).toThrow(RangeError);
  });

  it('validates optional booleans with fallback', () => {
    expect(assertOptionalBoolean(true)).toBe(true);
    expect(assertOptionalBoolean(false, true)).toBe(false);
    expect(assertOptionalBoolean(undefined, true)).toBe(true);
    expect(assertOptionalBoolean(null, false)).toBe(false);
    expect(() => assertOptionalBoolean('true')).toThrow(TypeError);
  });
});
