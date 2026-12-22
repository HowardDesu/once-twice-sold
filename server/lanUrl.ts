import os from 'node:os';

function isPreferredPrivateIpv4(address: string): boolean {
  if (address.startsWith('192.168.') || address.startsWith('10.')) {
    return true;
  }
  if (address.startsWith('172.')) {
    const secondOctet = Number(address.split('.')[1]);
    return Number.isInteger(secondOctet) && secondOctet >= 16 && secondOctet <= 31;
  }
  return false;
}

export function getLanJoinUrl(port: number): string | null {
  const interfaces = os.networkInterfaces();
  let fallbackIp: string | null = null;

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal || !entry.address) {
        continue;
      }
      if (isPreferredPrivateIpv4(entry.address)) {
        return `http://${entry.address}:${port}`;
      }
      if (fallbackIp === null) {
        fallbackIp = entry.address;
      }
    }
  }

  return fallbackIp ? `http://${fallbackIp}:${port}` : null;
}
