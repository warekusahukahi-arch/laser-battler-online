import { DurableObject } from 'cloudflare:workers';
import { PublicRoomSummary } from '../shared/types';

interface RoomEntry extends PublicRoomSummary {
  updatedAt: number;
}

export class Lobby extends DurableObject {
  private rooms = new Map<string, RoomEntry>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    // Clean up stale rooms (> 10 minutes without heartbeat)
    for (const [code, entry] of this.rooms.entries()) {
      if (now - entry.updatedAt > 10 * 60 * 1000 || entry.playerCount <= 0) {
        this.rooms.delete(code);
      }
    }

    if (request.method === 'GET' && url.pathname === '/api/rooms') {
      const list = Array.from(this.rooms.values())
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 20)
        .map(({ updatedAt: _u, ...rest }) => rest);
      return Response.json({ rooms: list });
    }

    if (request.method === 'POST' && url.pathname === '/internal/report') {
      const body = (await request.json()) as PublicRoomSummary;
      if (body.playerCount <= 0) {
        this.rooms.delete(body.roomCode);
      } else {
        this.rooms.set(body.roomCode, { ...body, updatedAt: now });
      }
      return Response.json({ ok: true });
    }

    return new Response('Not found', { status: 404 });
  }
}
