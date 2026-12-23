import { test, expect } from 'vitest';
import { pairing } from '../src/send-report.tsx';
const key = 'abcdef0123456789'.repeat(3);
const origin = 'http://127.0.0.1:4198';
test('accepts the code alone, hash, wrapped PowerShell line or full pairing URL', () => {
  for (const input of [
    key,
    '#' + key,
    origin + '/#' + key,
    '  ' + origin + '/#' + key.slice(0, 20) + '\r\n' + key.slice(20) + ' ',
    key.toUpperCase(),
  ])
    expect(pairing(input)).toEqual({ key, origin });
});
test('never forwards invalid tokens or caller-selected destinations', () => {
  for (const value of [
    '',
    key.slice(1),
    'discord.token.value',
    'https://example.org/#' + key,
    origin + '1/#' + key,
    origin + '/bad#' + key,
  ])
    expect(pairing(value)).toBeNull();
});
