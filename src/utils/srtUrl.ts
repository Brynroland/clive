import type { PgmSrtMode } from '../types/broadcast';

export function buildSrtOutputUrl(
  address: string,
  port: number,
  mode: PgmSrtMode,
  latencyMs: number,
  streamId = '',
  passphrase = ''
): string {
  const host = address.trim();
  const urlHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const parameters = [
    `mode=${encodeURIComponent(mode)}`,
    `latency=${latencyMs}`,
    'transtype=live',
  ];
  if (streamId) parameters.push(`streamid=${encodeURIComponent(streamId)}`);
  if (passphrase) {
    parameters.push(`passphrase=${encodeURIComponent(passphrase)}`, 'pbkeylen=16');
  }
  return `srt://${urlHost}:${port}?${parameters.join('&')}`;
}
